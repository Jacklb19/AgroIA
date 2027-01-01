"""Saca cada producto y cada objeto de las láminas hechas con IA y lo guarda sin fondo.

    python arte/cultivos/recortar.py [número de lámina …]          las diez de `arte/cultivos/laminas`, o solo algunas

Cada lámina tiene seis piezas sobre blanco, en 3 columnas y 2 filas. El blanco que toca el borde es fondo; el de adentro (la
pulpa de la yuca o del coco) se queda, salvo en los de CALADOS, que dejan ver el fondo entre tallos y hojas. En la orilla se
quita la parte de blanco que trae cada píxel, para que no salga un halo sobre un fondo oscuro. Necesita opencv-python y Pillow.
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

AQUI = Path(__file__).resolve().parent
PUBLICO = AQUI.parents[1] / "web" / "public"
LAMINAS = [
    "platano maiz cafe yuca cana cacao", "arroz palma-de-aceite banano aguacate frijol papa", "name pina mango limon naranja chontaduro",
    "asai guandul cebolla-de-bulbo soya coco batata", "copoazu aji maranon tomate cebolla-de-rama melon", "zanahoria mandarina papaya ahuyama malanga patilla",
    "arracacha arveja cebolla-cabezona-blanca frijol-verde granadilla guayaba", "habichuela lechuga lulo manzana maracuya mora", "pepino-cohombro pimenton remolacha tomate-de-arbol papa-criolla platano-guineo",
    "nube sombrero mapa insumos canasta -",          # «-» es una pieza que no se usa
]
OBJETOS = 10        # la lámina que no trae productos: va a otra carpeta y se guarda más grande
CALADOS = {"arroz", "asai", "cafe", "chontaduro", "mandarina", "tomate", "zanahoria"}
# Láminas donde cada pieza trae una sombra clara debajo: desde qué brillo y con qué tan poco color se quita. En los objetos hay paja,
# papel y metal, que también son claros: ahí se quita menos.
SOMBRAS = {7: (120, 0.83), 8: (120, 0.83), 9: (120, 0.83), 10: (214, 0.95)}
BLANCOS = {"cebolla-cabezona-blanca", "nube"}           # aquí lo claro es la pieza, no su sombra


def sin_fondo(celda, calado, sombra):
    """La celda en RGBA. `celda` es RGB de 0 a 255. `sombra` dice desde qué brillo y con qué tan poco color lo que toca el
    fondo también se va."""
    menor = celda.min(2)
    claro = ((menor > 240) | ((menor > sombra[0]) & (menor > sombra[1] * celda.max(2)))).astype("uint8")
    n, zonas = cv2.connectedComponents(claro, connectivity=4)
    orilla = np.unique(np.r_[zonas[0], zonas[-1], zonas[:, 0], zonas[:, -1]])
    fondo = np.isin(zonas, orilla[orilla > 0])
    if calado:
        tallas = np.bincount(zonas.ravel())
        fondo |= np.isin(zonas, [k for k in range(1, n) if tallas[k] > 4 and np.median(menor[zonas == k]) > 247])
    dentro = cv2.erode((~fondo).astype("uint8"), np.ones((3, 3), "uint8"), iterations=2).astype(bool)
    # El color de adentro más cercano a cada píxel de la orilla dice cuánto blanco trae mezclado.
    _, cerca = cv2.distanceTransformWithLabels((~dentro).astype("uint8"), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    color = np.zeros((cerca.max() + 1, 3), "float32")
    color[cerca[dentro]] = celda[dentro]
    vecino = color[cerca]
    blanco = 252.0
    falta = np.clip(blanco - celda, 0, None).max(2) / np.maximum(8, (blanco - vecino).max(2))
    alfa = np.where(dentro, 1.0, np.where(fondo, 0.0, np.clip(falta, 0, 1)))
    a = np.maximum(alfa, 0.02)[..., None]
    limpio = np.where(alfa[..., None] > 0, np.clip((celda - (1 - a) * blanco) / a, 0, 255), vecino)
    return np.dstack([limpio, alfa * 255]).astype("uint8")


def main(cuales):
    peso = total = 0
    for i in cuales:
        nombres, (salida, lado_final) = LAMINAS[i - 1], ("objetos", 480) if i == OBJETOS else ("cultivos", 300)
        (PUBLICO / salida).mkdir(parents=True, exist_ok=True)
        lamina = np.asarray(Image.open(AQUI / "laminas" / f"lamina{i}.webp").convert("RGB")).astype("float32")
        h, w = lamina.shape[0] // 2, lamina.shape[1] // 3
        for k, nombre in enumerate(nombres.split()):
            if nombre == "-":
                continue
            f, c = divmod(k, 3)
            rgba = sin_fondo(lamina[f * h:(f + 1) * h, c * w:(c + 1) * w], nombre in CALADOS, (255, 1) if nombre in BLANCOS else SOMBRAS.get(i, (255, 1)))
            ys, xs = np.where(rgba[..., 3] > 12)
            x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            lado = max(x1 - x0, y1 - y0) + 8
            pieza = Image.fromarray(rgba[y0:y1, x0:x1], "RGBA")
            cuadro = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
            cuadro.paste(pieza, ((lado - (x1 - x0)) // 2, (lado - (y1 - y0)) // 2))
            destino = PUBLICO / salida / f"{nombre}.webp"
            # Se reduce con el color multiplicado por la transparencia, para que la orilla no se aclare.
            cuadro.convert("RGBa").resize((lado_final, lado_final), Image.LANCZOS).convert("RGBA").save(destino, quality=82, method=6, alpha_quality=90)
            peso += destino.stat().st_size
            total += 1
    print(f"{total} piezas, {peso / 1024:.0f} KB")


if __name__ == "__main__":
    main([int(n) for n in sys.argv[1:]] or range(1, len(LAMINAS) + 1))
