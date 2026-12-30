"""
Precios mayoristas y abastecimiento de alimentos: servicio web del SIPSA (DANE).

- Precios diarios: 36 productos en 24 mercados desde febrero de 2020, sin meses faltantes.
- Precios mensuales: unos 360 productos en 145 mercados desde febrero de 2023. No trae abril de 2023, agosto de 2024
  ni abril de 2025, y en diciembre de 2024 repite filas con cifras distintas (clean/clean_precios.py las omite).
- Abastecimiento: toneladas que llegan cada mes a los mercados que el DANE mide.
"""
import logging
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

import pandas as pd

from config.settings import DATA_RAW
from utils.descarga import ErrorDescarga, pedir

logger = logging.getLogger(__name__)

URL = "https://appweb.dane.gov.co/sipsaWS/SrvSipsaUpraBeanService"
ESPACIO = "http://servicios.sipsa.co.gov.dane/"
CARPETA = DATA_RAW / "sipsa"
SOBRE = (
    '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ws="' + ESPACIO + '">'
    "<soap:Header/><soap:Body><ws:{operacion}/></soap:Body></soap:Envelope>"
)
TROZO = 1 << 20

PRECIOS = {"artiNombre": "producto", "fuenNombre": "mercado", "enmaFecha": "fecha",
           "minimoKg": "precio_min", "maximoKg": "precio_max", "promedioKg": "precio_promedio",
           "grupNombre": "grupo", "muniId": "id_municipio"}
PRECIOS_MES = {"artiNombre": "producto", "fuenNombre": "mercado", "fechaMesIni": "fecha",
               "minimoKg": "precio_min", "maximoKg": "precio_max", "promedioKg": "precio_promedio"}
ABASTECIMIENTO = {"artiNombre": "producto", "fuenNombre": "mercado", "fechaMesIni": "fecha", "cantidadTon": "toneladas"}


def _descargar(operacion: str, destino: Path) -> Path:
    """Guarda la respuesta en disco: pesa cientos de megabytes y no cabe cómodamente en memoria."""
    destino.parent.mkdir(parents=True, exist_ok=True)
    with (
        pedir(URL, metodo="POST", stream=True, espera=(30, 600), data=SOBRE.format(operacion=operacion).encode(),
              headers={"Content-Type": "application/soap+xml; charset=utf-8"}) as r,
        tempfile.NamedTemporaryFile(dir=destino.parent, delete=False) as tmp,
    ):
        for trozo in r.iter_content(TROZO):
            tmp.write(trozo)
    return Path(tmp.name).replace(destino)


def leer(ruta: Path, campos: dict[str, str]) -> pd.DataFrame:
    """Lee los <return> de la respuesta de uno en uno. Una respuesta cortada es un error, no una serie más corta."""
    filas = []
    try:
        for _, nodo in ET.iterparse(ruta):
            if nodo.tag == "return":
                filas.append([nodo.findtext(c) for c in campos])
                nodo.clear()
    except ET.ParseError as exc:
        raise ErrorDescarga(f"La respuesta del SIPSA llegó incompleta: {exc}") from exc
    if not filas:
        raise ErrorDescarga("El SIPSA respondió sin datos.")
    return pd.DataFrame(filas, columns=list(campos.values()))


def _extraer(operacion: str, archivo: str, campos: dict[str, str], numericas: list[str]) -> pd.DataFrame:
    df = leer(_descargar(operacion, CARPETA / archivo), campos)
    df["fecha"] = pd.to_datetime(df["fecha"].str[:10])
    df[numericas] = df[numericas].apply(pd.to_numeric)
    logger.info("SIPSA %s: %s registros, %s a %s", operacion, len(df), df.fecha.min().date(), df.fecha.max().date())
    return df


def extract_precios_diarios() -> pd.DataFrame:
    """Precio de cada producto en cada mercado y día de toma, en pesos por kilogramo."""
    return _extraer("promediosSipsaParcial", "precios_diarios.xml", PRECIOS, ["precio_min", "precio_max", "precio_promedio"])


def extract_precios_mensuales() -> pd.DataFrame:
    """Mínimo, máximo y promedio de cada producto en cada mercado y mes, en pesos por kilogramo."""
    return _extraer("promediosSipsaMesMadr", "precios_mensuales.xml", PRECIOS_MES,
                    ["precio_min", "precio_max", "precio_promedio"])


def extract_abastecimiento() -> pd.DataFrame:
    """Toneladas de cada producto que llegaron a cada mercado en el mes."""
    return _extraer("promedioAbasSipsaMesMadr", "abastecimiento.xml", ABASTECIMIENTO, ["toneladas"])
