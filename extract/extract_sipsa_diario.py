"""
Boletín diario de precios mayoristas (SIPSA, DANE), en Excel.

Sale cada día hábil, casi siempre antes que los mismos precios en el servicio web (extract_sipsa.py), y pesa unos 340 KB.
Trae menos mercados y solo el precio promedio: sirve para tener el dato del día mientras llega el completo.
"""
import io
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from email.utils import parsedate_to_datetime

import pandas as pd

from config.precios import MESES, URL_BOLETIN
from utils.descarga import ErrorDescarga, bajar, pedir

DIAS_ATRAS = 7          # más que cualquier puente festivo
TAMANO_MINIMO = 50_000  # por debajo es una página de error, no un boletín
FECHA = re.compile(r"(\d{1,2}) de ([a-z]{3})[a-z]* de (\d{4})")


@dataclass(frozen=True)
class Boletin:
    fecha: date
    url: str
    publicado: datetime | None      # cuándo lo subió el DANE, según su servidor


def url_boletin(dia: date) -> str:
    """El del 5 de enero de 2026 termina en 05ene2026.xlsx."""
    return URL_BOLETIN.format(dia=f"{dia.day:02d}{MESES[dia.month - 1]}{dia.year}")


def _consultar(dia: date) -> Boletin | None:
    """Pregunta por el boletín de un día sin descargarlo. None si no existe: festivo, o todavía sin publicar."""
    url = url_boletin(dia)
    try:
        cabeceras = pedir(url, metodo="HEAD", allow_redirects=True).headers
    except ErrorDescarga as exc:
        if exc.codigo == 404:
            return None
        raise
    if int(cabeceras.get("Content-Length", TAMANO_MINIMO)) < TAMANO_MINIMO:
        return None
    modificado = cabeceras.get("Last-Modified")
    return Boletin(dia, url, parsedate_to_datetime(modificado) if modificado else None)


def buscar_boletin(hoy: date) -> Boletin | None:
    """El más reciente de la última semana."""
    dias = [d for n in range(DIAS_ATRAS + 1) if (d := hoy - timedelta(days=n)).weekday() < 5]
    return next((b for d in dias if (b := _consultar(d))), None)


def leer_boletin(contenido: bytes) -> pd.DataFrame:
    """
    fecha, mercado, producto y precio_promedio, con los nombres como vienen.

    La segunda fila trae la fecha en texto y la tercera los mercados, uno cada dos columnas (precio y variación). Los
    productos empiezan en la quinta, mezclados con los títulos de grupo y las notas, que no tienen precios.
    """
    hoja = pd.read_excel(io.BytesIO(contenido), header=None)
    titulo = str(hoja.iat[1, 0])
    if not (m := FECHA.search(titulo.lower())) or m[2] not in MESES:
        raise ErrorDescarga(f"No se reconoce la fecha del boletín: {titulo!r}")
    precios = hoja.iloc[4:, 1::2].set_axis(hoja.iloc[2, 1::2], axis=1).assign(producto=hoja.iloc[4:, 0])
    precios = precios.loc[:, precios.columns.notna()].melt("producto", var_name="mercado", value_name="precio_promedio")
    precios["precio_promedio"] = pd.to_numeric(precios["precio_promedio"], errors="coerce")      # "n.d." es sin dato
    return precios.dropna().assign(fecha=pd.Timestamp(int(m[3]), MESES.index(m[2]) + 1, int(m[1]))).reset_index(drop=True)


def extract_boletin(boletin: Boletin) -> pd.DataFrame:
    df = leer_boletin(bajar(boletin.url))
    if df.empty or df["fecha"].iat[0].date() != boletin.fecha:
        raise ErrorDescarga(f"El boletín del {boletin.fecha} llegó vacío o con otra fecha.")
    return df
