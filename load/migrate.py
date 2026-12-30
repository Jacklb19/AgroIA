"""
migrate.py — Migraciones versionadas de la base de datos.

  load/schema.sql                    esquema base; solo se usa si la base está vacía (incluye 000, 001 y 002)
  load/migrations/NNN_nombre.sql     se aplican una vez, en orden, y quedan en schema_migrations
  load/migrations/R__nombre.sql      repetibles (vistas, permisos): se reaplican si alguna cambia o hay una NNN nueva
  load/migrations/NNN_revertir.sql   reversión manual; este programa la ignora

Todo lo pendiente va en una sola transacción con un candado: si algo falla no queda nada a medias, y dos
procesos a la vez no se pisan. Una migración ya aplicada no se edita (se detecta por su huella): se crea otra.

Uso:
  python -m load.migrate                       aplica lo pendiente
  python -m load.migrate --estado              muestra aplicadas y pendientes, sin cambiar nada
  python -m load.migrate --ensayo              aplica y deshace: comprueba que funcionaría en esta base
  python -m load.migrate --clave-rol alpa_web  habilita el rol con la contraseña de ALPA_WEB_PASSWORD
"""
from __future__ import annotations

import argparse
import hashlib
import logging
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, ProgrammingError

logger = logging.getLogger(__name__)

CARPETA = Path(__file__).resolve().parent / "migrations"
ESQUEMA_BASE = Path(__file__).resolve().parent / "schema.sql"
INCLUIDAS_EN_BASE = (0, 1, 2)
CANDADO = 7_240_602            # clave arbitraria del candado consultivo
ESPERA_BLOQUEO = "10s"         # si otra sesión tiene las tablas ocupadas, se desiste en vez de frenar a la web
CLAVES_ROL = {"alpa_web": "ALPA_WEB_PASSWORD", "alpa_carga": "ALPA_CARGA_PASSWORD", "alpa_tableros": "ALPA_TABLEROS_PASSWORD"}
# Roles cuyos permisos decide R__2_permisos.sql; los de cualquier otro se conservan.
ROLES_ADMINISTRADOS = [*CLAVES_ROL, "anon", "authenticated"]

_VERSIONADA = re.compile(r"^(\d{3})_[a-z0-9_]+\.sql$")
_REPETIBLE = re.compile(r"^R__[a-z0-9_]+\.sql$")
_REVERSION = re.compile(r"^\d{3}_revertir\.sql$")
# La 002 se escribió para el SQL Editor y abre su propia transacción; aquí ya hay una abierta.
_TRANSACCION_PROPIA = re.compile(r"^(BEGIN|COMMIT);[ \t]*$", re.M)

_CONTROL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     INT PRIMARY KEY,
    applied_at  TIMESTAMPTZ DEFAULT now(),
    description TEXT
);
ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum TEXT;
CREATE TABLE IF NOT EXISTS schema_repetibles (
    archivo     TEXT PRIMARY KEY,
    checksum    TEXT NOT NULL,
    aplicada_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
"""


class ErrorMigracion(RuntimeError):
    pass


class _Ensayo(Exception):
    """Deshace la transacción al terminar un ensayo."""


@dataclass(frozen=True)
class Migracion:
    archivo: str
    sql: str
    huella: str
    version: int | None        # None en las repetibles


def _huella(sql: str) -> str:
    return hashlib.sha256(sql.replace("\r\n", "\n").strip().encode("utf-8")).hexdigest()


def descubrir(carpeta: Path = CARPETA) -> tuple[list[Migracion], list[Migracion]]:
    """(versionadas en orden, repetibles en orden). Falla si hay nombres inválidos o números repetidos."""
    versionadas, repetibles = [], []
    for ruta in sorted(carpeta.glob("*.sql")):
        if _REVERSION.match(ruta.name):
            continue
        sql = ruta.read_text(encoding="utf-8")
        if m := _VERSIONADA.match(ruta.name):
            versionadas.append(Migracion(ruta.name, sql, _huella(sql), int(m.group(1))))
        elif _REPETIBLE.match(ruta.name):
            repetibles.append(Migracion(ruta.name, sql, _huella(sql), None))
        else:
            raise ErrorMigracion(f"Nombre de migración inválido: {ruta.name} (usa NNN_nombre.sql o R__nombre.sql)")
    numeros = [m.version for m in versionadas]
    if len(numeros) != len(set(numeros)):
        raise ErrorMigracion(f"Números de migración repetidos: {numeros}")
    return versionadas, repetibles


# ── Estado de la base ───────────────────────────────────────────────────
def _existe(conn, tabla: str) -> bool:
    return conn.execute(text("SELECT to_regclass(:t) IS NOT NULL"), {"t": tabla}).scalar()


def _aplicadas(conn) -> dict[int, str | None]:
    """{versión: huella}. Las que se aplicaron a mano antes de este programa no tienen huella."""
    if not _existe(conn, "schema_migrations"):
        return {}
    con_huella = conn.execute(text(
        "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() "
        "AND table_name = 'schema_migrations' AND column_name = 'checksum'")).scalar()
    columna = "checksum" if con_huella else "NULL"
    return {r[0]: r[1] for r in conn.execute(text(f"SELECT version, {columna} FROM schema_migrations"))}


def _repetibles_aplicadas(conn) -> dict[str, str]:
    if not _existe(conn, "schema_repetibles"):
        return {}
    return {r[0]: r[1] for r in conn.execute(text("SELECT archivo, checksum FROM schema_repetibles"))}


def _faltan_permisos(conn) -> bool:
    """
    ¿A algún rol le falta lo que otorga R__2_permisos.sql? Pasa al restaurar una copia en otro servidor (los roles no
    viajan con la base), si el administrador no pudo crearlos, o si después se activa RLS en una tabla.
    """
    return conn.execute(text("""
        SELECT EXISTS (
            SELECT 1 FROM unnest(CAST(:roles AS text[])) AS n(rol) LEFT JOIN pg_roles r ON r.rolname = n.rol
            WHERE r.oid IS NULL OR NOT has_table_privilege(r.oid, 'v_municipio', 'SELECT')
        ) OR EXISTS (
            SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = ANY (CAST(:roles AS text[]))
            WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND c.relrowsecurity
              AND c.relname ~ '^(dim|fact|pred|chat)_|^(model_version|fuente_dato|informe_precio_diario|ingest_run|schema_.*)$'
              AND has_table_privilege(r.oid, c.oid, 'SELECT')
              AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = r.rolname)
        )"""), {"roles": list(CLAVES_ROL)}).scalar()


def _pendientes(conn, versionadas, repetibles) -> tuple[bool, list[Migracion], list[Migracion]]:
    """(la base está vacía, versionadas pendientes, repetibles pendientes)."""
    aplicadas = _aplicadas(conn)
    vacia = not aplicadas and not _existe(conn, "dim_municipio")
    if vacia:
        aplicadas = {v: None for v in INCLUIDAS_EN_BASE}
    ajenas = sorted(set(aplicadas) - {m.version for m in versionadas})
    if ajenas:
        raise ErrorMigracion(f"La base tiene migraciones que este código no conoce ({', '.join(f'{v:03d}' for v in ajenas)}). "
                             "Actualiza tu copia del repositorio.")
    for m in versionadas:
        previa = aplicadas.get(m.version)
        if previa is not None and previa != m.huella:
            raise ErrorMigracion(
                f"{m.archivo} ya estaba aplicada y su contenido cambió. No se edita: crea una migración nueva.")
    nuevas = [m for m in versionadas if m.version not in aplicadas]
    # La 002 lee pred_pronostico, que crea la 003. En una base anterior a ambas, la 003 va primero.
    if {2, 3} <= {m.version for m in nuevas}:
        orden = {2: 3, 3: 2}
        nuevas.sort(key=lambda m: orden.get(m.version, m.version))
    # Van todas o ninguna: al recrear una vista se pierden los permisos que otorga la repetible siguiente.
    hechas = _repetibles_aplicadas(conn)
    repetir = vacia or nuevas or any(hechas.get(r.archivo) != r.huella for r in repetibles) or _faltan_permisos(conn)
    return vacia, nuevas, repetibles if repetir else []


def estado(engine, carpeta: Path = CARPETA) -> dict:
    """{'vacia', 'aplicadas': [versiones], 'pendientes': [archivos]} sin modificar la base."""
    versionadas, repetibles = descubrir(carpeta)
    with engine.connect() as conn:
        vacia, nuevas, repetir = _pendientes(conn, versionadas, repetibles)
        aplicadas = sorted(_aplicadas(conn))
    base = [ESQUEMA_BASE.name] if vacia else []
    return {"vacia": vacia, "aplicadas": aplicadas, "pendientes": base + [m.archivo for m in nuevas + repetir]}


# ── Aplicación ──────────────────────────────────────────────────────────
def _ejecutar(conn, archivo: str, sql: str) -> None:
    # Cursor directo de psycopg2: ni ":" ni "%" se interpretan como parámetros.
    con = conn.connection.driver_connection
    con.notices.clear()
    try:
        with con.cursor() as cur:
            cur.execute(_TRANSACCION_PROPIA.sub("", sql))
    except Exception as exc:
        raise ErrorMigracion(f"Falló {archivo}: {exc}") from exc
    for aviso in con.notices:
        logger.log(logging.WARNING if aviso.startswith("WARNING") else logging.DEBUG, aviso.strip())
    logger.info("Aplicada %s", archivo)


def _permisos_de_vistas(conn) -> list[tuple[str, str]]:
    """(vista, GRANT) por cada permiso de otros roles, de PUBLIC o por columna. Al recrear una vista se perderían."""
    return [tuple(r) for r in conn.execute(text("""
        SELECT c.relname, format('GRANT %s%s ON %I TO %s', a.privilege_type, a.columna, c.relname,
                                 COALESCE(quote_ident(r.rolname), 'PUBLIC'))
        FROM pg_class c
        CROSS JOIN LATERAL (
            SELECT grantee, privilege_type, '' AS columna FROM aclexplode(c.relacl)
            UNION ALL
            SELECT x.grantee, x.privilege_type, format(' (%I)', t.attname)
            FROM pg_attribute t CROSS JOIN LATERAL aclexplode(t.attacl) x WHERE t.attrelid = c.oid
        ) a
        LEFT JOIN pg_roles r ON r.oid = a.grantee
        WHERE c.relkind = 'v' AND c.relnamespace = current_schema()::regnamespace
          AND a.grantee <> c.relowner AND COALESCE(r.rolname, '') <> ALL (:administrados)
    """), {"administrados": ROLES_ADMINISTRADOS})]


def _devolver_permisos(conn, permisos) -> None:
    for vista, sentencia in permisos:
        if _existe(conn, vista):
            try:
                with conn.begin_nested():
                    conn.exec_driver_sql(sentencia)
            except ProgrammingError as e:      # el permiso era sobre una columna que la vista ya no tiene
                logger.warning("No se pudo devolver un permiso de %s: %s", vista, str(e.orig).strip())


def aplicar(engine, carpeta: Path = CARPETA, ensayo: bool = False) -> list[str]:
    """Aplica lo pendiente y devuelve los archivos aplicados ([] si ya estaba al día)."""
    versionadas, repetibles = descubrir(carpeta)
    with engine.connect() as conn:
        vacia, nuevas, repetir = _pendientes(conn, versionadas, repetibles)
    if not (vacia or nuevas or repetir):
        return []

    hechas: list[str] = []
    try:
        with engine.begin() as conn:
            conn.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": CANDADO})
            conn.exec_driver_sql(f"SET LOCAL lock_timeout = '{ESPERA_BLOQUEO}'")
            # Otro proceso pudo adelantarse mientras se esperaba el candado: se vuelve a calcular.
            vacia, nuevas, repetir = _pendientes(conn, versionadas, repetibles)
            conn.exec_driver_sql(_CONTROL)
            permisos = _permisos_de_vistas(conn)
            if vacia:
                _ejecutar(conn, ESQUEMA_BASE.name, ESQUEMA_BASE.read_text(encoding="utf-8"))
                hechas.append(ESQUEMA_BASE.name)
                for m in versionadas:
                    if m.version in INCLUIDAS_EN_BASE:
                        _registrar(conn, m, "Incluida en schema.sql")
            # Las que se aplicaron a mano quedan con su huella desde ahora.
            for m in versionadas:
                conn.execute(text("UPDATE schema_migrations SET checksum = :h WHERE version = :v AND checksum IS NULL"),
                             {"h": m.huella, "v": m.version})
            for m in nuevas:
                _ejecutar(conn, m.archivo, m.sql)
                _registrar(conn, m, m.archivo)
                hechas.append(m.archivo)
            for r in repetir:
                _ejecutar(conn, r.archivo, r.sql)
                conn.execute(text("""
                    INSERT INTO schema_repetibles (archivo, checksum) VALUES (:a, :h)
                    ON CONFLICT (archivo) DO UPDATE SET checksum = EXCLUDED.checksum, aplicada_at = now()
                """), {"a": r.archivo, "h": r.huella})
                hechas.append(r.archivo)
            _devolver_permisos(conn, permisos)
            if ensayo:
                raise _Ensayo
    except _Ensayo:
        logger.info("Ensayo correcto: se deshizo todo")
    return hechas


def _registrar(conn, m: Migracion, descripcion: str) -> None:
    # Las migraciones 000-002 insertan su propia fila; solo se completa la huella.
    conn.execute(text("""
        INSERT INTO schema_migrations (version, description, checksum) VALUES (:v, :d, :h)
        ON CONFLICT (version) DO UPDATE SET checksum = EXCLUDED.checksum
    """), {"v": m.version, "d": descripcion, "h": m.huella})


# ── Roles ───────────────────────────────────────────────────────────────
def fijar_clave(engine, rol: str, clave: str) -> None:
    """
    Habilita el inicio de sesión de un rol. Al servidor viaja la clave ya cifrada (SCRAM). Neon no la acepta así: exige el
    texto, para medir si es segura, y se le manda por la conexión cifrada.
    """
    from psycopg2.extensions import encrypt_password

    if rol not in CLAVES_ROL:
        raise ErrorMigracion(f"Rol desconocido: {rol}. Opciones: {', '.join(CLAVES_ROL)}")
    if len(clave) < 12:
        raise ErrorMigracion(f"{CLAVES_ROL[rol]} debe tener al menos 12 caracteres.")

    def cambiar(cifrar: bool) -> None:
        with engine.begin() as conn:
            if not conn.execute(text("SELECT 1 FROM pg_roles WHERE rolname = :r"), {"r": rol}).scalar():
                raise ErrorMigracion(f"El rol {rol} no existe: aplica antes las migraciones.")
            valor = encrypt_password(clave, rol, scope=conn.connection.driver_connection, algorithm="scram-sha-256") if cifrar else clave
            conn.exec_driver_sql(conn.execute(text("SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', CAST(:r AS text), CAST(:c AS text))"),
                                              {"r": rol, "c": valor}).scalar().replace("%", "%%"))

    try:
        try:
            cambiar(cifrar=True)
        except DBAPIError as e:
            if "plaintext password" not in str(e.orig):
                raise
            cambiar(cifrar=False)
    except DBAPIError as e:      # el error completo de SQLAlchemy incluye la sentencia, con la clave
        raise ErrorMigracion(f"No se pudo habilitar {rol}: {str(e.orig).strip()}") from None
    logger.info("Rol %s habilitado", rol)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Migraciones de la base de Alpa")
    ap.add_argument("--estado", action="store_true", help="muestra aplicadas y pendientes")
    ap.add_argument("--ensayo", action="store_true", help="aplica lo pendiente y lo deshace")
    ap.add_argument("--clave-rol", choices=sorted(CLAVES_ROL), help="habilita el rol con la contraseña de su variable")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    from load.db import ErrorConfig, get_engine

    try:
        engine = get_engine()
        if args.clave_rol:
            fijar_clave(engine, args.clave_rol, os.getenv(CLAVES_ROL[args.clave_rol], ""))
        elif args.estado:
            e = estado(engine)
            print("Aplicadas :", ", ".join(f"{v:03d}" for v in e["aplicadas"]) or "ninguna")
            print("Pendientes:", ", ".join(e["pendientes"]) or "ninguna")
        else:
            hechas = aplicar(engine, ensayo=args.ensayo)
            print("La base ya estaba al día." if not hechas else
                  f"{'Se aplicarían' if args.ensayo else 'Aplicadas'}: {', '.join(hechas)}")
    except (ErrorConfig, ErrorMigracion) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
