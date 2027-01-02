"""
Lluvia mensual en cualquier punto de Colombia: CHIRPS v3.0 (Climate Hazards Center, UC Santa Bárbara).

Combina satélite y estaciones, entre ellas las del IDEAM, en una malla de 0,05° (unos 5 km). Cada mes se publica como
un archivo binario para Latinoamérica: se descarga, se recorta a Colombia y se guarda solo el recorte.
"""
import io
import logging
import tarfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import numpy as np
import pandas as pd

from config.settings import DATA_RAW
from utils.descarga import ErrorDescarga, bajar

logger = logging.getLogger(__name__)

URL = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/latam/bils/chirps-v3.0.{anio}{mes:02d}.tar.gz"
CARPETA = DATA_RAW / "chirps"
LAT, LON = (-4.6, 13.7), (-82.1, -66.6)   # Colombia continental e insular
DESCARGAS = 4


def recortar(contenido: bytes) -> dict:
    """Recorte de Colombia: valores (mm) y coordenadas del centro de cada celda. Sin dato = NaN."""
    with tarfile.open(fileobj=io.BytesIO(contenido)) as tar:
        partes = {m.name.rsplit(".", 1)[-1]: tar.extractfile(m).read() for m in tar if m.isfile()}
    cab = dict(linea.split() for linea in partes["hdr"].decode().splitlines() if linea.strip())
    filas, columnas = int(cab["NROWS"]), int(cab["NCOLS"])
    malla = np.frombuffer(partes["bil"], dtype="<f4").reshape(filas, columnas)
    lat = float(cab["ULYMAP"]) - np.arange(filas) * float(cab["YDIM"])
    lon = float(cab["ULXMAP"]) + np.arange(columnas) * float(cab["XDIM"])
    f = (lat >= LAT[0]) & (lat <= LAT[1])
    c = (lon >= LON[0]) & (lon <= LON[1])
    valores = malla[np.ix_(f, c)].astype("float32")
    return {"mm": np.where(valores < 0, np.nan, valores), "lat": lat[f], "lon": lon[c]}


def _mes(anio: int, mes: int) -> dict:
    ruta = CARPETA / f"{anio}{mes:02d}.npz"
    if not ruta.exists():
        CARPETA.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(ruta, **recortar(bajar(URL.format(anio=anio, mes=mes))))
    with np.load(ruta) as z:
        return dict(z)


def ultimo_publicado(hasta: pd.Period, atras: int = 3) -> pd.Period:
    """El Climate Hazards Center tarda unas tres semanas en publicar un mes: retrocede hasta el último que existe."""
    for mes in (hasta - n for n in range(atras)):
        try:
            _mes(mes.year, mes.month)
            return mes
        except ErrorDescarga:
            logger.info("CHIRPS aún no publica %s", mes)
    raise ErrorDescarga(f"CHIRPS no tiene ninguno de los {atras} meses anteriores a {hasta + 1}.")


def en_puntos(malla: dict, lat, lon) -> np.ndarray:
    """Promedio de las 3 × 3 celdas alrededor de cada punto (unos 16 km de lado), sin contar celdas sin dato."""
    i = np.abs(malla["lat"][:, None] - np.asarray(lat)[None, :]).argmin(axis=0)
    j = np.abs(malla["lon"][:, None] - np.asarray(lon)[None, :]).argmin(axis=0)
    mm = np.pad(malla["mm"], 1, constant_values=np.nan)
    vecinas = np.stack([mm[i + di, j + dj] for di in range(3) for dj in range(3)])
    validas = (~np.isnan(vecinas)).sum(axis=0)
    return np.where(validas > 0, np.nansum(vecinas, axis=0) / np.maximum(validas, 1), np.nan)


def meses_entre(desde: date, hasta: date) -> list[tuple[int, int]]:
    return [(p.year, p.month) for p in pd.period_range(desde, hasta, freq="M")]


def extract_chirps(puntos: pd.DataFrame, desde: date, hasta: date) -> pd.DataFrame:
    """`puntos` trae id, lat y lon. Devuelve id, anio, mes y precipitacion_mm."""
    meses = meses_entre(desde, hasta)
    with ThreadPoolExecutor(DESCARGAS) as grupo:
        mallas = grupo.map(lambda m: _mes(*m), meses)
        partes = [
            pd.DataFrame({"id": puntos["id"].to_numpy(), "anio": anio, "mes": mes,
                          "precipitacion_mm": en_puntos(malla, puntos["lat"], puntos["lon"])})
            for (anio, mes), malla in zip(meses, mallas)
        ]
    df = pd.concat(partes, ignore_index=True)
    logger.info("CHIRPS: %s meses en %s puntos (%s sin dato)", len(meses), len(puntos), df.precipitacion_mm.isna().sum())
    return df
