"""
subir.py — Copia la base local a una base nueva en la nube (Neon, Supabase o cualquier PostgreSQL).

La dirección del destino se escribe en `.env`, en NUBE_DB_URL, tal como la entrega el proveedor:
  NUBE_DB_URL=postgresql://usuario:contraseña@servidor/base?sslmode=require
La contraseña también puede ir aparte, en NUBE_DB_PASSWORD: así no hay que codificar sus símbolos.

Crea las tablas con las migraciones del proyecto y copia las filas en una sola transacción: si algo falla, el destino
queda sin datos y se puede repetir. No sube las conversaciones del asistente. Solo escribe en una base sin datos; para
actualizar una que ya los tiene, el ETL se conecta a ella y carga lo nuevo.

Uso:
  python -m load.subir            copia y compara los conteos
  python -m load.subir --revisar  solo comprueba la conexión y la versión, sin escribir
  python -m load.subir --clave-rol alpa_web   habilita en la nube el rol de la página, con ALPA_WEB_PASSWORD
"""
from __future__ import annotations

import argparse
import logging
import os
import sys
import tempfile
from graphlib import TopologicalSorter

from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError, OperationalError

from load.db import HOSTS_LOCALES, ErrorConfig, get_engine
from load.migrate import CLAVES_ROL, ErrorMigracion, aplicar, estado, fijar_clave

logger = logging.getLogger(__name__)

VARIABLE, CLAVE = "NUBE_DB_URL", "NUBE_DB_PASSWORD"
CON_DATOS = r"^(dim|fact|pred)_|^(model_version|fuente_dato|ingest_run|informe_precio_diario)$"
EN_MEMORIA = 32 * 1024 * 1024      # las tablas más grandes pasan por un archivo temporal


class ErrorSubida(RuntimeError):
    """No se copió nada."""


def url_destino() -> URL:
    crudo = (os.getenv(VARIABLE) or "").strip().strip("\"'")
    if not crudo:
        raise ErrorConfig(f"Falta {VARIABLE} en .env. Cópiala del panel de Neon o de Supabase.")
    try:
        url = make_url(crudo)
    except ArgumentError:
        raise ErrorConfig(f"{VARIABLE} no es una dirección de PostgreSQL válida.") from None    # el error original la muestra
    if clave := (os.getenv(CLAVE) or "").strip():
        url = url.set(password=clave)
    if not url.drivername.startswith("postgres") or not url.host:
        raise ErrorConfig(f"{VARIABLE} debe ser postgresql://usuario:contraseña@servidor/base.")
    if not url.password:
        raise ErrorConfig(f"Falta la contraseña de la base en la nube: escríbela en .env, en {CLAVE}.")
    url = url.set(drivername="postgresql+psycopg2")
    if url.host not in HOSTS_LOCALES and "sslmode" not in url.query:
        url = url.update_query_dict({"sslmode": "require"})
    return url


def _version(conn) -> int:
    return int(conn.execute(text("SHOW server_version_num")).scalar()) // 10000


def _tablas(conn) -> list[str]:
    """Tablas con datos, cada una después de las que referencia."""
    nombres = [r[0] for r in conn.execute(text(
        "SELECT relname FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r' AND relname ~ :r ORDER BY 1"),
        {"r": CON_DATOS})]
    depende = {n: set() for n in nombres}
    for tabla, referida in conn.execute(text(
            "SELECT c.relname, r.relname FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class r ON r.oid = k.confrelid "
            "WHERE k.contype = 'f' AND c.relnamespace = current_schema()::regnamespace AND c.oid <> r.oid")):
        if tabla in depende and referida in depende:
            depende[tabla].add(referida)
    return list(TopologicalSorter(depende).static_order())


def _columnas(conn, tabla: str) -> list[str]:
    return [r[0] for r in conn.execute(text(
        "SELECT attname FROM pg_attribute WHERE attrelid = CAST(:t AS regclass) AND attnum > 0 AND NOT attisdropped AND attgenerated = '' ORDER BY attname"),
        {"t": tabla})]


def _contar(conn, tablas) -> dict[str, int]:
    return {t: conn.execute(text(f'SELECT count(*) FROM "{t}"')).scalar() for t in tablas}


def revisar(origen, destino) -> str:
    """Comprueba que se pueda copiar y devuelve el tamaño de los datos. No escribe nada."""
    pendientes = [a for a in estado(origen)["pendientes"] if not a.startswith("R__")]
    if pendientes:
        raise ErrorSubida(f"A la base local le faltan migraciones: {', '.join(pendientes)}. Ejecuta antes: python -m load.migrate")
    with origen.connect() as o, destino.connect() as d:
        if (vo := _version(o)) > (vd := _version(d)):
            raise ErrorSubida(f"La base local es PostgreSQL {vo} y el destino, {vd}. Crea el destino con la versión {vo} o una más nueva.")
        if d.execute(text("SELECT to_regclass('dim_municipio') IS NOT NULL")).scalar():
            if d.execute(text("SELECT EXISTS (SELECT 1 FROM dim_municipio)")).scalar():
                raise ErrorSubida("El destino ya tiene datos y no se tocan. Para actualizarlo, conecta el ETL a esa base.")
        return o.execute(text(
            "SELECT pg_size_pretty(sum(pg_total_relation_size(oid))) FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r' AND relname ~ :r"),
            {"r": CON_DATOS}).scalar()


def subir(origen, destino) -> dict[str, int]:
    """Copia los datos y devuelve las filas de cada tabla."""
    revisar(origen, destino)
    aplicar(destino)
    # REPEATABLE READ: todas las tablas se leen como estaban en el mismo instante, aunque el ETL esté cargando.
    with origen.connect().execution_options(isolation_level="REPEATABLE READ") as o, destino.begin() as d:
        d.execute(text("SET LOCAL statement_timeout = 0"))      # Supabase corta a los dos minutos; una tabla grande tarda más
        tablas = _tablas(o)
        if faltan := set(tablas) - set(_tablas(d)):
            raise ErrorSubida(f"El destino no tiene estas tablas: {', '.join(sorted(faltan))}")
        d.execute(text(f"TRUNCATE {', '.join(tablas)} CASCADE"))      # filas de catálogo que insertan las migraciones
        co, cd = o.connection.driver_connection, d.connection.driver_connection
        for i, tabla in enumerate(tablas, 1):
            columnas = ", ".join(f'"{c}"' for c in _columnas(o, tabla))
            with tempfile.SpooledTemporaryFile(max_size=EN_MEMORIA) as f, co.cursor() as lee, cd.cursor() as escribe:
                lee.copy_expert(f'COPY (SELECT {columnas} FROM "{tabla}") TO STDOUT', f)
                f.seek(0)
                escribe.copy_expert(f'COPY "{tabla}" ({columnas}) FROM STDIN', f)
                logger.info("%2d/%d %-26s %9d filas", i, len(tablas), tabla, escribe.rowcount)
        # Los contadores de id siguen después del último copiado; si no, la próxima carga chocaría con filas existentes.
        for tabla, columna in d.execute(text(
                "SELECT c.relname, a.attname FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped "
                "WHERE c.relname = ANY (:t) AND c.relnamespace = current_schema()::regnamespace AND pg_get_serial_sequence(c.relname, a.attname) IS NOT NULL"),
                {"t": tablas}).all():
            d.execute(text(f"SELECT setval(pg_get_serial_sequence(:t, :c), COALESCE(max(\"{columna}\"), 0) + 1, false) FROM \"{tabla}\""), {"t": tabla, "c": columna})
        esperadas, copiadas = _contar(o, tablas), _contar(d, tablas)
        if esperadas != copiadas:
            raise ErrorSubida(f"Los conteos no coinciden: {({t: (esperadas[t], copiadas[t]) for t in tablas if esperadas[t] != copiadas[t]})}")
    with destino.connect().execution_options(isolation_level="AUTOCOMMIT") as d:
        d.execute(text("ANALYZE"))
    return copiadas


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--revisar", action="store_true", help="comprueba la conexión y la versión, sin escribir")
    ap.add_argument("--clave-rol", choices=sorted(CLAVES_ROL), help="habilita el rol en la nube con la contraseña de su variable")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        destino = create_engine(url_destino(), pool_pre_ping=True)
        if args.clave_rol:
            fijar_clave(destino, args.clave_rol, os.getenv(CLAVES_ROL[args.clave_rol]) or "")
            print(f"{args.clave_rol} ya puede conectarse a la base en la nube.")
            return 0
        origen = get_engine()
        if args.revisar:
            print(f"Todo listo para copiar {revisar(origen, destino)}.")
            return 0
        filas = subir(origen, destino)
        with destino.connect() as d:
            peso = d.execute(text("SELECT pg_size_pretty(pg_database_size(current_database()))")).scalar()
        print(f"Copiadas {sum(filas.values()):,} filas en {len(filas)} tablas. La base en la nube pesa {peso}.".replace(",", "."))
        print("Falta habilitar el rol de la página: python -m load.subir --clave-rol alpa_web")
        return 0
    except OperationalError as e:
        # El mensaje del servidor no trae la contraseña; el de SQLAlchemy puede traer la dirección completa.
        print(f"No se pudo conectar: {str(e.orig).strip()}", file=sys.stderr)
    except (ErrorSubida, ErrorConfig, ErrorMigracion) as e:
        print(e, file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    sys.exit(main())
