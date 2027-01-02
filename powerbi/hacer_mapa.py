"""Convierte los límites municipales del DANE que publica OCHA (HDX, CC BY-IGO) en el mapa liviano del informe.

    python powerbi/hacer_mapa.py col_admin_boundaries.gdb.zip powerbi/recursos/municipios_colombia.json web/public/datos/municipio.parquet

Necesita geopandas, que no está en requirements.txt porque solo se usa si cambian los límites.
"""
import json
import sys

import geopandas as gpd
import pandas as pd
import pyogrio
import shapely
from shapely import affinity
from shapely.geometry import MultiPolygon, Point, Polygon

gdb, destino, municipios = sys.argv[1:4]
capas = [c[0] for c in pyogrio.list_layers(gdb)]

capa = next(c for c in capas if "admin2" in c.lower() or "adm2" in c.lower())
g = gpd.read_file(gdb, layer=capa).to_crs(4326)

cod = "adm2_srcid"
g["codigo"] = g[cod].str.replace("CO", "", regex=False).str.zfill(5)
nuestros = pd.read_parquet(municipios)
faltan = set(nuestros["Código"]) - set(g["codigo"])
sobran = set(g["codigo"]) - set(nuestros["Código"])
print("faltan", faltan, "sobran", sobran, "repetidos", g["codigo"].duplicated().sum())

# Mapiripana se integró a Barrancominas después de esta edición.
g.loc[g["codigo"] == "94663", "codigo"] = "94343"
g = g[["codigo", "geometry"]].dissolve("codigo").reset_index()

# Simplificación que respeta los bordes compartidos: no deja huecos ni traslapes entre vecinos.
g["geometry"] = shapely.coverage_simplify(shapely.make_valid(g.geometry.values), 0.02)


def grandes(geo, minimo=2e-4):
    """Quita islotes que a esta escala no se ven, pero nunca deja un municipio sin forma."""
    ps = [p for p in getattr(geo, "geoms", [geo]) if isinstance(p, Polygon)]
    ok = [p for p in ps if p.area >= minimo] or [max(ps, key=lambda p: p.area)]
    return MultiPolygon(ok)


g["geometry"] = g.geometry.map(grandes)
# San Andrés y Providencia quedan a 700 km de la costa. Se acercan y se amplían para que el país no salga diminuto.
for codigo, (lon, lat, veces) in {"88001": (-78.6, 11.6, 6), "88564": (-78.0, 12.6, 6)}.items():
    i = g.index[g["codigo"] == codigo][0]
    geo = max(g.at[i, "geometry"].geoms, key=lambda p: p.area)
    geo = affinity.scale(geo, veces, veces)
    g.at[i, "geometry"] = MultiPolygon([affinity.translate(geo, lon - geo.centroid.x, lat - geo.centroid.y)])

# Un municipio posterior a esta edición se dibuja como un punto en su cabecera.
nuevos = nuestros[~nuestros["Código"].isin(g["codigo"])]
g = pd.concat([g, gpd.GeoDataFrame({"codigo": nuevos["Código"]}, geometry=[MultiPolygon([Point(x, y).buffer(0.09, 8)])
               for x, y in zip(nuevos["Longitud"], nuevos["Latitud"])], crs=4326)], ignore_index=True)
print("como punto:", nuevos["Lugar"].tolist())

x0, y0, x1, y1 = g.total_bounds
Q = 20000
sx, sy = (x1 - x0) / Q, (y1 - y0) / Q
arcos, geometrias = [], []


def arco(anillo):
    pts, previo = [], None
    for x, y in anillo.coords:
        q = (round((x - x0) / sx), round((y - y0) / sy))
        if q != previo:
            pts.append(q)
            previo = q
    if pts[0] != pts[-1]:
        pts.append(pts[0])
    arcos.append([list(pts[0])] + [[b[0] - a[0], b[1] - a[1]] for a, b in zip(pts, pts[1:])])
    return [len(arcos) - 1]


nombre = dict(zip(nuestros["Código"], nuestros["Lugar"]))
for codigo, geo in sorted(zip(g["codigo"], g.geometry), key=lambda x: (x[0] in set(nuevos["Código"]), x[0])):
    if codigo not in nombre:
        continue
    geometrias.append({"type": "MultiPolygon", "id": codigo, "properties": {"codigo": codigo, "nombre": nombre[codigo]},
                       "arcs": [[arco(p.exterior)] + [arco(h) for h in p.interiors] for p in (shapely.geometry.polygon.orient(q, -1) for q in geo.geoms)]})
topo = {"type": "Topology", "bbox": [x0, y0, x1, y1], "transform": {"scale": [sx, sy], "translate": [x0, y0]},
        "objects": {"municipios": {"type": "GeometryCollection", "geometries": geometrias}}, "arcs": arcos}
with open(destino, "w", encoding="utf-8") as f:
    json.dump(topo, f, ensure_ascii=False, separators=(",", ":"))
print(len(geometrias), "municipios", sum(len(a) for a in arcos), "puntos", round(len(json.dumps(topo)) / 1e6, 2), "MB")
