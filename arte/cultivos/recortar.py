"""Saca cada producto y cada objeto de las láminas hechas con IA y lo guarda sin fondo.

    python arte/cultivos/recortar.py número de lámina …        una o varias de las diez de `arte/cultivos/laminas`
    python arte/cultivos/recortar.py                           solo las fotos pequeñas de filas y listas (`mini/`), de las ya recortadas

Las láminas del repositorio están comprimidas y las fotos publicadas salieron de las originales: volver a recortar una da algo muy
parecido, con la orilla un poco peor. Hazlo solo con una lámina nueva.

Cada lámina tiene seis piezas sobre blanco, en 3 columnas y 2 filas. El blanco que toca el borde es fondo; el de adentro (la
pulpa de la yuca o del coco) se queda, salvo en los de CALADOS, que dejan ver el fondo entre tallos y hojas. En la orilla se
quita la parte de blanco que trae cada píxel, para que no salga un halo sobre un fondo oscuro. Necesita opencv-python, scikit-image
y Pillow.
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from skimage.segmentation import watershed

AQUI = Path(__file__).resolve().parent
PUBLICO = AQUI.parents[1] / "web" / "public"
LAMINAS = [
    "platano maiz cafe yuca cana cacao", "arroz palma-de-aceite banano aguacate frijol papa", "name pina mango limon naranja chontaduro",
    "asai guandul cebolla-de-bulbo soya coco batata", "copoazu aji maranon tomate cebolla-de-rama melon", "zanahoria mandarina papaya ahuyama malanga patilla",
    "arracacha arveja cebolla-cabezona-blanca frijol-verde granadilla guayaba", "habichuela lechuga lulo manzana maracuya mora", "pepino-cohombro pimenton remolacha tomate-de-arbol papa-criolla platano-guineo",
    "nube sombrero mapa insumos canasta -",          # «-» es una pieza que no se usa
]
OBJETOS = 10        # la lámina que no trae productos: va a otra carpeta y se guarda más grande
MINI = 128          # el lado de las pequeñas: alcanza para 48 px en una pantalla de teléfono
CALADOS = {"arroz", "asai", "cafe", "chontaduro", "mandarina", "tomate", "zanahoria"}
# Láminas donde cada pieza trae una sombra clara debajo: desde qué brillo y con qué tan poco color se quita. En los objetos hay paja,
# papel y metal, que también son claros: ahí se quita menos.
SOMBRAS = {7: (120, 0.83), 8: (120, 0.83), 9: (120, 0.83), 10: (214, 0.95)}
BLANCOS = {"cebolla-cabezona-blanca", "nube"}           # aquí lo claro es la pieza, no su sombra
# A estas les quedaba debajo un borde claro. En las demás, buscarlo se lleva pedazos de la pieza: el tallo de la lechuga, por ejemplo.
APOYADAS = {"arracacha", "arveja", "cebolla-cabezona-blanca", "frijol-verde", "granadilla", "guayaba", "maracuya", "papa-criolla"}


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


def disco(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def sombra_de(celda, pieza, blanca):
    """La sombra que quedó pegada a la base. Está debajo, es gruesa y se aclara hacia afuera: termina donde el color cambia de
    golpe. En los rincones entre dos frutas es más clara que ellas y con menos color."""
    celda = cv2.GaussianBlur(celda, (0, 0), 0.8)
    color, luz = 1 - celda.min(2) / np.maximum(1, celda.max(2)), celda.max(2)
    lab = cv2.cvtColor((celda / 255).astype("float32"), cv2.COLOR_RGB2LAB)
    salto = np.sqrt(sum(cv2.Sobel(lab[..., k], cv2.CV_32F, *d) ** 2 for k in range(3) for d in ((1, 0), (0, 1))))
    suave = cv2.GaussianBlur(pieza.astype("float32"), (0, 0), 7)
    baja, cruza = cv2.Sobel(suave, cv2.CV_32F, 0, 1), cv2.Sobel(suave, cv2.CV_32F, 1, 0)
    abajo = baja < -0.55 * np.abs(cruza) - 1e-4
    rincon = np.zeros_like(pieza)
    if not blanca:
        cerca = cv2.dilate((abajo & pieza).astype("uint8"), disco(25)) > 0
        rincon = pieza & cerca & (baja < 0.02) & (luz > 110) & (color < 0.62 * np.median(color[pieza]))
        rincon = cv2.morphologyEx(rincon.astype("uint8"), cv2.MORPH_OPEN, disco(7)) > 0
        _, zonas = cv2.connectedComponents((~pieza | rincon).astype("uint8"), connectivity=4)
        rincon &= np.isin(zonas, np.unique(np.r_[zonas[0], zonas[-1], zonas[:, 0], zonas[:, -1]]))
    dentro = cv2.erode((pieza & ~rincon).astype("uint8"), disco(27 if blanca else 19)) > 0
    zona = watershed(salto, np.where(dentro, 1, np.where(pieza & ~rincon, 0, 2)))
    sombra = ((zona == 2) & pieza & (rincon | abajo & (color < 0.62) & (luz > 96))).astype("uint8")
    # Un reflejo en la orilla es delgado; una sombra, no.
    sombra &= cv2.dilate(cv2.morphologyEx(sombra, cv2.MORPH_OPEN, disco(7)), disco(15))
    queda = (pieza & (sombra == 0)).astype("uint8")
    queda = cv2.morphologyEx(queda, cv2.MORPH_CLOSE, disco(9)) & cv2.morphologyEx(queda, cv2.MORPH_OPEN, disco(5))
    return pieza & (queda == 0) & (cv2.dilate(sombra, disco(7)) > 0)


def sin_sombra(celda, rgba, blanca):
    """Quita esa sombra y vuelve a suavizar la orilla solo ahí."""
    sombra = sombra_de(celda, rgba[..., 3] > 12, blanca)
    pieza = (rgba[..., 3] > 12) & ~sombra
    dentro = cv2.erode(pieza.astype("uint8"), np.ones((3, 3), "uint8"), iterations=2) > 0
    _, cerca = cv2.distanceTransformWithLabels((~dentro).astype("uint8"), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    color = np.zeros((cerca.max() + 1, 3), "float32")
    color[cerca[dentro]] = celda[dentro]
    corte = cv2.dilate(sombra.astype("uint8"), np.ones((7, 7), "uint8")) > 0
    alfa = np.clip((cv2.GaussianBlur(pieza.astype("float32"), (0, 0), 1.0) - 0.25) * 2, 0, 1) * 255
    rgb = np.where((corte & ~dentro)[..., None], color[cerca], rgba[..., :3])
    return np.dstack([rgb, np.where(corte, np.minimum(rgba[..., 3], alfa), rgba[..., 3])]).astype("uint8")


def pequenas():
    """La misma foto en 128 px: pesa la tercera parte."""
    for foto in [*(PUBLICO / "cultivos").glob("*.webp"), PUBLICO / "objetos" / "canasta.webp"]:
        destino = foto.parent / "mini" / foto.name
        destino.parent.mkdir(exist_ok=True)
        reducir(Image.open(foto).convert("RGBA"), MINI, destino)


def reducir(imagen, lado, destino):
    """Reduce con el color multiplicado por la transparencia, para que la orilla no se aclare."""
    imagen.convert("RGBa").resize((lado, lado), Image.LANCZOS).convert("RGBA").save(destino, quality=82, method=6, alpha_quality=90)


def recorta(i, archivo, solo=None):
    """Las piezas de la lámina `i`, leída de `archivo`. Con `solo`, únicamente esas."""
    salida, lado_final = ("objetos", 480) if i == OBJETOS else ("cultivos", 300)
    lamina = np.asarray(Image.open(archivo).convert("RGB")).astype("float32")
    h, w = lamina.shape[0] // 2, lamina.shape[1] // 3
    for k, nombre in enumerate(LAMINAS[i - 1].split()):
        if nombre == "-" or (solo and nombre not in solo):
            continue
        f, c = divmod(k, 3)
        celda = lamina[f * h:(f + 1) * h, c * w:(c + 1) * w]
        rgba = sin_fondo(celda, nombre in CALADOS, (255, 1) if nombre in BLANCOS else SOMBRAS.get(i, (255, 1)))
        if nombre in APOYADAS:
            rgba = sin_sombra(celda, rgba, nombre in BLANCOS)
        ys, xs = np.where(rgba[..., 3] > 12)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        lado = max(x1 - x0, y1 - y0) + 8
        cuadro = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
        cuadro.paste(Image.fromarray(rgba[y0:y1, x0:x1], "RGBA"), ((lado - (x1 - x0)) // 2, (lado - (y1 - y0)) // 2))
        destino = PUBLICO / salida / f"{nombre}.webp"
        reducir(cuadro, lado_final, destino)
        print(f"{nombre}: {destino.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    if sys.argv[1:]:
        for n in sys.argv[1:]:
            recorta(int(n), AQUI / "laminas" / f"lamina{n}.webp")
    pequenas()
