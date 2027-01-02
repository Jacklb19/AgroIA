"""Precios mayoristas del SIPSA por mes, producto y mercado, y su relación con los cultivos de la EVA."""
import logging
import re
from datetime import date

import numpy as np
import pandas as pd

from clean.clean_municipios import Municipios
from utils.texto import clave

logger = logging.getLogger(__name__)

LLAVE = ["producto", "mercado", "anio", "mes"]
PRECIOS = ["precio_min", "precio_max", "precio_promedio"]

# Primera palabra (o palabras) del producto del SIPSA → cultivo de la EVA. Gana el prefijo más largo.
CULTIVO_POR_PREFIJO = {
    "ACELGA": "Acelga", "AGUACATE": "Aguacate", "AGUACATES": "Aguacate", "AHUYAMA": "Ahuyama", "AHUYAMIN": "Ahuyama",
    "AJI": "Ají", "AJO": "Ajo", "APIO": "Apio", "ARANDANO": "Arándano", "ARRACACHA": "Arracacha", "ARROZ": "Arroz",
    "ARVEJA": "Arveja", "BADEA": "Badea", "BANANO": "Banano", "BERENJENA": "Berenjena", "BOROJO": "Borojó",
    "BREVA": "Brevo", "BROCOLI": "Brócoli", "CALABACIN": "Calabacín, calabaza", "CALABAZA": "Calabacín, calabaza",
    "CEBOLLA CABEZONA": "Cebolla de bulbo", "CEBOLLA JUNCA": "Cebolla de rama", "CHOCOLO": "Maíz",
    "CILANTRO": "Cilantro", "CIRUELA": "Ciruela", "COCO": "Coco", "COLES": "Col", "COLIFLOR": "Coliflor",
    "CURUBA": "Curuba", "DURAZNO": "Durazno o albaricoque", "ESPINACA": "Espinaca", "FEIJOA": "Feijoa",
    "FRESA": "Fresa", "FRIJOL": "Frijol", "GARBANZO": "Garbanzo", "GRANADILLA": "Granadilla",
    "GUANABANA": "Guanábana", "GUAYABA": "Guayaba", "GUAYABAS": "Guayaba", "GULUPA": "Gulupa o cholupa",
    "HABA": "Haba", "HABICHUELA": "Habichuela", "HIGO": "Higo", "JENGIBRE": "Jengibre", "LECHUGA": "Lechuga",
    "LECHUGAS": "Lechuga", "LIMON": "Limón", "LULO": "Lulo", "MAIZ": "Maíz", "MANDARINA": "Mandarina",
    "MANDARINAS": "Mandarina", "MANGO": "Mango", "MANGOS": "Mango", "MANZANA NACIONAL": "Manzana",
    "MARACUYA": "Maracuyá", "MELON": "Melón", "MORA": "Mora", "NARANJA": "Naranja", "NARANJAS": "Naranja",
    "PAPA": "Papa", "PAPAS": "Papa", "PAPAYA": "Papaya", "PAPAYAS": "Papaya", "PATILLA": "Patilla",
    "PEPINO COHOMBRO": "Pepino Cohombro", "PEPINO DE RELLENAR": "Pepino Guiso", "PERA NACIONAL": "Pera",
    "PEREJIL": "Perejil", "PIMENTON": "Pimentón", "PINA": "Piña", "PINAS": "Piña", "PITAHAYA": "Pitahaya",
    "PLATANO": "Plátano", "PLATANOS": "Plátano", "RABANO": "Rábano", "REMOLACHA": "Remolacha",
    "REPOLLO": "Repollo", "TANGELO": "Tangelo", "TOMATE": "Tomate", "TOMATES": "Tomate",
    "TOMATE DE ARBOL": "Tomate de árbol", "UCHUVA": "Uchuva", "ULLUCO": "Ulluco", "UVA": "Uva", "YUCA": "Yuca",
    "ZANAHORIA": "Zanahoria", "ZAPOTE": "Zapote", "NAME": "Ñame",
}
# Ni lo importado ni lo procesado refleja el precio de una cosecha del país.
AJENO = re.compile(r"\b(IMPORTAD[AO]|ENLATAD[AO]|ECUATORIAN[AO]|PERUAN[AO])\b")
# Lo que el SIPSA mide y no es un cultivo de la EVA: carnes, pescados, lácteos, procesados y grupos como "Frutas otras".
SIN_CULTIVO = {
    "ACEITE", "ACEITES", "AGUA", "ALAS", "ALMEJAS", "ATUN", "AVENA", "AZUCAR", "BAGRE", "BASA", "BEBIDAS", "BLANQUILLO",
    "BOCACHICO", "BOCADILLO", "CACHAMA", "CAFE", "CALAMAR", "CAMARON", "CAPAZ", "CARNE", "CARNES", "CAZUELA", "CEBOLLA PUERRO",
    "CEBOLLIN", "CERDO", "CEREALES", "CERVEZAS", "CHOCOLATE", "CIDRA", "COLOR", "CONDIMENTOS", "CONFITERIA", "CONSERVAS",
    "CORVINA", "CREMAS", "CUCHUCO", "FECULA", "FRUTAS", "GALLETAS", "GALLINA", "GASEOSAS", "GELATINA", "GRANOS", "GRASAS",
    "HARINA", "HARINAS", "HIERBAS", "HORTALIZAS", "HUEVO", "HUEVOS", "JUGO", "KIWI", "LACTEOS", "LANGOSTINO", "LECHE", "LENTEJA",
    "LOMITOS", "MANTECA", "MANZANA ROYAL", "MARGARINA", "MARISCOS", "MAYONESA", "MENUDENCIAS", "MERLUZA", "MOJARRA", "MOSTAZA",
    "MUSLOS", "NICURO", "PALMITOS", "PANELA", "PARGO", "PASABOCAS", "PASTAS", "PECHUGA", "PESCADO", "PESCADOS", "PIERNA",
    "PIERNAS", "POLLO", "PROCESADOS", "PRODUCTOS", "QUESO", "QUESOS", "RABADILLAS", "RES", "ROBALO", "SAL", "SALMON", "SALSA",
    "SALSAS", "SARDINAS", "SIERRA", "SOPA", "TILAPIA", "TOYO", "TRUCHA", "TUBERCULOS", "VERDURAS", "VINAGRE",
}
MES_PARCIAL = 0.5     # de las toneladas de un mes corriente; por debajo, el DANE publicó el mes a medias

# Mercados cuya ciudad tiene homónimos y no traen el departamento, o usan un nombre corto.
MERCADO_AMBIGUO = {"GRANADA": "50313", "SAN MARTIN": "50689", "VILLANUEVA": "85440"}
# Mercados que el DANE cambió de nombre: uno deja de reportar y el otro sigue, sin una sola fecha en común.
MERCADO_RENOMBRADO = {
    "Cali, Santa Helena": "Cali, Santa Elena",                      # febrero de 2022
    "San Vicente (Antioquia)": "San Vicente Ferrer (Antioquia)",    # noviembre de 2023
    "Pereira, La 41": "Pereira, La 41-Impala",                      # julio de 2025
}
CIUDAD = re.compile(r"^(?P<ciudad>Bogotá, D\.C\.|[^,(]+?)\s*(?:\((?P<depto>[^)]+)\))?(?:,.*)?$")


def nombre_producto(original: str) -> str:
    """Sin el asterisco con que el DANE marca los productos agrupados."""
    return " ".join(original.replace("*", " ").split())


def _prefijos(producto: str) -> list[str]:
    """Las tres, las dos y la primera palabra del producto."""
    palabras = clave(nombre_producto(producto)).replace(",", " ").split()
    return [" ".join(palabras[:n]) for n in (3, 2, 1)]


def cultivo_de(producto: str) -> str | None:
    """Cultivo de la EVA al que corresponde un producto del SIPSA, o None si no es una cosecha del país."""
    if AJENO.search(clave(producto)):
        return None
    return next((CULTIVO_POR_PREFIJO[p] for p in _prefijos(producto) if p in CULTIVO_POR_PREFIJO), None)


def sin_clasificar(productos) -> list[str]:
    """Productos que no están ni entre los cultivos ni entre lo que se excluye a propósito."""
    return sorted(p for p in productos
                  if cultivo_de(p) is None and not AJENO.search(clave(p)) and SIN_CULTIVO.isdisjoint(_prefijos(p)))


def municipio_de(mercado: str, municipios: Municipios) -> str:
    ciudad, departamento = CIUDAD.match(mercado).group("ciudad", "depto")
    codigo = municipios.buscar(ciudad, departamento) or MERCADO_AMBIGUO.get(clave(ciudad))
    if codigo is None:
        raise ValueError(f"No se reconoce el municipio del mercado «{mercado}». Agrégalo a MERCADO_AMBIGUO.")
    return codigo


def normalizar_sipsa(*tablas: pd.DataFrame, antes_de: date) -> list[pd.DataFrame]:
    """
    Deja las consultas del SIPSA con año, mes y un solo nombre por mercado y por producto ("Limón Común" y "Limón
    común" son el mismo). Solo meses completos: los anteriores a `antes_de`.
    """
    tablas = [t[t["fecha"] < pd.Timestamp(antes_de)] for t in tablas]
    originales = pd.unique(pd.concat([t["producto"] for t in tablas]))
    por_clave = {clave(nombre_producto(p)): nombre_producto(p) for p in originales}
    nombres = {p: por_clave[clave(nombre_producto(p))] for p in originales}
    return [t.assign(producto=t["producto"].map(nombres), mercado=t["mercado"].replace(MERCADO_RENOMBRADO),
                     anio=t["fecha"].dt.year, mes=t["fecha"].dt.month) for t in tablas]


def _con_cultivo(df: pd.DataFrame) -> pd.DataFrame:
    """Solo lo que corresponde a un cultivo de la EVA. Un producto nuevo queda fuera, con un aviso."""
    if nuevos := sin_clasificar(df["producto"].unique()):
        logger.warning("SIPSA: productos sin clasificar, no se cargan: %s. Agrégalos a CULTIVO_POR_PREFIJO o a SIN_CULTIVO.",
                       ", ".join(nuevos))
    df = df.assign(cultivo=df["producto"].map({p: cultivo_de(p) for p in df["producto"].unique()}))
    return df.dropna(subset=["cultivo"])


def limpiar_rango(df: pd.DataFrame) -> pd.DataFrame:
    """
    Deja vacío el mínimo o el máximo que el DANE no tiene: en varios días de 2021 lo entrega en cero. Además los redondea al
    peso, como ya viene el promedio, porque con decimales el mínimo podía quedar por encima de él.
    """
    rango = np.floor(df[["precio_min", "precio_max"]].where(lambda p: p > 0) + 0.5)
    return df.assign(precio_min=rango["precio_min"].where(rango["precio_min"] <= df["precio_promedio"]),
                     precio_max=rango["precio_max"].where(rango["precio_max"] >= df["precio_promedio"]))


def unir_precios(diarios: pd.DataFrame, mensuales: pd.DataFrame) -> pd.DataFrame:
    """
    Una fila por producto, mercado y mes: mínimo, máximo y promedio.

    Los productos de la consulta diaria se promedian aquí, con el mismo resultado que publica la mensual. El resto sale
    de la mensual; donde esta trae varias cifras distintas para el mismo mes (diciembre de 2024) no hay cómo saber
    cuál es la buena y se omite.
    """
    d = limpiar_rango(diarios).groupby(LLAVE, as_index=False).agg(
        precio_min=("precio_min", "min"), precio_max=("precio_max", "max"), precio_promedio=("precio_promedio", "mean"))
    m = mensuales.drop_duplicates([*LLAVE, *PRECIOS]).drop_duplicates(LLAVE, keep=False)
    # Si el día más barato vino sin mínimo, el menor de los demás puede superar el promedio del mes: tampoco sirve.
    df = limpiar_rango(pd.concat([d, m], ignore_index=True).drop_duplicates(LLAVE, keep="first"))
    return _con_cultivo(df)[[*LLAVE, "cultivo", *PRECIOS]].reset_index(drop=True)


def resumir_abastecimiento(df: pd.DataFrame) -> pd.DataFrame:
    """
    Toneladas por producto, mercado y mes. Se omiten los meses que el DANE entrega a medias: abril de 2024 trae 19.544 t
    frente a unas 480.000 habituales, y en un gráfico parecería un desplome.
    """
    total = df.groupby(["anio", "mes"])["toneladas"].sum()
    parciales = total[total < MES_PARCIAL * total.median()].index
    if len(parciales):
        logger.warning("SIPSA: meses de abastecimiento a medias, no se cargan: %s", ", ".join(f"{a}-{m:02d}" for a, m in parciales))
        df = df[~pd.MultiIndex.from_frame(df[["anio", "mes"]]).isin(parciales)]
    return _con_cultivo(df).groupby([*LLAVE, "cultivo"], as_index=False)["toneladas"].sum()


def catalogo_mercados(nombres, municipios: Municipios) -> pd.DataFrame:
    """Nombre, ciudad y municipio de cada mercado."""
    unicos = sorted(set(nombres))
    return pd.DataFrame({
        "nombre_central": unicos,
        "ciudad": [CIUDAD.match(n)["ciudad"] for n in unicos],
        "id_municipio": [municipio_de(n, municipios) for n in unicos],
    })
