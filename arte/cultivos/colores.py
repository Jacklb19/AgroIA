"""El color que identifica a cada producto: el más frecuente de su foto entre los vivos. Escribe `web/lib/coloresCultivos.js`.

    python arte/cultivos/colores.py

Se aclara lo justo para que una barra de ese color se distinga sobre el verde oscuro de la portada (contraste de 3 a 1).
"""
import colorsys
import json
from pathlib import Path

import numpy as np
from PIL import Image

WEB = Path(__file__).resolve().parents[2] / "web"
FONDO = (0x0B, 0x2F, 0x22)
A_MANO = {"asai": "#a98be0"}        # es casi negro: se aclara su morado


def luz(c):
    v = [x / 255 / 12.92 if x / 255 <= 0.04045 else ((x / 255 + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def contraste(a, b):
    x, y = sorted((luz(a), luz(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def color(ruta):
    im = np.asarray(Image.open(ruta).convert("RGBA").resize((120, 120))).reshape(-1, 4).astype(float)
    im = im[im[:, 3] > 200][:, :3]
    hsv = np.array([colorsys.rgb_to_hsv(*(p / 255)) for p in im])
    vivos = (hsv[:, 1] > 0.28) & (hsv[:, 2] > 0.25)
    if vivos.sum() < 80:
        vivos[:] = True
    peso = hsv[:, 1] * hsv[:, 2] * vivos
    cuenta = np.bincount((hsv[:, 0] * 24).astype(int) % 24, weights=peso, minlength=24)
    cuenta = cuenta + 0.5 * (np.roll(cuenta, 1) + np.roll(cuenta, -1))
    tono = (cuenta.argmax() + 0.5) / 24
    lejos = np.abs((hsv[:, 0] - tono + 0.5) % 1 - 0.5)
    c = np.average(im, axis=0, weights=peso * np.exp(-(lejos / 0.05) ** 2) + 1e-9)
    h, s, v = colorsys.rgb_to_hsv(*(c / 255))
    s = min(1, s * 1.15)
    while True:
        rgb = tuple(round(x * 255) for x in colorsys.hsv_to_rgb(h, s, v))
        if contraste(rgb, FONDO) >= 4.2 or (v >= 1 and s < 0.3):
            return "#%02x%02x%02x" % rgb
        v, s = min(1, v + 0.03), s if v < 1 else s - 0.04


if __name__ == "__main__":
    colores = {p.stem: A_MANO.get(p.stem) or color(p) for p in sorted((WEB / "public" / "cultivos").glob("*.webp"))}
    filas = "".join(f'  {json.dumps(k)}: {json.dumps(v)},\n' for k, v in colores.items())
    (WEB / "lib" / "coloresCultivos.js").write_text(f"/* Lo escribe arte/cultivos/colores.py: el color de la foto de cada cultivo. */\nexport default {{\n{filas}}};\n", "utf-8", newline="\n")
    print(colores)
