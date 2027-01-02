"""
Normales climatológicas 1991-2020 del IDEAM: el valor típico de cada mes medido en cada estación.
Fuente: https://www.datos.gov.co/d/nsz2-kzcq
"""
import logging

import pandas as pd

from config.settings import SOURCES
from utils.extraction_quality import paginate_socrata

logger = logging.getLogger(__name__)

PERIODO = "1991-2020"
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
VARIABLES = {
    "PRECIPITACIÓN": "precipitacion_mm",
    "TEMPERATURA MEDIA": "temperatura_media_c",
    "TEMPERATURA MÁXIMA": "temperatura_max_c",
    "TEMPERATURA MÍNIMA": "temperatura_min_c",
    "HUMEDAD RELATIVA": "humedad_relativa_pct",
    "BRILLO SOLAR": "brillo_solar_horas_dia",
}


def extract_normales() -> pd.DataFrame:
    """Una fila por estación y variable, con lat, lon, altitud (m) y una columna por mes (1 a 12)."""
    filas = paginate_socrata(SOURCES["normales_ideam"], {"$where": f"periodo='{PERIODO}'"})
    df = pd.DataFrame(filas).rename(columns={
        "c_digo": "id_estacion", "altitud_m": "altitud", "latitud": "lat", "longitud": "lon"})
    df["variable"] = df["par_metro"].str.strip().map(VARIABLES)
    df = df.dropna(subset=["variable"]).rename(columns={m: i for i, m in enumerate(MESES, 1)})
    numericas = ["lat", "lon", "altitud", *range(1, 13)]
    df[numericas] = df[numericas].apply(pd.to_numeric, errors="coerce")
    df = df.dropna(subset=numericas)
    logger.info("Normales IDEAM %s: %s", PERIODO, df["variable"].value_counts().to_dict())
    return df[["id_estacion", "variable", *numericas]].reset_index(drop=True)
