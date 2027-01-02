"""Altitud de un punto según el modelo digital Copernicus de 90 m, servido por Open-Meteo."""
import pandas as pd

from config.settings import DATA_RAW
from utils.descarga import bajar_json

URL = "https://api.open-meteo.com/v1/elevation"
RUTA = DATA_RAW / "elevacion.parquet"
POR_PETICION = 100


def extract_elevacion(puntos: pd.DataFrame) -> pd.Series:
    """
    Metros sobre el nivel del mar de cada punto (lat, lon). El servicio gratuito admite unos 600 puntos por minuto: lo
    consultado se guarda para no repetirlo.
    """
    llaves = puntos["lat"].round(4).astype(str) + "," + puntos["lon"].round(4).astype(str)
    conocidas = pd.read_parquet(RUTA)["altitud"].to_dict() if RUTA.exists() else {}
    faltan = sorted(set(llaves) - set(conocidas))
    RUTA.parent.mkdir(parents=True, exist_ok=True)
    for i in range(0, len(faltan), POR_PETICION):
        lote = faltan[i:i + POR_PETICION]
        lat, lon = zip(*(p.split(",") for p in lote))
        respuesta = bajar_json(URL, params={"latitude": ",".join(lat), "longitude": ",".join(lon)})
        conocidas.update(zip(lote, respuesta["elevation"]))
        pd.Series(conocidas, name="altitud", dtype=float).to_frame().to_parquet(RUTA)
    return llaves.map(conocidas).astype(float)
