"""Pasa los cuadros de Blender a la página: WebP con transparencia y, para la maqueta, dónde cae cada municipio.

    python arte/relieve/empacar.py <carpeta de cuadros> <nombre> [ancho] [calidad]

Escribe `web/public/relieve/<nombre>/NNN.webp` y, si la toma trae cámaras, `web/public/relieve/<nombre>.json`.
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import numpy as np
from PIL import Image

AQUI = Path(__file__).parent
DESTINO = AQUI.parents[1] / "web" / "public" / "relieve"


def municipios(d):
    """Altitud de cada municipio en la maqueta, y el centro de cada isla en el lugar donde se dibuja."""
    g = gpd.read_file(AQUI.parents[1] / "powerbi" / "recursos" / "municipios_colombia.json").set_index("codigo")
    puntos = g.geometry.make_valid().representative_point()
    f = np.clip(np.searchsorted(d["lat"], puntos.y), 0, len(d["lat"]) - 1)
    c = np.clip(np.searchsorted(d["lon"], puntos.x), 0, len(d["lon"]) - 1)
    alturas = {k: int(round(float(z))) for k, z in zip(g.index, d["z"][f, c]) if not k.startswith("88")}
    return alturas, [[round(puntos[k].x, 3), round(puntos[k].y, 3)] for k in ("88001", "88564")]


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
        c = json.loads(camaras.read_text())
        alturas, islas = municipios(np.load(AQUI / "maqueta.npz"))
        (DESTINO / f"{nombre}.json").write_text(json.dumps({**c, "islas": islas, "alturas": alturas}, separators=(",", ":")))
    print(f"{nombre}: {peso / 1e6:.1f} MB")


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2], *(int(v) for v in sys.argv[3:]))
