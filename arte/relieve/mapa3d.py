"""El mapa 3D de la portada: cada departamento es una pieza con su relieve, para poder levantarla y acercarse a ella.

    python arte/relieve/mapa3d.py                todo: el país y los 33 departamentos
    python arte/relieve/mapa3d.py pais 73 63     solo esas piezas

Escribe en `web/public/mapa3d`:
    mapa.json       dónde está cada departamento, qué tan alto es y cómo se encuadra
    pais.bin        los 33 departamentos con pocos puntos; NN.bin, uno solo con muchos
    pais.webp       el país visto desde arriba, ya con su luz; NN.webp, lo mismo de un departamento
    sombra.webp     la sombra del país sobre la mesa

La luz va dibujada en la imagen: el navegador solo la pega sobre el relieve, y así se ve igual en cualquier teléfono. Las alturas
salen de `altitudes.py`; la lluvia, de `lluvia.py`, y los límites, de `limites.py`. Necesita numba, opencv-python y scipy.
"""
import gzip
import json
import sys
from pathlib import Path

import cv2
import numpy as np
import pandas as pd
import shapely
from numba import njit, prange
from PIL import Image
from scipy.interpolate import RegularGridInterpolator
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import Delaunay
from shapely.ops import linemerge, polygonize, unary_union

from altitudes import DE_ISLAS, MONTANA, PASO, PASO_ISLAS, RECUADRO, RUTA, VALLE, en_malla
from limites import AMPLIADAS, ISLAS
from lluvia import RUTA as LLUVIA

AQUI = Path(__file__).parent
DESTINO = AQUI.parents[1] / "web" / "public" / "mapa3d"

LON0, LAT0 = -73.6, 4.4         # centro del mapa, el mismo de la maqueta de Blender
GRADO = 111_320                 # metros
EXAGERACION = 15                # veces la altura real en la vista del país
PASO_PAIS = 0.05                # grados entre puntos del relieve en la vista del país
PIXEL_PAIS = 0.0045             # grados por píxel en la imagen del país
LADO = 1600                     # píxeles del lado mayor en la imagen de un departamento
PUNTOS = 15_000                 # puntos del relieve de un departamento visto de cerca
SAN_ANDRES = "88"
EXAGERACION_ISLAS = 24          # como van ampliadas 6 veces, su altura queda exagerada 4


# ---------------------------------------------------------------- límites

def departamentos():
    """Polígonos de cada departamento (`limites.py`). El límite entre dos vecinos es exactamente la misma línea en los dos."""
    return {k: [shapely.Polygon(a) for a in ps] for k, ps in json.loads((AQUI / "departamentos.json").read_text("utf-8")).items()}


# ---------------------------------------------------------------- alturas

FINO = 0.01                     # grados entre puntos de la malla de alturas


class Alturas:
    """Metros sobre el mar y lluvia habitual en cualquier punto.

    Empieza con un punto cada 0,04 grados, que es lo que hay de todo el país, y cada nivel más fino corrige al anterior donde hay
    datos: 0,02 en la montaña, 0,0125 en el valle del Magdalena y 0,01 en los departamentos pequeños."""

    def __init__(self):
        d = pd.read_parquet(RUTA)
        self.origen = float(d["lat"].min()), float(d["lon"].min())
        z = self.afuera(en_malla(d, PASO, self.origen))
        finas = pd.read_parquet(MONTANA) if MONTANA.exists() else d
        for paso in (PASO / 2, PASO / 4):
            i, j = np.mgrid[0:2 * z.shape[0] - 1, 0:2 * z.shape[1] - 1] / 2
            z = map_coordinates(z, [i, j], order=3, mode="nearest")
            k = (finas[["lat", "lon"]].to_numpy() - self.origen) / paso
            en = np.abs(k - np.rint(k)).max(1) < 0.02
            i, j = np.rint(k[en]).astype(int).T
            z[i, j] = finas["altitud"].fillna(0).clip(lower=0).to_numpy()[en]
        v = pd.read_parquet(VALLE)
        corte = en_malla(v, 0.0125, (v["lat"].min(), v["lon"].min()))
        o, s, e, n = RECUADRO
        lat, lon = (self.origen[q] + np.arange(z.shape[q]) * FINO for q in (0, 1))
        fila, columna = (lat > s) & (lat < n), (lon > o) & (lon < e)
        Y, X = np.meshgrid(lat[fila], lon[columna], indexing="ij")
        peso = np.clip(np.minimum.reduce([X - o, e - X, Y - s, n - Y]) / 0.15, 0, 1)
        dentro = map_coordinates(corte, [(Y - v["lat"].min()) / 0.0125, (X - v["lon"].min()) / 0.0125], order=3, mode="nearest")
        z[np.ix_(fila, columna)] = z[np.ix_(fila, columna)] * (1 - peso) + dentro * peso
        self.z = gaussian_filter(z, 0.8).clip(0)
        m = np.load(LLUVIA)
        self.lluvia = RegularGridInterpolator((m["lat"], m["lon"]), gaussian_filter(m["mm"].astype("float32"), 0.5), bounds_error=False, fill_value=None)
        # De cada isla, la esquina donde se dibuja, sus alturas y su lluvia.
        d = pd.read_parquet(DE_ISLAS)
        self.islas = []
        for (lon, lat), (x, y) in ISLAS:
            suyos = d[np.hypot(d["lon"] - lon, d["lat"] - lat) < 0.3]
            sur, oeste = suyos["lat"].min(), suyos["lon"].min()
            self.islas.append((x - (lon - oeste) * AMPLIADAS, y - (lat - sur) * AMPLIADAS, gaussian_filter(en_malla(suyos, PASO_ISLAS, (sur, oeste)), 0.7), self.lluvia((lat, lon))))

    @staticmethod
    def afuera(z):
        """Fuera del país no hay alturas: se prolongan las del borde, cada vez más bajas, para que no den sombras falsas."""
        falta = np.isnan(z)
        lejos, cerca = distance_transform_edt(falta, return_indices=True)
        z = z[tuple(cerca)]
        return np.where(falta, gaussian_filter(z, 2) * np.exp(-(lejos / 7) ** 2), z)

    def en(self, p):
        """Alturas de puntos [lon, lat], con una curva que redondea entre los de la malla. En las islas, las de su lugar de verdad."""
        z = map_coordinates(self.z, [(p[..., 1] - self.origen[0]) / FINO, (p[..., 0] - self.origen[1]) / FINO], order=3, prefilter=False, mode="nearest")
        for oeste, sur, malla, _ in self.islas:
            i, j = ((p[..., e] - v) / PASO_ISLAS / AMPLIADAS for e, v in ((1, sur), (0, oeste)))
            aqui = (i >= 0) & (j >= 0) & (i <= malla.shape[0] - 1) & (j <= malla.shape[1] - 1)
            z[aqui] = map_coordinates(malla, [i[aqui], j[aqui]], order=3, mode="nearest").clip(0)
        return z.astype("float32")

    def malla(self, lon, lat):
        return self.en(np.stack(np.meshgrid(lon, lat), -1))

    def mm(self, lon, lat):
        X, Y = np.meshgrid(lon[::8], lat[::8])
        m = self.lluvia((Y, X)).astype("float32")
        for oeste, sur, malla, lluvia in self.islas:
            alto, ancho = (n * PASO_ISLAS * AMPLIADAS for n in malla.shape)
            m[(X > oeste) & (X < oeste + ancho) & (Y > sur) & (Y < sur + alto)] = lluvia
        return cv2.resize(m, (len(lon), len(lat)), interpolation=cv2.INTER_CUBIC)


# ---------------------------------------------------------------- color y luz

def srgb(hexa):
    c = np.array([int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mezclar(valor, paradas):
    xs = [p for p, _ in paradas]
    cs = np.array([srgb(c) for _, c in paradas])
    return np.stack([np.interp(valor, xs, cs[:, i]) for i in range(3)], -1).astype("float32")


def ruido(forma, escalas, semilla=7):
    """Ruido suave entre -1 y 1: le quita a la tierra el aspecto de plástico. No representa ningún dato."""
    azar, total = np.random.default_rng(semilla), np.zeros(forma, "float32")
    for e, peso in escalas:
        m = azar.standard_normal((forma[0] // e + 3, forma[1] // e + 3)).astype("float32")
        total += peso * cv2.resize(m, (forma[1], forma[0]), interpolation=cv2.INTER_CUBIC)
    return np.clip(total / sum(p for _, p in escalas) / 1.6, -1, 1)


def color_de(z, lluvia, grano):
    """Abajo manda la lluvia habitual, de la arena de La Guajira a la selva del Pacífico; con la altura vienen cafetales, tierra fría, páramo y nieve."""
    z = z + grano * 110
    bajo = mezclar(lluvia * (1 + 0.12 * grano), [(300, "#d2a566"), (800, "#bd9f58"), (1300, "#8f9a4c"), (2000, "#648f43"), (2800, "#417c42"), (4000, "#27663d"), (7000, "#154a31")])
    alto = mezclar(z, [(900, "#4b8a42"), (1600, "#5f9446"), (2300, "#85994f"), (2900, "#a89b62"), (3400, "#a3946a"), (4000, "#9a8f7e"), (4600, "#d5d8d3"), (4900, "#fbfcfa")])
    k = np.clip((z - 600) / 1100, 0, 1)[..., None]
    k = k * k * (3 - 2 * k)
    return (bajo * (1 - k) + alto * k) * (1 + 0.10 * grano[..., None])


@njit(parallel=True, fastmath=True, cache=True)
def horizonte(h, dx, dy, pasos):
    """Tangente del ángulo al que se ve el cielo en la dirección (dx, dy), en cada punto."""
    alto, ancho = h.shape
    sale = np.zeros_like(h)
    for i in prange(alto):
        for j in range(ancho):
            mejor, base = 0.0, h[i, j]
            for d in pasos:
                y, x = i + dy * d, j + dx * d
                if y < 0 or x < 0 or y > alto - 2 or x > ancho - 2:
                    break
                a, b = int(y), int(x)
                v, u = y - a, x - b
                alt = (h[a, b] * (1 - u) + h[a, b + 1] * u) * (1 - v) + (h[a + 1, b] * (1 - u) + h[a + 1, b + 1] * u) * v
                t = (alt - base) / d
                if t > mejor:
                    mejor = t
            sale[i, j] = mejor
    return sale


SOL = (315, 36)                 # de dónde viene el sol y a cuántos grados del horizonte


def iluminar(tinte, z, pixel, exageracion):
    """Luz de un sol bajo con sombras suaves y del cielo, que llega menos a los valles. Devuelve la imagen en sRGB."""
    h = (z / GRADO / pixel * exageracion).astype("float32")
    gy, gx = np.gradient(h)
    largo = np.sqrt(gx * gx + gy * gy + 1)
    a, e = np.radians(SOL[0]), np.radians(SOL[1])
    sol = np.array([np.sin(a) * np.cos(e), -np.cos(a) * np.cos(e), np.sin(e)])        # x al oriente, y al sur, z arriba
    frente = np.clip((-gx * sol[0] - gy * sol[1] + sol[2]) / largo, 0, None)
    lejos = np.unique(np.round(np.geomspace(1, max(h.shape) / 7, 34))).astype("float32")
    sombra = np.zeros_like(h)
    for giro in (-5, 0, 5):
        b = np.radians(SOL[0] + giro)
        angulo = np.degrees(np.arctan(horizonte(h, np.sin(b), -np.cos(b), lejos)))
        sombra += np.clip((SOL[1] + 5 - angulo) / 12, 0, 1) / 3
    cerca = np.unique(np.round(np.geomspace(1, max(h.shape) / 22, 14))).astype("float32")
    cielo = np.zeros_like(h)
    for k in range(12):
        b = 2 * np.pi * k / 12
        cielo += 1 / (1 + horizonte(h, np.sin(b), -np.cos(b), cerca) ** 2) / 12
    directa = (frente * sombra)[..., None] * np.array([1.0, 0.93, 0.80], "float32") * 1.95
    difusa = (cielo ** 1.5 * (0.55 + 0.45 / largo))[..., None] * np.array([0.80, 0.93, 1.0], "float32") * 0.66
    rebote = ((1 - cielo) * 0.16)[..., None] * np.array([1.0, 0.95, 0.7], "float32")
    x = tinte * (directa + difusa + rebote) * 1.06
    x = x * (1 + x / 6.5) / (1 + x * 0.62)           # recoge las luces altas, como una película
    gris = x.mean(-1, keepdims=True)
    x = np.clip(gris + (x - gris) * 1.06, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4, where=x > 0, out=np.zeros_like(x)) - 0.055)


def trazar(forma, lineas, caja, pixel, grosor):
    """Líneas de longitud y latitud dibujadas en una imagen de ceros y unos."""
    marca = np.zeros(forma, "uint8")
    for linea in lineas:
        p = np.stack([(linea[:, 0] - caja[0]) / pixel, (caja[3] - linea[:, 1]) / pixel], 1)
        cv2.polylines(marca, [np.round(p * 16).astype("int32")], False, 255, grosor, cv2.LINE_AA, 4)
    return marca.astype("float32") / 255


def imagen(alturas, caja, pixel, exageracion, limites=None, municipios=None):
    """La imagen desde arriba de una caja (oeste, sur, este, norte), con la primera fila al norte."""
    oeste, sur, este, norte = caja
    lon, lat = np.arange(oeste + pixel / 2, este, pixel), np.arange(sur + pixel / 2, norte, pixel)
    z = np.clip(alturas.malla(lon, lat), 0, None)[::-1]
    forma = z.shape
    grano = ruido(forma, [(2, 1.0), (5, 0.9), (13, 0.8), (40, 0.7)])
    tinte = color_de(gaussian_filter(z, 1.2), alturas.mm(lon, lat)[::-1], grano)
    x = iluminar(tinte, z + grano * 7, pixel, exageracion)
    if limites is not None:
        d = distance_transform_edt(trazar(forma, limites, caja, pixel, 1) < 0.35)
        x = x * (1 - 0.42 * np.exp(-(d / 1.5) ** 2))[..., None]
    if municipios is not None:
        # Cada municipio, un poco más claro o más oscuro que sus vecinos.
        zonas = list(polygonize(unary_union([shapely.LineString(m) for m in municipios])))
        arbol, tono = shapely.STRtree(zonas), {}
        matiz = np.zeros(forma, "float32")
        for i, zona in enumerate(zonas):
            vecinos = {tono.get(k) for k in arbol.query(zona, predicate="touches")}
            tono[i] = next(t for t in (0, 2, 1, 3, 4, 5, 6, 7) if t not in vecinos)
            q = np.array(zona.exterior.coords)
            cv2.fillPoly(matiz, [np.round(np.stack([(q[:, 0] - oeste) / pixel, (norte - q[:, 1]) / pixel], 1)).astype("int32")], [-0.075, 0.075, -0.02, 0.03, 0, 0, 0, 0][tono[i]])
        x = x * (1 + gaussian_filter(matiz, 1)[..., None])
        # Una línea clara sobre otra oscura más ancha: se ve en la nieve y en la selva.
        x = x * (1 - 0.20 * gaussian_filter(trazar(forma, municipios, caja, pixel, 5), 1.5))[..., None]
        m = 0.42 * trazar(forma, municipios, caja, pixel, 2)[..., None]
        x = x * (1 - m) + np.array([0.95, 0.99, 0.94], "float32") * m
    return Image.fromarray((np.clip(x, 0, 1) * 255 + 0.5).astype("uint8"))


# ---------------------------------------------------------------- geometría

def densificar(p, paso):
    """La línea con un punto al menos cada `paso`, sin quitar los que ya tiene."""
    sale = [p[:1]]
    for a, b in zip(p[:-1], p[1:]):
        n = max(1, int(np.ceil(np.hypot(*(b - a)) / paso)))
        sale.append(a + (b - a) * np.linspace(0, 1, n + 1)[1:, None])
    return np.concatenate(sale)


def aligerar(p, paso):
    """Un punto cada `paso`, más o menos, con los extremos en su sitio."""
    largo = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(2 if not np.allclose(p[0], p[-1]) else 8, int(round(largo[-1] / paso)) + 1)
    t = np.linspace(0, largo[-1], n)
    return np.stack([np.interp(t, largo, p[:, i]) for i in (0, 1)], 1)


def triangular(poligonos, lineas, paso):
    """Cubre los polígonos de triángulos que no cruzan ningún límite. Devuelve los puntos y, por polígono, sus triángulos."""
    zona = unary_union(poligonos)
    oeste, sur, este, norte = zona.bounds
    X, Y = np.meshgrid(np.arange(oeste, este, paso), np.arange(sur, norte, paso))
    X[1::2] += paso / 2
    dentro = np.stack([X.ravel(), Y.ravel()], 1)
    dentro = dentro[shapely.contains_xy(zona, dentro[:, 0], dentro[:, 1])]
    hasta = shapely.distance(shapely.MultiLineString([x for x in lineas]), shapely.points(dentro))
    dentro = dentro[hasta > paso * 0.42]
    for _ in range(12):
        borde = np.unique(np.round(np.concatenate(lineas), 9), axis=0)
        puntos = np.r_[borde, dentro]
        t = Delaunay(puntos).simplices
        orden = {tuple(p): i for i, p in enumerate(borde)}
        lados = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
        hay = set(map(tuple, np.unique(lados, axis=0)))
        faltan, nuevas = 0, []
        for linea in lineas:
            ids = [orden[tuple(np.round(p, 9))] for p in linea]
            sale = [linea[:1]]
            for k, (a, b) in enumerate(zip(ids[:-1], ids[1:])):
                if a != b and (min(a, b), max(a, b)) not in hay:
                    sale.append((linea[k:k + 1] + linea[k + 1:k + 2]) / 2)
                    faltan += 1
                sale.append(linea[k + 1:k + 2])
            nuevas.append(np.concatenate(sale))
        if not faltan:
            break
        lineas = nuevas
    else:
        raise SystemExit("Hay límites que los triángulos siguen cruzando")
    c = puntos[t].mean(1)
    a, b, d = puntos[t[:, 0]], puntos[t[:, 1]], puntos[t[:, 2]]
    giro = (b[:, 0] - a[:, 0]) * (d[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (d[:, 0] - a[:, 0])
    t = np.where((giro < 0)[:, None], t[:, ::-1], t)            # todos miran hacia arriba
    return puntos, [enderezar(t[dentro], np.abs(giro[dentro]) < 1e-6 * paso * paso)
                    for dentro in (shapely.contains_xy(p, c[:, 0], c[:, 1]) for p in poligonos)]


def enderezar(t, sin_area):
    """Un triángulo sin área no dice hacia dónde mira: lo dicen sus vecinos, que recorren al revés el lado que comparten."""
    lados = lambda f: [(f[0], f[1]), (f[1], f[2]), (f[2], f[0])]
    hay = {x for f in t[~sin_area] for x in lados(f)}
    faltan = list(np.flatnonzero(sin_area))
    while faltan:
        # Primero los que ya tienen un vecino derecho; si ninguno, el que siga.
        i = next((i for i in faltan if any(x in hay or x[::-1] in hay for x in lados(t[i]))), faltan[0])
        if any(x in hay for x in lados(t[i])):
            t[i] = t[i][::-1]
        hay.update(lados(t[i]))
        faltan.remove(i)
    return t


def anillos(t):
    """Los bordes de un grupo de triángulos, en orden y con la pieza a la izquierda. Un punto puede repetirse: donde
    falta un triángulo sin área, el borde pasa dos veces por él."""
    lados = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    hay = set(map(tuple, lados))
    sigue = {}
    for a, b in lados:
        if (b, a) not in hay:
            sigue.setdefault(a, []).append(b)
    sale = []
    while sigue:
        inicio = actual = next(iter(sigue))
        anillo = []
        while not anillo or actual != inicio:
            anillo.append(actual)
            siguiente = sigue[actual].pop()
            if not sigue[actual]:
                del sigue[actual]
            actual = siguiente
        sale.append(anillo)
    return sale


def en_bytes(d):
    """Números de 16 bits con signo, los cercanos a cero primero y los bytes bajos aparte de los altos: así comprimen mucho más."""
    d = (np.asarray(d, "int64") + 32_768) % 65_536 - 32_768
    z = np.where(d >= 0, d * 2, -d * 2 - 1)
    return (z & 255).astype("uint8").tobytes() + (z >> 8).astype("uint8").tobytes()


def diferencias(v):
    """Cada número menos el anterior. La resta da la vuelta en 65.536, igual que al leerla."""
    return en_bytes(np.diff(np.r_[0, np.asarray(v, "int64")]))


def empacar_pieza(puntos, t, altura, caja):
    """Una pieza en bytes y lo que hace falta para leerla. Las posiciones van de 0 a 65.535 dentro de la caja; la altura, en metros."""
    usados = np.unique(t)
    oeste, sur, este, norte = caja
    fila = np.round((puntos[usados, 1] - sur) / (norte - sur) * 400)
    usados = usados[np.lexsort((puntos[usados, 0], fila))]
    nuevo = np.full(len(puntos), -1)
    nuevo[usados] = np.arange(len(usados))
    t = nuevo[t]
    t = np.stack([np.roll(f, -int(np.argmin(f))) for f in t])
    t = t[np.lexsort((t[:, 1], t[:, 0]))]
    bordes = anillos(t)
    p = puntos[usados]
    x, y = np.round((p[:, 0] - oeste) / (este - oeste) * 65_535), np.round((p[:, 1] - sur) / (norte - sur) * 65_535)
    z = np.round(altura[usados])
    # De cada triángulo, el primer punto frente al del anterior y los otros dos frente al primero.
    if len(usados) > 65_535:
        raise SystemExit("Una pieza tiene demasiados puntos para 16 bits")
    indice = diferencias(t[:, 0]) + en_bytes(t[:, 1] - t[:, 0]) + en_bytes(t[:, 2] - t[:, 0])
    datos = diferencias(x) + diferencias(y) + diferencias(z) + indice + b"".join(diferencias(b) for b in bordes)
    return datos, {"n": len(usados), "t": len(t), "b": [len(b) for b in bordes]}


# ---------------------------------------------------------------- piezas

def encuadre(z):
    """Alturas entre las que está casi todo un departamento."""
    return [round(float(v)) for v in np.percentile(z, (1, 99.5))]


def main(pedidas):
    DESTINO.mkdir(parents=True, exist_ok=True)
    alturas, deps = Alturas(), departamentos()
    todo = [p for ps in deps.values() for p in ps]
    oeste, sur, este, norte = unary_union(todo).bounds
    caja = [round(v, 4) for v in (oeste - 0.15, sur - 0.15, este + 0.15, norte + 0.15)]
    ruta = DESTINO / "mapa.json"
    mapa = json.loads(ruta.read_text("utf-8")) if ruta.exists() else {"departamentos": {}}
    mapa |= {"lon0": LON0, "lat0": LAT0, "grado": GRADO, "exageracion": EXAGERACION, "caja": caja, "islas": [lugar for _, lugar in ISLAS]}
    lineas_municipios = np.load(AQUI / "municipios.npz")
    lineas_municipios = np.split(lineas_municipios["puntos"].astype(float), lineas_municipios["cortes"])

    if "pais" in pedidas:
        continente = {k: ps[0] for k, ps in deps.items() if k != SAN_ANDRES}
        arcos = linemerge(unary_union([p.exterior for p in continente.values()]))
        lineas = [aligerar(np.array(x.coords), PASO_PAIS * 0.5) for x in arcos.geoms]
        nuevos = {k: max((p for p in polygonize(unary_union([shapely.LineString(x) for x in lineas])) if q.contains(p.representative_point())), key=lambda p: p.area)
                  for k, q in continente.items()}
        puntos, grupos = triangular(list(nuevos.values()), lineas, PASO_PAIS)
        z = alturas.en(puntos)
        bloques, desde = [], 0
        for k, t in zip(nuevos, grupos):
            datos, ficha = empacar_pieza(puntos, t, z, caja)
            mapa["departamentos"].setdefault(k, {})["pais"] = ficha | {"desde": desde}
            bloques.append(datos)
            desde += len(datos)
        datos, ficha, _ = islas_empacadas(deps[SAN_ANDRES], alturas, caja, 0.025)
        mapa["departamentos"].setdefault(SAN_ANDRES, {})["pais"] = ficha | {"desde": desde}
        (DESTINO / "pais.bin").write_bytes(gzip.compress(b"".join([*bloques, datos]), 9, mtime=0))
        im = imagen(alturas, caja, PIXEL_PAIS, EXAGERACION, [np.array(x.coords) for x in arcos.geoms])
        im.save(DESTINO / "pais.webp", quality=84, method=6)
        im.resize((im.width // 2, im.height // 2), Image.LANCZOS).save(DESTINO / "pais-chica.webp", quality=82, method=6)
        sombra(todo, caja)
        print("país", im.size, (DESTINO / "pais.bin").stat().st_size // 1024, "KB de geometría,", (DESTINO / "pais.webp").stat().st_size // 1024, "KB de imagen", flush=True)

    for k, ps in deps.items():
        if k not in pedidas:
            continue
        b = unary_union(ps).bounds
        lado = max(b[2] - b[0], b[3] - b[1])
        margen = lado * 0.02
        c = [round(v, 5) for v in (b[0] - margen, b[1] - margen, b[2] + margen, b[3] + margen)]
        pixel = max(c[2] - c[0], c[3] - c[1]) / LADO
        if k == SAN_ANDRES:
            datos, ficha, z = islas_empacadas(ps, alturas, c, 0.006)
            rango, exag = [0, round(float(z.max()))], EXAGERACION_ISLAS
            mapa["departamentos"].setdefault(k, {})["ampliada"] = AMPLIADAS
        else:
            paso = np.sqrt(ps[0].area / PUNTOS)
            lineas = [aligerar(np.array(ps[0].exterior.coords), paso * 0.8)]
            lineas[0][-1] = lineas[0][0]
            forma = shapely.Polygon(lineas[0])
            puntos, grupos = triangular([forma], lineas, paso)
            z = alturas.en(puntos)
            datos, ficha = empacar_pieza(puntos, grupos[0], z, c)
            rango = encuadre(z)
            exag = round(float(np.clip(0.16 * lado * GRADO / max(1, rango[1] - rango[0]), 1.2, EXAGERACION)), 2)
        (DESTINO / f"{k}.bin").write_bytes(gzip.compress(datos, 9, mtime=0))
        cerca = [x for x in lineas_municipios if x[:, 0].max() > c[0] and x[:, 0].min() < c[2] and x[:, 1].max() > c[1] and x[:, 1].min() < c[3]]
        im = imagen(alturas, c, pixel, exag, municipios=cerca)
        im.save(DESTINO / f"{k}.webp", quality=82, method=6)
        mapa["departamentos"].setdefault(k, {}).update(cerca=ficha, caja=c, exageracion=exag, alturas=rango, centro=[round((b[0] + b[2]) / 2, 4), round((b[1] + b[3]) / 2, 4)], lado=round(lado, 4))
        print(k, im.size, ficha["n"], "puntos, exageración", exag, (DESTINO / f"{k}.bin").stat().st_size // 1024, "+", (DESTINO / f"{k}.webp").stat().st_size // 1024, "KB", flush=True)
    ruta.write_text(json.dumps(mapa, separators=(",", ":"), sort_keys=True), "utf-8")


def islas_empacadas(islas, alturas, caja, paso):
    """San Andrés, Providencia y Santa Catalina en una sola pieza, y la altura de sus puntos."""
    lineas = [aligerar(np.array(p.exterior.coords), paso * 0.8) for p in islas]
    for x in lineas:
        x[-1] = x[0]
    formas = [shapely.Polygon(x) for x in lineas]
    puntos, grupos = triangular(formas, lineas, paso)
    z = alturas.en(puntos)
    return *empacar_pieza(puntos, np.concatenate(grupos), z, caja), z


def sombra(todo, caja):
    oeste, sur, este, norte = caja
    pixel = 0.02
    margen = 1.2
    ancho, alto = round((este - oeste + 2 * margen) / pixel), round((norte - sur + 2 * margen) / pixel)
    m = np.zeros((alto, ancho), "uint8")
    for p in todo:
        q = np.array(p.exterior.coords)
        cv2.fillPoly(m, [np.round(np.stack([(q[:, 0] - oeste + margen) / pixel, (norte + margen - q[:, 1]) / pixel], 1)).astype("int32")], 255)
    a = np.maximum(gaussian_filter(m.astype("float32"), 9) * 0.8, gaussian_filter(m.astype("float32"), 26) * 0.75)
    Image.merge("RGBA", [Image.new("L", (ancho, alto), 0)] * 3 + [Image.fromarray(np.clip(a, 0, 255).astype("uint8"))]).save(DESTINO / "sombra.webp", quality=70, method=6, alpha_quality=70)


if __name__ == "__main__":
    main(set(sys.argv[1:]) or {"pais", *departamentos()})
