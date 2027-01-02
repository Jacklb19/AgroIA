"""
semilla_prueba.py — Carga los datos sintéticos del piloto (load/semilla_prueba.sql) para desarrollo y pruebas.

    docker compose up -d db
    python -m load.migrate
    python -m load.semilla_prueba

Solo escribe en un servidor local y en una base sin datos: nunca se mezcla con datos reales.
"""
from __future__ import annotations

import logging
import sys
from pathlib import Path

from sqlalchemy import text

logger = logging.getLogger(__name__)

SEMILLA = Path(__file__).with_name("semilla_prueba.sql")
LOCALES = {"localhost", "127.0.0.1", "::1"}


class ErrorSemilla(RuntimeError):
    """La base no es un destino válido para datos sintéticos."""


def cargar(engine) -> None:
    if engine.url.host not in LOCALES:
        raise ErrorSemilla(f"Los datos sintéticos solo se cargan en un servidor local, no en {engine.url.host}.")
    with engine.begin() as conn:
        for tabla in ("dim_municipio", "dim_cultivo", "model_version"):
            if conn.execute(text(f"SELECT EXISTS (SELECT 1 FROM {tabla})")).scalar():
                raise ErrorSemilla(f"La base ya tiene datos en {tabla}. Usa una base recién migrada.")
        conn.exec_driver_sql(SEMILLA.read_text(encoding="utf-8").replace("%", "%%"))
    logger.info("Datos sintéticos cargados en %s", engine.url.database)


if __name__ == "__main__":
    from load.db import get_engine

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        cargar(get_engine())
    except ErrorSemilla as err:
        sys.exit(f"Error: {err}")
