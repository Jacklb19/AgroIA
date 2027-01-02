"""
Índice Oceánico El Niño (ONI) de la NOAA: anomalía de la temperatura del mar en la región Niño 3.4, en promedios
móviles de tres meses. Si no hay conexión no hay índice nuevo: nunca se sustituye por valores simulados.
"""
import io
import logging

import pandas as pd

from utils.descarga import bajar

logger = logging.getLogger(__name__)

URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"
UMBRAL = 0.5
TRIMESTRES = ["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"]
# La NOAA llama episodio a cinco trimestres móviles seguidos sobre el umbral.
DURACION_EPISODIO = 5


def leer_oni(texto: str) -> pd.DataFrame:
    """Una fila por mes. A cada mes le corresponde el trimestre que lo tiene en el centro: DJF es enero."""
    df = pd.read_csv(io.StringIO(texto), sep=r"\s+").rename(columns={"YR": "anio", "ANOM": "indice_oni"})
    df["mes"] = df["SEAS"].map({t: i for i, t in enumerate(TRIMESTRES, 1)})
    df["fase_enso"] = "Neutro"
    df.loc[df["indice_oni"] >= UMBRAL, "fase_enso"] = "El Niño"
    df.loc[df["indice_oni"] <= -UMBRAL, "fase_enso"] = "La Niña"

    calido = df["indice_oni"] >= UMBRAL
    racha = calido.groupby((calido != calido.shift()).cumsum()).transform("size")
    df["episodio_nino"] = calido & (racha >= DURACION_EPISODIO)
    return df[["anio", "mes", "indice_oni", "fase_enso", "episodio_nino"]]


def extract_noaa_enso() -> pd.DataFrame:
    df = leer_oni(bajar(URL).decode("ascii"))
    ultimo = df.iloc[-1]
    logger.info("ONI: hasta %s-%02d (%+.2f, %s)", ultimo.anio, ultimo.mes, ultimo.indice_oni, ultimo.fase_enso)
    return df
