"""
Arranque del entrenamiento en ModelArts.

ModelArts copia la entrada de OBS a una carpeta local, y sube a OBS lo que quede en la de salida. Entrega las dos rutas
como variables de entorno o como --data_url=… y --train_url=… al final del comando, según cómo se cree el trabajo: aquí
sirven las dos formas. El nombre de la instancia queda en la versión: así se sabe que no se entrenó en otro equipo.
"""
import argparse
import os
import sys

from models.train_pronostico import main

os.environ.setdefault("EJECUCION", os.getenv("MA_CURRENT_INSTANCE_NAME", ""))
ap = argparse.ArgumentParser()
ap.add_argument("--data_url", default=os.getenv("data_url"))
ap.add_argument("--train_url", default=os.getenv("train_url"))
rutas, _ = ap.parse_known_args()        # ModelArts puede agregar otros parámetros
if not (rutas.data_url and rutas.train_url):
    ap.error("faltan las carpetas de entrada (data_url) y de salida (train_url)")

sys.argv = [sys.argv[0], "--datos", rutas.data_url, "--salida", rutas.train_url]
main()
