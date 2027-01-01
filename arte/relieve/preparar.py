"""Prepara lo que lee Blender para el vuelo y el cierre de Inicio: el relieve del mapa 3D en mallas y una imagen con más detalle del
valle del Magdalena, para cuando la cámara se acerca. La del país es la que ya publica la página.

    python arte/relieve/preparar.py

Escribe la carpeta `maqueta/`, que no va en el repositorio.
"""
import numpy as np
import shapely
from PIL import Image
from shapely.ops import linemerge, unary_union

from limites import MUNICIPIOS
from mapa3d import AQUI, SAN_ANDRES, Alturas, departamentos, imagen

MAQUETA = AQUI / "maqueta"
PASO, PASO_ISLAS = 0.04 / 3, 0.005      # grados entre puntos de la malla
VALLE = (-76.9, 2.3, -72.7, 6.1)        # lo que se alcanza a ver al final del vuelo
PIXEL = 0.0013                          # grados por píxel en su imagen
EXAGERACION = 8
ORILLA = 0.5                            # grados en que se funde con la del país


def pieza(alturas, forma, paso):
    oeste, sur, este, norte = forma.buffer(paso * 4).bounds
    lon, lat = np.arange(oeste, este, paso), np.arange(sur, norte, paso)
    return {"lat": lat, "lon": lon, "z": alturas.malla(lon, lat).clip(0), "contorno": np.array(forma.exterior.coords, "float32"),
            "dentro": shapely.contains_xy(forma, *np.meshgrid(lon, lat))}


def main():
    alturas, deps = Alturas(), departamentos()
    continente = [ps[0] for k, ps in deps.items() if k != SAN_ANDRES]
    pais = max(getattr(unary_union(continente), "geoms", [unary_union(continente)]), key=lambda p: p.area)
    piezas = [pieza(alturas, pais.buffer(0.03).buffer(-0.03).simplify(0.01), PASO), *(pieza(alturas, p, PASO_ISLAS) for p in deps[SAN_ANDRES])]
    MAQUETA.mkdir(exist_ok=True)
    np.savez_compressed(MAQUETA / "mallas.npz", piezas=len(piezas), valle=VALLE, **{f"{k}{i}": v for i, p in enumerate(piezas) for k, v in p.items()})

    arcos = linemerge(unary_union([p.exterior for p in continente]))
    lineas = np.load(MUNICIPIOS)
    o, s, e, n = VALLE
    cerca = [x for x in np.split(lineas["puntos"].astype(float), lineas["cortes"]) if x[:, 0].max() > o and x[:, 0].min() < e and x[:, 1].max() > s and x[:, 1].min() < n]
    im = imagen(alturas, VALLE, PIXEL, EXAGERACION, [np.array(x.coords) for x in arcos.geoms], cerca)
    X, Y = np.meshgrid(np.linspace(0, e - o, im.width), np.linspace(0, n - s, im.height))
    t = np.clip(np.minimum.reduce([X, X[:, ::-1], Y, Y[::-1]]) / ORILLA, 0, 1)
    im.putalpha(Image.fromarray((t * t * (3 - 2 * t) * 255).astype("uint8")))
    im.save(MAQUETA / "valle.png")
    print("malla", piezas[0]["z"].shape, "más alto", piezas[0]["z"].max(), "valle", im.size)


if __name__ == "__main__":
    main()
