"""Altitud de Colombia continental en una malla regular, para la maqueta 3D de Inicio.

    python arte/relieve/altitudes.py          todo el país, cada 0,04 grados
    python arte/relieve/altitudes.py valle    el valle del Magdalena alrededor de El Espinal, cada 0,0125 grados
    python arte/relieve/altitudes.py montana  lo que se ve de cerca en el mapa 3D: la montaña cada 0,02 grados y los departamentos
                                              pequeños cada 0,01, en la misma malla que el país
    python arte/relieve/altitudes.py islas    San Andrés, Providencia y Santa Catalina, cada 0,0015 grados

Consulta el modelo SRTM de la NASA en api.opentopodata.org, que admite 100 puntos por petición, una petición por segundo y
1.000 al día. Lo consultado queda en `altitudes.parquet`, `valle.parquet`, `montana.parquet` e `islas.parquet` para no repetirlo.
"""
import json
import sys
import time
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import requests
import shapely
from scipy.ndimage import maximum_filter, minimum_filter

from limites import AMPLIADAS, ISLAS

AQUI = Path(__file__).parent
MAPA = AQUI.parents[1] / "powerbi" / "recursos" / "municipios_colombia.json"
RUTA, VALLE, MONTANA, DE_ISLAS = (AQUI / f"{n}.parquet" for n in ("altitudes", "valle", "montana", "islas"))
PASO, PASO_ISLAS = 0.04, 0.0015
PEQUENOS = ("63", "66", "11", "17")     # Quindío, Risaralda, Bogotá y Caldas
RECUADRO = (-76.0, 3.4, -73.9, 5.2)     # el valle: oeste, sur, este, norte
URL = "https://api.opentopodata.org/v1/srtm30m"


def pais():
    """Colombia continental: en el mapa del informe, San Andrés y Providencia están corridas de su sitio."""
    g = gpd.read_file(MAPA)
    return shapely.union_all(shapely.make_valid(g[~g["codigo"].str.startswith("88")].geometry.values))


def malla(paso: float, recuadro=None) -> pd.DataFrame:
    tierra = shapely.box(*recuadro) if recuadro else pais().buffer(paso * 1.5)
    oeste, sur, este, norte = tierra.bounds
    lon, lat = np.meshgrid(np.arange(oeste, este, paso).round(4), np.arange(sur, norte, paso).round(4))
    dentro = shapely.contains_xy(tierra, lon, lat)
    return pd.DataFrame({"lat": lat[dentro], "lon": lon[dentro]})


def en_malla(d: pd.DataFrame, paso: float, origen):
    """Los puntos como una matriz de sur a norte, con NaN donde no hay."""
    i, j = np.rint((d["lat"] - origen[0]) / paso).astype(int), np.rint((d["lon"] - origen[1]) / paso).astype(int)
    z = np.full((i.max() + 1, j.max() + 1), np.nan)
    z[i, j] = d["altitud"].fillna(0).clip(lower=0)       # SRTM deja sin dato el mar y algunas lagunas
    return z


def malla_montana() -> pd.DataFrame:
    """Puntos que le faltan a la malla del país donde la altura cambia más de 60 metros entre vecinos, los más quebrados primero."""
    d = pd.read_parquet(RUTA)
    origen = d["lat"].min(), d["lon"].min()
    z = en_malla(d, PASO, origen)
    falta = np.isnan(z)
    relieve = np.where(falta, 0, maximum_filter(np.where(falta, -1e9, z), 3) - minimum_filter(np.where(falta, 1e9, z), 3))
    i, j = np.where(relieve > 60)
    orden = np.argsort(-relieve[i, j])
    i, j = i[orden], j[orden]
    medios = pd.DataFrame({"lat": np.stack([i, i + 0.5, i + 0.5], 1).ravel() * PASO + origen[0], "lon": np.stack([j + 0.5, j, j + 0.5], 1).ravel() * PASO + origen[1]})
    o, s, e, n = RECUADRO
    medios = medios[~(medios["lat"].between(s + 0.15, n - 0.15) & medios["lon"].between(o + 0.15, e - 0.15))]      # ahí manda el valle
    finos = []
    for codigo in PEQUENOS:
        forma = shapely.union_all([shapely.Polygon(a) for a in json.loads((AQUI / "departamentos.json").read_text("utf-8"))[codigo]]).buffer(0.02)
        oeste, sur, este, norte = forma.bounds
        lon, lat = np.meshgrid(np.arange(round((oeste - origen[1]) * 100), (este - origen[1]) * 100) / 100 + origen[1],
                               np.arange(round((sur - origen[0]) * 100), (norte - origen[0]) * 100) / 100 + origen[0])
        dentro = shapely.contains_xy(forma, lon, lat)
        finos.append(pd.DataFrame({"lat": lat[dentro], "lon": lon[dentro]}))
    puntos = pd.concat([*finos, medios]).round(4).drop_duplicates()
    return puntos.merge(d[["lat", "lon"]].round(4), how="left", indicator=True).query("_merge == 'left_only'")[["lat", "lon"]]


def malla_islas() -> pd.DataFrame:
    """Un rectángulo de puntos alrededor de cada isla, en su lugar de verdad."""
    formas = [shapely.Polygon(a) for a in json.loads((AQUI / "departamentos.json").read_text("utf-8"))["88"]]
    puntos = []
    for (lon, lat), (x, y) in ISLAS:
        oeste, sur, este, norte = shapely.union_all([p for p in formas if p.distance(shapely.Point(x, y)) < 0.5]).bounds
        i = np.arange(np.floor((sur - y) / AMPLIADAS / PASO_ISLAS) - 2, (norte - y) / AMPLIADAS / PASO_ISLAS + 3) * PASO_ISLAS + lat
        j = np.arange(np.floor((oeste - x) / AMPLIADAS / PASO_ISLAS) - 2, (este - x) / AMPLIADAS / PASO_ISLAS + 3) * PASO_ISLAS + lon
        X, Y = np.meshgrid(j, i)
        puntos.append(pd.DataFrame({"lat": Y.ravel(), "lon": X.ravel()}))
    return pd.concat(puntos).round(4)


def consultar(lote: pd.DataFrame, intentos=8):
    """Las alturas de hasta 100 puntos. Si el servicio falla o corta la conexión, espera cada vez más y vuelve a pedir."""
    for intento in range(1, intentos + 1):
        try:
            r = requests.post(URL, json={"locations": "|".join(f"{a},{o}" for a, o in lote.itertuples(index=False))}, timeout=60)
            r.raise_for_status()
            return [x["elevation"] for x in r.json()["results"]]
        except requests.RequestException:
            if intento == intentos:
                raise
            time.sleep(5 * intento)


def main(puntos: pd.DataFrame, ruta: Path):
    hechos = pd.read_parquet(ruta) if ruta.exists() else pd.DataFrame(columns=["lat", "lon", "altitud"])
    faltan = puntos.merge(hechos, how="left", on=["lat", "lon"], indicator=True).query("_merge == 'left_only'")[["lat", "lon"]]
    print(f"{len(puntos)} puntos, faltan {len(faltan)}", flush=True)
    lotes = [hechos]
    for i in range(0, len(faltan), 100):
        lote = faltan.iloc[i:i + 100]
        lotes.append(lote.assign(altitud=consultar(lote)))
        if i % 5000 == 0:
            pd.concat(lotes).to_parquet(ruta)
            print(i, flush=True)
        time.sleep(1.05)
    pd.concat(lotes).to_parquet(ruta)


if __name__ == "__main__":
    que = sys.argv[1] if len(sys.argv) > 1 else "pais"
    main(*{"pais": lambda: (malla(PASO), RUTA), "valle": lambda: (malla(0.0125, RECUADRO), VALLE),
            "montana": lambda: (malla_montana(), MONTANA),
            "islas": lambda: (malla_islas(), DE_ISLAS)}[que]())
