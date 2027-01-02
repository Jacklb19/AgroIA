"""
Precio en pesos de los insumos agrícolas, por departamento y mes desde 2018 (SIPSA-I, DANE).

El DANE publica un Excel con toda la serie, de unos 50 MB, y lo actualiza a mediados de cada mes con los datos del anterior. Trae
una fila por marca, presentación, departamento y mes; aquí se promedian las marcas.
"""
import io
import logging
from datetime import date

import pandas as pd

from config.precios import MESES
from utils.descarga import ErrorDescarga, bajar
from utils.texto import clave

logger = logging.getLogger(__name__)

URL = "https://www.dane.gov.co/files/operaciones/SIPSA/anex-SIPSAInsumos-SeriesHistoricasDep-2018-{anio}.xlsx"
# Hoja: (cómo empieza su título, tipo de insumo). Los tipos que también están en el índice del IPIA se llaman igual.
# Las hojas 2.x y la 3.4 son de ganadería.
HOJAS = {
    "1.1": ("Bioinsumos", "bioinsumo"),
    "1.2": ("Coadyuvantes", "coadyuvante o regulador"),
    "1.3": ("Fertilizantes", "fertilizante"),
    "1.4": ("Fungicidas", "fungicida"),
    "1.5": ("Herbicidas", "herbicida"),
    "1.6": ("Insecticidas", "insecticida"),
    "3.1": ("Arrendamiento", "arriendo de tierra"),
    "3.2": ("Elementos", "elemento agropecuario"),
    "3.3": ("Empaques", "empaque"),
    "3.5": ("Jornales", "jornal"),
    "3.6": ("Material de propagación", "material de propagación"),
    "3.7": ("Servicios", "servicio agrícola"),
}
NOMBRES = ("Nombre del producto", "Nombre del insumo", "Tipo de jornal")      # cambia según la hoja
PRESENTACION = "Presentación del producto"
LLAVE = ["tipo_insumo", "nombre_insumo", "presentacion", "id_departamento", "anio", "mes"]


def _descargar(hoy: date) -> bytes:
    """El nombre del archivo termina en el año del último dato: en enero todavía es el anterior."""
    for anio in (hoy.year, hoy.year - 1):
        try:
            return bajar(URL.format(anio=anio))
        except ErrorDescarga as exc:
            if exc.codigo != 404:
                raise
    raise ErrorDescarga("El DANE cambió el nombre del archivo de insumos por departamento.", 404)


def leer_hoja(hoja: pd.DataFrame, titulo: str, tipo: str) -> pd.DataFrame:
    """El encabezado es la fila que empieza por «Año». Arriba está el título y al final, las notas."""
    primera = hoja.iloc[:, 0].astype(str).str.strip()
    encabezado = primera.eq("Año").to_numpy().argmax()
    if primera.iat[encabezado] != "Año" or not primera[:encabezado].map(clave).str.contains(clave(titulo), regex=False).any():
        raise ErrorDescarga(f"La hoja de insumos «{titulo}» cambió de lugar o de formato.")
    tabla = hoja.iloc[encabezado + 1:].set_axis(hoja.iloc[encabezado].astype(str).str.strip(), axis=1)
    tabla = tabla[tabla["Código departamento"].notna()]
    sin_anio = pd.to_numeric(tabla["Año"], errors="coerce").isna()
    if sin_anio.any():
        logger.warning("SIPSA-I, %s: %s filas sin año, no se cargan", titulo, int(sin_anio.sum()))
        tabla = tabla[~sin_anio]
    nombre = next(c for c in NOMBRES if c in tabla.columns)
    return pd.DataFrame({
        "tipo_insumo": tipo, "nombre_insumo": tabla[nombre].str.split().str.join(" "),
        "presentacion": tabla[PRESENTACION].str.split().str.join(" ") if PRESENTACION in tabla else "No aplica",
        "id_departamento": tabla["Código departamento"].astype(str).str.zfill(2), "anio": tabla["Año"].astype(int),
        "mes": tabla["Mes"].str.strip().str[:3].str.lower().map({m: i for i, m in enumerate(MESES, 1)}),
        "precio": pd.to_numeric(tabla["Precio promedio departamento"]),
    })


def extract_insumos_departamento(hoy: date | None = None) -> pd.DataFrame:
    """Una fila por insumo, presentación, departamento y mes: precio_cop y numero_articulos."""
    libro = pd.ExcelFile(io.BytesIO(_descargar(hoy or date.today())))
    marcas = pd.concat([leer_hoja(libro.parse(h, header=None, dtype=object), *HOJAS[h]) for h in HOJAS], ignore_index=True)
    if incompletas := int(marcas.isna().any(axis=1).sum()):
        raise ErrorDescarga(f"La serie de insumos trae {incompletas} filas sin precio, mes o nombre.")
    df = marcas.groupby(LLAVE, as_index=False).agg(precio_cop=("precio", "mean"), numero_articulos=("precio", "size"))
    logger.info("SIPSA-I: %s precios de %s insumos, hasta %s-%02d", len(df), len(df.drop_duplicates(LLAVE[:3])),
                *df[["anio", "mes"]].iloc[(df["anio"] * 100 + df["mes"]).argmax()])
    return df.assign(precio_cop=df["precio_cop"].round(2))
