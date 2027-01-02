"""Lluvia habitual de Colombia, que da el color de la tierra baja en el relieve de Inicio.

    python arte/relieve/lluvia.py <carpeta con los .npz mensuales de CHIRPS>

Escribe `lluvia.npz`: milímetros al año, promedio de 1991 a 2020, en la malla de 0,05° de CHIRPS.
"""
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import distance_transform_edt

RUTA = Path(__file__).parent / "lluvia.npz"
ANIOS = range(1991, 2021)


def main(carpeta: Path):
    total = 0
    for anio in ANIOS:
        for mes in range(1, 13):
            m = np.load(carpeta / f"{anio}{mes:02d}.npz")
            total = total + m["mm"].astype(float)
    mm = total / len(ANIOS)
    # Donde CHIRPS no tiene dato, en el mar, va el del lugar más cercano.
    mm = mm[tuple(distance_transform_edt(np.isnan(mm), return_distances=False, return_indices=True))]
    orden = np.argsort(m["lat"])
    np.savez_compressed(RUTA, lat=m["lat"][orden], lon=m["lon"], mm=np.round(mm[orden]).astype("int16"))
    print(mm.shape, mm.min().round(), mm.max().round(), RUTA.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
