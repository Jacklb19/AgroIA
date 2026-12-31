"""Altitud de Colombia continental en una malla regular, para la maqueta 3D de Inicio.

    python arte/relieve/altitudes.py          todo el país, cada 0,04 grados
    python arte/relieve/altitudes.py valle    el valle del Magdalena alrededor de El Espinal, cada 0,0125 grados

Consulta el modelo SRTM de la NASA en api.opentopodata.org, que admite 100 puntos por petición, una petición por segundo y
1.000 al día. Lo consultado queda en `altitudes.parquet` y `valle.parquet` para no repetirlo.
"""
import sys
import time
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import requests
import shapely

AQUI = Path(__file__).parent
MAPA = AQUI.parents[1] / "powerbi" / "recursos" / "municipios_colombia.json"
RUTA, VALLE = AQUI / "altitudes.parquet", AQUI / "valle.parquet"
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


def main(paso: float, ruta: Path, recuadro=None):
    puntos = malla(paso, recuadro)
    hechos = pd.read_parquet(ruta) if ruta.exists() else pd.DataFrame(columns=["lat", "lon", "altitud"])
    faltan = puntos.merge(hechos, how="left", on=["lat", "lon"], indicator=True).query("_merge == 'left_only'")[["lat", "lon"]]
    print(f"{len(puntos)} puntos, faltan {len(faltan)}", flush=True)
    lotes = [hechos]
    for i in range(0, len(faltan), 100):
        lote = faltan.iloc[i:i + 100]
        for intento in range(5):
            r = requests.post(URL, json={"locations": "|".join(f"{a},{o}" for a, o in lote.itertuples(index=False))}, timeout=60)
            if r.ok:
                break
            time.sleep(5 * (intento + 1))
        r.raise_for_status()
        lotes.append(lote.assign(altitud=[x["elevation"] for x in r.json()["results"]]))
        if i % 5000 == 0:
            pd.concat(lotes).to_parquet(ruta)
            print(i, flush=True)
        time.sleep(1.05)
    pd.concat(lotes).to_parquet(ruta)


if __name__ == "__main__":
    main(0.0125, VALLE, RECUADRO) if sys.argv[1:] == ["valle"] else main(0.04, RUTA)
