"""
Uso del suelo por municipio según el Censo Nacional Agropecuario 2014 (DANE).

El censo publica las áreas totales por municipio, pero no las separa entre cultivos permanentes y transitorios.
"""
import io
import logging

import pandas as pd

from config.settings import CODIGO_ACTUAL
from utils.descarga import bajar

logger = logging.getLogger(__name__)

URL = ("https://www.dane.gov.co/files/CensoAgropecuario/entrega-definitiva/Boletin-1-Uso-del-suelo/"
       "1-Anexos-municipales.xls")
ANIO = 2014

# Cuadro del anexo → {columna del cuadro: campo}. Las columnas cuentan desde 0; el código del municipio está en la 2.
CODIGO = 2
CUADROS = {
    "Cuadro 1": {4: "area_bosques_ha", 5: "area_agropecuaria_ha", 6: "area_no_agropecuaria_ha", 7: "area_otros_usos_ha"},
    "Cuadro 2": {4: "area_pastos_ha", 5: "area_rastrojo_ha", 6: "area_agricola_ha", 7: "area_infraestructura_ha"},
    "Cuadro 3": {4: "area_cultivos_ha", 5: "area_descanso_ha", 6: "area_barbecho_ha"},
}
# Cada cuadro desglosa una columna del anterior. Si no cuadran, el archivo cambió de orden y las cifras se cruzarían.
DESGLOSES = {
    "area_agropecuaria_ha": list(CUADROS["Cuadro 2"].values()),
    "area_agricola_ha": list(CUADROS["Cuadro 3"].values()),
}


def leer_cuadro(hoja: pd.DataFrame, columnas: dict[int, str]) -> pd.DataFrame:
    """Filas de municipio de un cuadro; descarta títulos, subtotales y notas al pie."""
    codigo = pd.to_numeric(hoja[CODIGO], errors="coerce")
    es_municipio = codigo.between(5001, 99999)
    df = hoja.loc[es_municipio, list(columnas)].apply(pd.to_numeric, errors="coerce").rename(columns=columnas)
    df.index = codigo[es_municipio].astype(int).astype(str).str.zfill(5).rename("id_municipio")
    return df


def unir_cuadros(libro: dict[str, pd.DataFrame]) -> pd.DataFrame:
    df = pd.concat([leer_cuadro(libro[c], columnas) for c, columnas in CUADROS.items()], axis=1)
    for total, partes in DESGLOSES.items():
        if (df[total] - df[partes].sum(axis=1)).abs().max() > 1:      # hectáreas: solo se admite el redondeo
            raise ValueError(f"Censo 2014: {total} no es la suma de {', '.join(partes)}. ¿Cambió el archivo?")
    df = df.rename(index=CODIGO_ACTUAL).groupby(level="id_municipio").sum()
    return df.assign(area_total_ha=df[list(CUADROS["Cuadro 1"].values())].sum(axis=1)).round(1).reset_index()


def extract_cna() -> pd.DataFrame:
    df = unir_cuadros(pd.read_excel(io.BytesIO(bajar(URL)), sheet_name=list(CUADROS), header=None))
    logger.info("Censo agropecuario %s: %s municipios", ANIO, len(df))
    return df.assign(anio_censo=ANIO)
