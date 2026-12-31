"""Convierte las altitudes en la malla que lee Blender (`maqueta.npz`): altura, lluvia habitual y contorno del país.

    python arte/relieve/preparar.py <carpeta con los .npz mensuales de CHIRPS>
"""
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from scipy.interpolate import RegularGridInterpolator
from scipy.ndimage import distance_transform_edt, gaussian_filter, zoom

from altitudes import AQUI, MAPA, RUTA, VALLE, pais

PASO = 0.04
FINO = 3        # la malla de la maqueta tiene tres veces más puntos por lado, para que el contorno salga limpio


def rellenar(a):
    """El valor más cercano en cada hueco: fuera del país no hay altitudes ni lluvia que interpolar."""
    i = distance_transform_edt(np.isnan(a), return_distances=False, return_indices=True)
    return a[tuple(i)]


def lluvia_habitual(carpeta: Path):
    """Milímetros al año, promedio de 1991 a 2020, en la malla de 0,05° de CHIRPS."""
    total = 0
    for anio in range(1991, 2021):
        for mes in range(1, 13):
            m = np.load(carpeta / f"{anio}{mes:02d}.npz")
            total = total + m["mm"].astype(float)
    return m["lat"], m["lon"], total / 30


def isla(codigo: str):
    """San Andrés y Providencia, ampliadas y cerca de la costa como en el mapa del informe. A esa escala su relieve no cuenta:
    solo se redondea el borde."""
    g = gpd.read_file(MAPA).set_index("codigo").geometry[codigo]
    forma = max(getattr(g, "geoms", [g]), key=lambda p: p.area).buffer(0.02).buffer(-0.02)
    oeste, sur, este, norte = forma.buffer(0.05).bounds
    lon, lat = np.arange(oeste, este, 0.01), np.arange(sur, norte, 0.01)
    X, Y = np.meshgrid(lon, lat)
    hasta = shapely.distance(forma.exterior, shapely.points(X, Y))
    return {"lat": lat, "lon": lon, "z": (np.clip(hasta / 0.12, 0, 1) * 260).astype("float32"), "lluvia": np.full(X.shape, 1900, "float32"),
            "contorno": np.array(forma.exterior.coords, "float32"), "dentro": shapely.contains_xy(forma, X, Y)}


def main(carpeta: Path):
    d = pd.read_parquet(RUTA)
    d["altitud"] = d["altitud"].fillna(0).clip(lower=0)     # SRTM deja sin dato el mar y algunas lagunas
    t = d.pivot(index="lat", columns="lon", values="altitud").sort_index()
    lat, lon = t.index.to_numpy(), t.columns.to_numpy()
    # A la malla le pueden faltar filas o columnas enteras: se vuelve a una regular.
    la, lo = np.arange(lat[0], lat[-1] + PASO / 2, PASO), np.arange(lon[0], lon[-1] + PASO / 2, PASO)
    z = np.full((len(la), len(lo)), np.nan)
    z[np.rint((d["lat"] - la[0]) / PASO).astype(int), np.rint((d["lon"] - lo[0]) / PASO).astype(int)] = d["altitud"]
    z = zoom(rellenar(z), FINO, order=3, grid_mode=True, mode="nearest")
    borde = PASO / 2 - PASO / FINO / 2
    la = la[0] - borde + np.arange(z.shape[0]) * PASO / FINO
    lo = lo[0] - borde + np.arange(z.shape[1]) * PASO / FINO

    X, Y = np.meshgrid(lo, la)
    if VALLE.exists():      # donde hay altitudes más finas se usan esas, con una franja que las une a las demás
        v = pd.read_parquet(VALLE).pivot(index="lat", columns="lon", values="altitud").sort_index()
        a, o = v.index.to_numpy(), v.columns.to_numpy()
        fina = RegularGridInterpolator((a, o), v.fillna(0).to_numpy(float), bounds_error=False, fill_value=0)((Y, X))
        peso = np.clip(np.minimum.reduce([X - o[0], o[-1] - X, Y - a[0], a[-1] - Y]) / 0.15, 0, 1)
        z = z * (1 - peso) + fina * peso

    y, x, mm = lluvia_habitual(carpeta)
    mm = rellenar(mm)
    orden = np.argsort(y)
    f = RegularGridInterpolator((y[orden], x), mm[orden], bounds_error=False, fill_value=None)
    lluvia = gaussian_filter(f((Y, X)), 2)

    contorno = max(pais().geoms, key=lambda p: p.area) if hasattr(pais(), "geoms") else pais()
    contorno = contorno.buffer(0.03).buffer(-0.03).simplify(0.01)
    islas = {}
    for i, codigo in enumerate(("88001", "88564"), 1):
        islas |= {f"isla{i}_{k}": v for k, v in isla(codigo).items()}
    np.savez_compressed(AQUI / "maqueta.npz", lat=la, lon=lo, z=np.clip(z, 0, None).astype("float32"),
                        lluvia=lluvia.astype("float32"), contorno=np.array(contorno.exterior.coords, dtype="float32"),
                        dentro=shapely.contains_xy(contorno, X, Y), **islas)
    print(z.shape, "altura", z.max().round(), "lluvia", lluvia.min().round(), lluvia.max().round(), "contorno", len(contorno.exterior.coords))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
