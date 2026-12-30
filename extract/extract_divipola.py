"""
Municipios, islas y áreas no municipalizadas de Colombia, con las coordenadas de su cabecera (DIVIPOLA, DANE).
Fuente: https://www.datos.gov.co/d/gdxc-w37w
"""
import logging

import pandas as pd

from config.settings import SOURCES
from utils.extraction_quality import paginate_socrata

logger = logging.getLogger(__name__)


def extract_divipola() -> pd.DataFrame:
    df = pd.DataFrame(paginate_socrata(SOURCES["divipola"])).rename(columns={
        "cod_mpio": "id_municipio", "nom_mpio": "nombre_municipio",
        "cod_dpto": "id_departamento", "dpto": "nombre_departamento", "latitud": "lat", "longitud": "lon"})
    df["id_municipio"] = df["id_municipio"].str.zfill(5)
    df["id_departamento"] = df["id_departamento"].str.zfill(2)
    for c in ("lat", "lon"):
        df[c] = pd.to_numeric(df[c].str.replace(",", "."))
    logger.info("DIVIPOLA: %s municipios", len(df))
    return df[["id_municipio", "nombre_municipio", "id_departamento", "nombre_departamento", "lat", "lon"]]
