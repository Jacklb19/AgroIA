"""
Base de datos de prueba para las pruebas marcadas con `db`.

    docker compose up -d db
    TEST_DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:55432/alpa_test pytest -m db

La base se vacía en cada prueba: solo se acepta un servidor local y un nombre terminado en `_test`.
"""
import os
import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

FIXTURES = Path(__file__).parent / "fixtures"


def _url_de_prueba():
    crudo = os.getenv("TEST_DATABASE_URL")
    if not crudo:
        if os.getenv("CI"):
            pytest.fail("En CI las pruebas de base de datos no se omiten: falta TEST_DATABASE_URL.")
        pytest.skip("TEST_DATABASE_URL sin definir")
    url = make_url(crudo)
    if url.host not in {"localhost", "127.0.0.1", "::1"} or not (url.database or "").endswith("_test"):
        pytest.fail("TEST_DATABASE_URL debe apuntar a un PostgreSQL local y a una base terminada en _test.")
    return url


@pytest.fixture(scope="session")
def url_prueba():
    url = _url_de_prueba()
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        if not conn.execute(text("SELECT 1 FROM pg_database WHERE datname = :d"), {"d": url.database}).scalar():
            conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    admin.dispose()
    return url


@pytest.fixture
def bd_vacia(url_prueba):
    """Motor sobre una base sin ninguna tabla."""
    engine = create_engine(url_prueba)
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        conn.execute(text("GRANT USAGE, CREATE ON SCHEMA public TO PUBLIC"))  # como en PostgreSQL 14 o anterior
    yield engine
    engine.dispose()


@pytest.fixture
def bd(bd_vacia):
    """Motor sobre una base recién migrada, sin datos."""
    from load.migrate import aplicar

    aplicar(bd_vacia)
    return bd_vacia


def ejecutar_archivo(engine, ruta: Path) -> None:
    """Ejecuta un .sql tal como lo haría el SQL Editor (el archivo maneja su propia transacción)."""
    con = engine.raw_connection()
    try:
        con.driver_connection.autocommit = True
        with con.cursor() as cur:
            cur.execute(ruta.read_text(encoding="utf-8"))
    finally:
        con.driver_connection.autocommit = False
        con.close()
