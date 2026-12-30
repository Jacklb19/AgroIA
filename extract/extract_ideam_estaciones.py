"""
Catálogo nacional de estaciones del IDEAM.
Fuente: https://www.datos.gov.co/d/hp9r-jxuu
"""
import logging

import pandas as pd

from config.settings import SOURCES
from utils.extraction_quality import coerce_numeric, paginate_socrata

logger = logging.getLogger(__name__)

COLUMNAS = {
    "codigo": "id_estacion", "nombre": "nombre_estacion", "categoria": "tipo_estacion", "estado": "estado",
    "departamento": "departamento", "municipio": "municipio", "latitud": "lat", "longitud": "lon",
    "altitud": "altitud_msnm",
}


def extract_estaciones() -> pd.DataFrame:
    filas = paginate_socrata(SOURCES["estaciones_ideam"], {"$select": ", ".join(COLUMNAS)})
    # La fuente publica cada estación dos veces, con filas idénticas.
    df = pd.DataFrame(filas).rename(columns=COLUMNAS).drop_duplicates(ignore_index=True)
    df = coerce_numeric(df, ["lat", "lon", "altitud_msnm"])
    logger.info("Estaciones IDEAM: %s", len(df))
    return df
