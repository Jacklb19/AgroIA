"""Conexión a PostgreSQL y carga de DataFrames por lotes."""
import logging
import os
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from psycopg2.extras import execute_values
from sqlalchemy import create_engine
from sqlalchemy.engine import URL

load_dotenv()
logger = logging.getLogger(__name__)

HOSTS_LOCALES = {"localhost", "127.0.0.1", "::1"}
MODOS_SSL = ("disable", "require", "verify-ca", "verify-full")
FILAS_POR_LOTE = 2000
# Parte de las filas anteriores que debe traer una carga. Con menos, lo más probable es una descarga incompleta.
MINIMO = 0.8


class ErrorConfig(RuntimeError):
    """Falta una variable de entorno o su valor no es válido."""


class ErrorCarga(RuntimeError):
    """Los datos no se pueden cargar así. La tabla queda como estaba."""


def _env(*nombres: str, defecto: str | None = None) -> str | None:
    """Primera variable con valor. Se aceptan los nombres del ETL (SUPABASE_DB_*) y los de la web (DB_*)."""
    return next((v for n in nombres if (v := os.getenv(n))), defecto)


def opciones_ssl(host: str) -> dict:
    """
    Parámetros TLS de libpq según DB_SSL y DB_SSL_CA.

    `require` cifra pero no comprueba con quién habla; en RDS se usa `verify-full` con la CA del proveedor.
    """
    modo = _env("DB_SSL", defecto="disable" if host in HOSTS_LOCALES else "require")
    if modo not in MODOS_SSL:
        raise ErrorConfig(f"DB_SSL={modo} no es válido. Usa uno de: {', '.join(MODOS_SSL)}.")
    if not modo.startswith("verify-"):
        return {"sslmode": modo}
    ca = _env("DB_SSL_CA")
    if not ca or not Path(ca).is_file():
        raise ErrorConfig(f"DB_SSL={modo} necesita DB_SSL_CA con la ruta del certificado .pem de la CA.")
    return {"sslmode": modo, "sslrootcert": ca}


def get_engine():
    host = _env("SUPABASE_DB_HOST", "DB_HOST", defecto="localhost")
    usuario = _env("SUPABASE_DB_USER", "DB_USER")
    if not usuario:
        raise ErrorConfig("Falta SUPABASE_DB_USER. Copia .env.example como .env y completa la conexión.")
    puerto = _env("SUPABASE_DB_PORT", "DB_PORT", defecto="5432")
    if not puerto.isdigit():
        raise ErrorConfig(f"El puerto de la base de datos no es un número: {puerto}")
    url = URL.create(
        "postgresql+psycopg2",
        username=usuario,
        password=_env("SUPABASE_DB_PASSWORD", "SUPABASE_DB_PASS", "DB_PASSWORD"),
        host=host,
        port=int(puerto),
        database=_env("SUPABASE_DB_NAME", "DB_NAME", defecto="postgres"),
    )
    return create_engine(url, connect_args=opciones_ssl(host), pool_pre_ping=True)


def init_schema(engine):
    """
    Deja la base lista para cargar. Si está vacía crea el esquema; si ya tiene datos no la migra: eso lo decide una
    persona, con copia de seguridad.
    """
    from load.migrate import ErrorMigracion, aplicar, estado

    situacion = estado(engine)
    if situacion["vacia"]:
        aplicar(engine)
    elif faltan := [a for a in situacion["pendientes"] if not a.startswith("R__")]:
        raise ErrorMigracion(f"A la base le faltan migraciones ({', '.join(faltan)}). Ejecuta antes: python -m load.migrate")


def _valor(v):
    # psycopg2 no conoce los tipos escalares de numpy.
    return v.item() if isinstance(v, np.generic) else v


def _filas(df) -> list[tuple]:
    """Filas listas para psycopg2. NaN, NaT y None se guardan como NULL."""
    limpio = df.astype(object).where(df.notna(), None)
    return [tuple(_valor(v) for v in fila) for fila in limpio.itertuples(index=False, name=None)]


def upsert(engine, table: str, df, conflict_cols: list):
    """
    Inserta un DataFrame en `table`, por lotes y en una sola transacción.
    Si la clave `conflict_cols` ya existe, actualiza las demás columnas.
    """
    if df.empty:
        logger.warning("DataFrame vacío para tabla %s, se omite", table)
        return

    cols = list(df.columns)
    # PostgreSQL rechaza actualizar dos veces la misma fila en una sentencia: gana la última, como al cargar
    # fila por fila. Las claves con NULL nunca chocan entre sí.
    repetidas = df.duplicated(subset=conflict_cols, keep="last") & df[conflict_cols].notna().all(axis=1)
    if repetidas.any():
        logger.warning("%s: %d filas repiten clave; se conserva la última", table, int(repetidas.sum()))
        df = df[~repetidas]

    actualizar = ", ".join(f"{c} = EXCLUDED.{c}" for c in cols if c not in conflict_cols)
    accion = f"DO UPDATE SET {actualizar}" if actualizar else "DO NOTHING"
    sentencia = (
        f"INSERT INTO {table} ({', '.join(cols)}) VALUES %s "
        f"ON CONFLICT ({', '.join(conflict_cols)}) {accion}"
    )
    filas = _filas(df)
    with engine.begin() as conn, conn.connection.driver_connection.cursor() as cur:
        execute_values(cur, sentencia, filas, page_size=FILAS_POR_LOTE)
    logger.info("%s: %d filas insertadas/actualizadas", table, len(filas))


def reemplazar(engine, table: str, df, donde: str = "TRUE", valores: tuple = (), minimo: float = MINIMO):
    """
    Cambia las filas de `table` que cumplen `donde` por las de `df`, en una sola transacción: quien consulta ve la
    carga anterior o la nueva, nunca una mezcla.

    Si `df` trae menos del `minimo` de las filas que había, no cambia nada.

    Las filas que siguen iguales no se tocan. PostgreSQL no libera el espacio de lo borrado hasta después de la transacción:
    borrar todo y volver a insertarlo duplicaba el tamaño de la tabla, y la base tiene que caber en un plan gratuito.
    """
    filas, columnas = _filas(df), ", ".join(df.columns)
    esta_en = f"EXISTS (SELECT 1 FROM {{}} x WHERE x.fila = ROW({columnas})::text)"
    with engine.begin() as conn, conn.connection.driver_connection.cursor() as cur:
        cur.execute(f"LOCK TABLE {table} IN SHARE ROW EXCLUSIVE MODE")
        cur.execute(f"CREATE TEMP TABLE anteriores ON COMMIT DROP AS SELECT ROW({columnas})::text AS fila FROM {table} WHERE {donde}", valores)
        if not filas or len(filas) < minimo * cur.rowcount:
            raise ErrorCarga(f"{table}: la carga trae {len(filas)} filas y hay {cur.rowcount}; no se reemplaza nada. "
                             "Si es a propósito, repite con --aceptar-menos.")
        cur.execute(f"CREATE TEMP TABLE carga ON COMMIT DROP AS SELECT {columnas} FROM {table} WITH NO DATA")
        execute_values(cur, "INSERT INTO carga VALUES %s", filas, page_size=FILAS_POR_LOTE)
        cur.execute(f"CREATE TEMP TABLE nuevas ON COMMIT DROP AS SELECT ROW({columnas})::text AS fila FROM carga")
        cur.execute("ANALYZE anteriores; ANALYZE carga; ANALYZE nuevas")
        cur.execute(f"DELETE FROM {table} WHERE ({donde}) AND NOT {esta_en.format('nuevas')}", valores)
        borradas = cur.rowcount
        cur.execute(f"INSERT INTO {table} ({columnas}) SELECT {columnas} FROM carga WHERE NOT {esta_en.format('anteriores')}")
        insertadas = cur.rowcount
    logger.info("%s: %d filas en la carga; %d entran y %d salen", table, len(filas), insertadas, borradas)
