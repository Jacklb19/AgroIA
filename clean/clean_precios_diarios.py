"""
Precios mayoristas de cada día: deja el servicio web y el boletín del DANE con las mismas columnas y los mismos nombres de
mercado que ya usan los precios mensuales (clean_precios.py).
"""
import logging

import pandas as pd

from clean.clean_precios import MERCADO_RENOMBRADO, PRECIOS, limpiar_rango, nombre_producto
from config.precios import CIUDADES_PROMEDIADAS, GRUPOS, MERCADO_BOLETIN, PRECIO_MAX_KG
from utils.texto import clave

logger = logging.getLogger(__name__)

LLAVE = ["producto", "mercado", "fecha"]


def _validos(df: pd.DataFrame) -> pd.DataFrame:
    """Sin precios imposibles y con una sola fila por producto, mercado y día."""
    bien = df["precio_promedio"].between(1, PRECIO_MAX_KG)
    repetidas = df.duplicated(LLAVE, keep="last")
    if (~bien | repetidas).any():
        logger.warning("SIPSA diario: se omiten %s precios fuera de rango y %s repetidos", int((~bien).sum()), int(repetidas.sum()))
    return df[bien & ~repetidas].reset_index(drop=True)


def limpiar_diarios(df: pd.DataFrame) -> pd.DataFrame:
    """`df`: resultado de extract_sipsa.extract_precios_diarios."""
    df = limpiar_rango(df).assign(
        producto=df["producto"].map({p: nombre_producto(p) for p in df["producto"].unique()}),
        mercado=df["mercado"].replace(MERCADO_RENOMBRADO),
        grupo=df["grupo"].map({g: GRUPOS.get(clave(g), g.capitalize()) for g in df["grupo"].unique()}))
    return _validos(df)[[*LLAVE, "grupo", "id_municipio", *PRECIOS]]


def limpiar_boletin(df: pd.DataFrame) -> pd.DataFrame:
    """`df`: resultado de extract_sipsa_diario.extract_boletin. El mínimo y el máximo quedan vacíos: no los trae."""
    mercados = {m: " ".join(m.split()) for m in df["mercado"].unique()}      # en el Excel llevan saltos de línea
    df = df.assign(producto=df["producto"].map(nombre_producto),
                   mercado=df["mercado"].map({m: MERCADO_BOLETIN.get(n, n) for m, n in mercados.items()}),
                   precio_min=float("nan"), precio_max=float("nan"))
    return _validos(df[~df["mercado"].isin(CIUDADES_PROMEDIADAS)])[[*LLAVE, *PRECIOS]]
