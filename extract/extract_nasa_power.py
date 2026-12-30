"""
Temperatura, humedad y radiación mensuales de NASA POWER en su malla original, para toda Colombia.

Las celdas son grandes (unos 50 km; 100 km en radiación), así que el valor absoluto no sirve para un municipio de
montaña. Sí sirve la diferencia de cada mes con lo normal de su celda, que es lo que usa clean/clima_municipal.py.
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from itertools import product

import numpy as np
import pandas as pd

from config.settings import DATA_RAW
from utils.descarga import bajar_json

logger = logging.getLogger(__name__)

URL = "https://power.larc.nasa.gov/api/temporal/{paso}/regional"
CARPETA = DATA_RAW / "nasa_power"
SIN_DATO = -999.0
DESCARGAS = 4

# La API acepta recuadros de hasta 10° por lado y una sola variable por petición.
RECUADROS = [
    {"latitude-min": lat[0], "latitude-max": lat[1], "longitude-min": lon[0], "longitude-max": lon[1]}
    for lat, lon in product([(-4.5, 4.5), (4.5, 13.5)], [(-82, -74.4), (-74.4, -66.8)])
]

# Las diarias se promedian aquí. En el paso mensual, T2M_MAX y T2M_MIN son los extremos del mes y no la media de las
# máximas y mínimas de cada día, que es lo que publican las estaciones; y la radiación llega con tres meses de retraso.
MENSUALES = ("T2M", "RH2M")
DIARIAS = ("T2M_MAX", "T2M_MIN", "ALLSKY_SFC_SW_DWN")


def _pedir(paso: str, variable: str, recuadro: dict, inicio: str, fin: str) -> pd.DataFrame:
    """Una columna por celda ("lat,lon") y una fila por periodo (AAAAMM o AAAAMMDD)."""
    datos = bajar_json(URL.format(paso=paso), params={
        **recuadro, "parameters": variable, "community": "AG", "start": inicio, "end": fin, "format": "JSON"})
    celdas = {}
    for f in datos["features"]:
        lon, lat = f["geometry"]["coordinates"][:2]
        celdas[f"{lat},{lon}"] = f["properties"]["parameter"][variable]
    return pd.DataFrame(celdas).replace(SIN_DATO, np.nan)


def _unir(partes: list[pd.DataFrame]) -> pd.DataFrame:
    """Junta recuadros vecinos; comparten las celdas del borde."""
    df = pd.concat(partes, axis=1)
    return df.loc[:, ~df.columns.duplicated()]


def _mensual(variable: str, desde: date, hasta: date) -> pd.DataFrame:
    df = _unir([_pedir("monthly", variable, r, str(desde.year), str(hasta.year)) for r in RECUADROS])
    df = df[df.index.str[4:] != "13"]   # el mes 13 es el promedio del año
    df.index = pd.PeriodIndex(pd.to_datetime(df.index, format="%Y%m"), freq="M")
    return df


def _diaria_a_mensual(variable: str, desde: date, hasta: date) -> pd.DataFrame:
    def un_anio(anio: int) -> pd.DataFrame:
        fin = min(date(anio, 12, 31), pd.Period(hasta, "M").end_time.date())   # el último mes, completo
        df = _unir([_pedir("daily", variable, r, f"{anio}0101", f"{fin:%Y%m%d}") for r in RECUADROS])
        df.index = pd.to_datetime(df.index, format="%Y%m%d")
        return df.groupby(df.index.to_period("M")).mean()

    with ThreadPoolExecutor(DESCARGAS) as grupo:
        return pd.concat(list(grupo.map(un_anio, range(desde.year, hasta.year + 1))))


def extract_nasa_power(desde: date, hasta: date) -> dict[str, pd.DataFrame]:
    """
    {variable: tabla de meses × celdas}. Unidades: °C, % y MJ/m² al día.
    La tabla se guarda en disco y se reutiliza mientras cubra el mismo periodo.
    """
    CARPETA.mkdir(parents=True, exist_ok=True)
    salida = {}
    for variable in (*MENSUALES, *DIARIAS):
        ruta = CARPETA / f"{variable}_{desde:%Y%m}_{hasta:%Y%m}.parquet"
        if ruta.exists():
            df = pd.read_parquet(ruta)
            df.index = pd.PeriodIndex(df.index, freq="M")
        else:
            df = (_mensual if variable in MENSUALES else _diaria_a_mensual)(variable, desde, hasta)
            df = df[(df.index >= pd.Period(desde, "M")) & (df.index <= pd.Period(hasta, "M"))]
            df.rename(index=str).to_parquet(ruta)
        salida[variable] = df
        logger.info("NASA POWER %s: %s meses × %s celdas", variable, *df.shape)
    return salida


def en_puntos(tabla: pd.DataFrame, puntos: pd.DataFrame) -> pd.DataFrame:
    """Serie de la celda más cercana a cada punto (id, lat, lon). Una columna por id."""
    celdas = np.array([c.split(",") for c in tabla.columns], dtype=float)
    distancia = ((puntos["lat"].to_numpy()[:, None] - celdas[:, 0]) ** 2
                 + (puntos["lon"].to_numpy()[:, None] - celdas[:, 1]) ** 2)
    return tabla.iloc[:, distancia.argmin(axis=1)].set_axis(puntos["id"].to_numpy(), axis=1)
