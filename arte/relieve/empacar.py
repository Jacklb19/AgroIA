"""Pasa los cuadros de Blender a la página: WebP con transparencia y, para el vuelo, dónde cae cada municipio.

    python arte/relieve/empacar.py <carpeta de cuadros> <nombre> [ancho] [calidad]
    python arte/relieve/empacar.py alturas      solo la altitud de cada municipio, sin tocar las imágenes

Una toma de varios cuadros queda en `web/public/relieve/<nombre>/NNN.webp`, con sus cámaras en `<nombre>.json`; la de uno solo, en
`web/public/relieve/<nombre>.webp`. Las coordenadas de los municipios son las de la base, que `powerbi/exportar_datos.py` deja en
`web/public/datos/`: un punto y su altitud tienen que ser del mismo lugar.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image
from scipy.ndimage import binary_erosion, gaussian_filter

from limites import ISLAS
from mapa3d import AQUI, SAN_ANDRES, Alturas

WEB = AQUI.parents[1] / "web" / "public"
DESTINO = WEB / "relieve"


def municipios():
    """La altitud de cada municipio y el centro de cada isla en el lugar donde se dibuja."""
    d = pd.read_parquet(WEB / "datos" / "municipio.parquet").set_index("Código").sort_index().dropna(subset=["Latitud", "Longitud"])
    d = d[~d.index.str.startswith(SAN_ANDRES)]
    alturas = Alturas().en(d[["Longitud", "Latitud"]].to_numpy())
    return {"islas": [lugar for _, lugar in ISLAS], "alturas": {k: max(0, round(float(z))) for k, z in zip(d.index, alturas)}}


def sin_grano(im: Image.Image, radio: float):
    """Suaviza la sombra, que sale de Blender con grano. El mapa y su borde quedan iguales."""
    a = np.array(im)
    sombra = binary_erosion((a[..., :3].max(-1) < 6) & (a[..., 3] < 250), iterations=2)
    peso = sombra.astype("float32")
    suave = gaussian_filter(a[..., 3] * peso, radio) / np.maximum(gaussian_filter(peso, radio), 1e-3)
    a[..., 3] = np.where(sombra, suave.round(), a[..., 3])
    return Image.fromarray(a)


def escribir(nombre: str, camaras: dict):
    datos = {k: camaras[k] for k in ("lon0", "lat0", "alto", "m")} | municipios()
    (DESTINO / f"{nombre}.json").write_text(json.dumps(datos, separators=(",", ":")))


def main(origen: Path, nombre: str, ancho: int = 0, calidad: int = 80):
    cuadros, peso = sorted(origen.glob("[0-9]*.png")), 0
    for png in cuadros:
        im = Image.open(png)
        if ancho and ancho < im.width:
            im = im.resize((ancho, round(im.height * ancho / im.width)), Image.LANCZOS)
        im = sin_grano(im, im.width / 260)
        ruta = DESTINO / nombre / f"{png.stem}.webp" if len(cuadros) > 1 else DESTINO / f"{nombre}.webp"
        ruta.parent.mkdir(parents=True, exist_ok=True)
        im.save(ruta, quality=calidad, method=6, alpha_quality=85)
        peso += ruta.stat().st_size
    if len(cuadros) > 1:
        escribir(nombre, json.loads((origen / "camaras.json").read_text()))
    print(f"{nombre}: {peso / 1e6:.1f} MB")


if __name__ == "__main__":
    if sys.argv[1:] == ["alturas"]:
        for ruta in DESTINO.glob("*.json"):
            escribir(ruta.stem, json.loads(ruta.read_text()))
    else:
        main(Path(sys.argv[1]), sys.argv[2], *(int(v) for v in sys.argv[3:]))
