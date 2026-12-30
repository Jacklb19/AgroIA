"""
Evaluaciones Agropecuarias Municipales (EVA): área, producción y rendimiento de cada cultivo en cada municipio.
Fuente: https://www.datos.gov.co/d/uejq-wxrr (UPRA, Ministerio de Agricultura).

La fuente trae varias filas por municipio, cultivo y año: una por variedad y por semestre. Se conservan todas;
las suma clean/clean_produccion.py.
"""
import logging

import pandas as pd

from config.settings import SOURCES
from utils.extraction_quality import coerce_numeric, paginate_socrata, validate_required_columns

logger = logging.getLogger(__name__)

COLUMNAS = {
    "c_digo_dane_municipio": "id_municipio",
    "grupo_cultivo": "grupo",
    "cultivo": "cultivo",
    "desagregaci_n_cultivo": "variedad",
    "ciclo_del_cultivo": "ciclo",
    "a_o": "anio",
    "periodo": "periodo",
    "rea_sembrada": "area_sembrada_ha",
    "rea_cosechada": "area_cosechada_ha",
    "producci_n": "produccion_total_ton",
}
NUMERICAS = ["anio", "area_sembrada_ha", "area_cosechada_ha", "produccion_total_ton"]
TEXTOS = ["grupo", "cultivo", "variedad", "ciclo", "periodo"]


def extract_produccion() -> pd.DataFrame:
    filas = paginate_socrata(SOURCES["produccion_datosgov"], {"$select": ", ".join(COLUMNAS)})
    df = validate_required_columns(pd.DataFrame(filas), COLUMNAS, "EVA").rename(columns=COLUMNAS)
    df = coerce_numeric(df, NUMERICAS)
    df["id_municipio"] = df["id_municipio"].str.zfill(5)
    df[TEXTOS] = df[TEXTOS].apply(lambda s: s.str.split().str.join(" "))
    logger.info("EVA: %s filas, %s a %s", len(df), df["anio"].min(), df["anio"].max())
    return df
