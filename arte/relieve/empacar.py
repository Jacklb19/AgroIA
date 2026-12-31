"""Pasa los cuadros de Blender a la página: WebP con transparencia y, para la maqueta, dónde cae cada municipio.

    python -m arte.relieve.empacar <carpeta de cuadros> <nombre> [ancho] [calidad]
    python -m arte.relieve.empacar alturas      solo la altitud de cada municipio, sin tocar las imágenes

Escribe `web/public/relieve/<nombre>/NNN.webp` y, si la toma trae cámaras, `web/public/relieve/<nombre>.json`. Las coordenadas de
los municipios salen de la base, que es de donde las toma la página: un punto y su altitud tienen que ser del mismo lugar.
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
from PIL import Image
from scipy.interpolate import RegularGridInterpolator
from sqlalchemy import text

from load.db import get_engine

AQUI = Path(__file__).parent
DESTINO = AQUI.parents[1] / "web" / "public" / "relieve"


def municipios():
    """Altitud de cada municipio en la maqueta, y el centro de cada isla en el lugar donde se dibuja."""
    d = np.load(AQUI / "maqueta.npz")
    altitud = RegularGridInterpolator((d["lat"], d["lon"]), d["z"], bounds_error=False, fill_value=None)
    with get_engine().connect() as con:
        filas = con.execute(text("""SELECT TRIM(id_municipio), latitud_centroide, longitud_centroide FROM dim_municipio
                                    WHERE latitud_centroide IS NOT NULL AND longitud_centroide IS NOT NULL ORDER BY 1""")).all()
    alturas = {k: max(0, round(float(altitud((lat, lon))))) for k, lat, lon in filas if not k.startswith("88")}
    islas = gpd.read_file(AQUI.parents[1] / "powerbi" / "recursos" / "municipios_colombia.json").set_index("codigo").geometry.representative_point()
    return {"islas": [[round(islas[k].x, 3), round(islas[k].y, 3)] for k in ("88001", "88564")], "alturas": alturas}


def escribir(nombre: str, camaras: dict):
    datos = {k: camaras[k] for k in ("lon0", "lat0", "alto", "m")} | municipios()
    (DESTINO / f"{nombre}.json").write_text(json.dumps(datos, separators=(",", ":")))


def main(origen: Path, nombre: str, ancho: int = 0, calidad: int = 80):
    (DESTINO / nombre).mkdir(parents=True, exist_ok=True)
    peso = 0
    for png in sorted(origen.glob("[0-9]*.png")):
        im = Image.open(png)
        if ancho and ancho < im.width:
            im = im.resize((ancho, round(im.height * ancho / im.width)), Image.LANCZOS)
        ruta = DESTINO / nombre / f"{png.stem}.webp"
        im.save(ruta, quality=calidad, method=6, alpha_quality=85)
        peso += ruta.stat().st_size
    camaras = origen / "camaras.json"
    if camaras.exists():
        escribir(nombre, json.loads(camaras.read_text()))
    print(f"{nombre}: {peso / 1e6:.1f} MB")


if __name__ == "__main__":
    if sys.argv[1:] == ["alturas"]:
        for ruta in DESTINO.glob("*.json"):
            escribir(ruta.stem, json.loads(ruta.read_text()))
    else:
        main(Path(sys.argv[1]), sys.argv[2], *(int(v) for v in sys.argv[3:]))
