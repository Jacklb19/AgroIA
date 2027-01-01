"""Fotogramas de la mazorca que se abre en los precios de Inicio, a partir de fotos sobre fondo blanco.

    python arte/mazorca/fotogramas.py

Las dieciséis fotos de arte/mazorca/fotos se hicieron con un generador de imágenes: una mazorca cerrada y, editando siempre las
vecinas, sus hojas cada vez más abiertas. Aquí se alinean por el tallo, se recorta el fondo y entre dos fotos seguidas se calculan
los pasos de en medio. Necesita opencv-python, numpy y pillow, que no están en requirements.txt porque solo se usan aquí.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

PASOS, ALTO = 3, 900        # pasos de una foto a la siguiente y alto de cada fotograma
origen, destino = Path(__file__).parent / "fotos", Path(__file__).parents[2] / "web/public/mazorca"


def recortar(ruta):
    """RGBA sin el fondo blanco. Lo que tiene color es mazorca; en el borde y entre los pelos, la transparencia sale de cuánto
    blanco hay."""
    rgb = cv2.cvtColor(cv2.imread(str(ruta)), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
    blanco = rgb.min(axis=2)
    color = ((rgb.max(axis=2) - blanco > 0.14) | (blanco < 0.6)).astype(np.uint8)
    _, partes, medidas, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(color, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)))
    dentro = (partes == 1 + medidas[1:, cv2.CC_STAT_AREA].argmax()).astype(np.uint8)
    nucleo = cv2.erode(dentro, np.ones((5, 5), np.uint8))
    cerca = cv2.dilate(dentro, np.ones((9, 9), np.uint8))
    alfa = np.where(nucleo > 0, 1, np.clip((0.975 - blanco) / 0.4, 0, 1) * cerca).astype(np.float32)
    pelos = np.arange(rgb.shape[0])[:, None] < 0.3 * rgb.shape[0]        # arriba, el blanco que queda entre los pelos es fondo
    alfa = np.where(pelos & (color == 0), np.minimum(alfa, np.clip((0.975 - blanco) / 0.4, 0, 1)), alfa).astype(np.float32)
    limpio = np.clip((rgb - (1 - alfa[..., None])) / np.maximum(alfa[..., None], 0.05), 0, 1)
    return np.dstack([limpio * alfa[..., None], alfa]).astype(np.float32)        # con el color ya multiplicado por la transparencia


def mover(foto, flujo, t):
    alto, ancho = flujo.shape[:2]
    x, y = np.meshgrid(np.arange(ancho, dtype=np.float32), np.arange(alto, dtype=np.float32))
    return cv2.remap(foto, x + flujo[..., 0] * t, y + flujo[..., 1] * t, cv2.INTER_LINEAR)


def entre(a, b):
    """Los pasos de una foto a la siguiente. Cada uno sale de una sola foto, la más cercana, deformada hacia la otra: si se
    mezclaran, se verían dos hojas a la vez."""
    gris = [cv2.cvtColor(((f[..., :3] + 1 - f[..., 3:]) * 255).astype(np.uint8), cv2.COLOR_RGB2GRAY) for f in (a, b)]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    filas = np.arange(a.shape[0], dtype=np.float32)[:, None, None] / a.shape[0]
    suelto = np.clip((0.94 - filas) / 0.08, 0, 1)        # el tallo no se mueve
    ida, vuelta = (cv2.GaussianBlur(dis.calc(*par, None), (0, 0), 24) * suelto for par in (gris, gris[::-1]))        # suave, para no rasgar las hojas
    for t in (k / PASOS for k in range(1, PASOS + 1)):
        yield mover(a, -ida, t) if t < 0.5 else mover(b, -vuelta, 1 - t)


def tallo(foto):
    """Centro y base del tallo: lo único que no se mueve al abrirse la mazorca."""
    filas = np.flatnonzero(foto[..., 3].max(axis=1) > 0.5)
    base = filas[-1]
    columnas = np.flatnonzero(foto[base - 30:base - 5, :, 3].max(axis=0) > 0.5)
    return (columnas[0] + columnas[-1]) / 2, base


fotos = [recortar(f) for f in sorted(origen.glob("*.webp"))]
x0, y0 = tallo(fotos[0])
alineadas = []
for foto in fotos:
    x, y = tallo(foto)
    alineadas.append(cv2.warpAffine(foto, np.float32([[1, 0, x0 - x], [0, 1, y0 - y]]), (foto.shape[1], foto.shape[0])))
cuadros = [alineadas[0]]
for a, b in zip(alineadas, alineadas[1:]):
    cuadros += entre(a, b)


def guardar(i):
    """El primer archivo es la mazorca abierta: es la imagen fija de quien pidió menos movimiento. La página los recorre al revés."""
    alfa = cuadros[i][..., 3:]
    rgba = np.dstack([np.where(alfa > 0.004, cuadros[i][..., :3] / np.maximum(alfa, 0.004), 0), alfa[..., 0]])
    imagen = Image.fromarray((np.clip(rgba, 0, 1) * 255).round().astype(np.uint8), "RGBA")
    imagen.resize((round(ALTO * imagen.width / imagen.height), ALTO), Image.LANCZOS).save(destino / f"{len(cuadros) - 1 - i:03d}.webp", quality=82, method=4)


destino.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(4) as hilos:
    list(hilos.map(guardar, range(len(cuadros))))
print(len(cuadros), "fotogramas")
