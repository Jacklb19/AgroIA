"""Límites de los 33 departamentos para el mapa 3D, con más detalle que los del informe.

    python arte/relieve/limites.py col_admin_boundaries.gdb.zip

El archivo es el de los límites del DANE que publica OCHA en https://data.humdata.org/dataset/cod-ab-col (CC BY-IGO). Escribe
`departamentos.json`, donde el límite entre dos vecinos es exactamente la misma línea en los dos, y `municipios.npz`, las líneas
que separan los municipios.
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
import shapely
from shapely import affinity

AQUI = Path(__file__).parent
RUTA = AQUI / "departamentos.json"
MUNICIPIOS = AQUI / "municipios.npz"
TOLERANCIA = 0.006      # grados: a unos 600 metros las curvas de un río siguen siendo curvas
ISLOTE = 0.0015         # grados cuadrados, unos 18 km²: lo más pequeño no se alcanza a ver
# San Andrés, y Providencia con Santa Catalina: dónde están y dónde se dibujan, cerca de la costa y ampliadas, como en el informe.
ISLAS = [((-81.7175, 12.543), (-78.6, 11.6)), ((-81.374, 13.354), (-78.0, 12.6))]
AMPLIADAS = 6
DETALLE_ISLAS = 0.0004  # grados: unos 45 metros


def islas(forma):
    """Las tres islas habitadas, cada una en el lugar donde se dibuja."""
    sale = []
    for (lon, lat), (x, y) in ISLAS:
        suyas = [p for p in forma.geoms if p.area > 5e-5 and p.distance(shapely.Point(lon, lat)) < 0.1]
        sale += [affinity.translate(affinity.scale(p.simplify(DETALLE_ISLAS), AMPLIADAS, AMPLIADAS, origin=(lon, lat)), x - lon, y - lat) for p in suyas]
    return sale


def main(gdb: str):
    g = gpd.read_file(gdb, layer="col_admin1").to_crs(4326)
    g["codigo"] = g["adm1_srcid"].str.replace("CO", "")
    g = g.sort_values("codigo")
    formas = shapely.coverage_simplify(shapely.make_valid(g.geometry.values), TOLERANCIA)
    sale = {}
    for codigo, forma in zip(g["codigo"], formas):
        partes = sorted((p for p in getattr(forma, "geoms", [forma]) if p.geom_type == "Polygon"), key=lambda p: -p.area)
        if codigo == "88":
            partes = islas(g.set_index("codigo").geometry[codigo])
        else:
            partes = [p for i, p in enumerate(partes) if i == 0 or p.area > ISLOTE]
        sale[codigo] = [np.round(np.array(p.exterior.coords), 5).tolist() for p in partes]
    RUTA.write_text(json.dumps(sale, separators=(",", ":")), "utf-8")
    print(len(sale), "departamentos,", sum(len(a) for ps in sale.values() for a in ps), "puntos,", RUTA.stat().st_size // 1024, "KB")

    m = gpd.read_file(gdb, layer="col_admin2").to_crs(4326)
    m = m[~m["adm2_srcid"].str.contains("CO88")]
    formas = shapely.coverage_simplify(shapely.make_valid(m.geometry.values), TOLERANCIA / 3)
    lineas = shapely.line_merge(shapely.union_all(shapely.boundary(formas)))
    puntos = [np.array(x.coords) for x in lineas.geoms]
    np.savez_compressed(MUNICIPIOS, puntos=np.round(np.concatenate(puntos), 4).astype("float32"), cortes=np.cumsum([len(p) for p in puntos])[:-1])
    print(len(m), "municipios,", sum(map(len, puntos)), "puntos,", MUNICIPIOS.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(sys.argv[1])
