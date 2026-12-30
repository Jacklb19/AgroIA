"""
Aptitud del suelo por cultivo y municipio, de los mapas de zonificación de la UPRA publicados en datos.gov.co.

Cada mapa parte el país en polígonos con una clase: aptitud alta, media, baja, no apta o exclusión legal. Aquí se suma el
área de cada clase por municipio y se expresa como porcentaje del municipio.
"""
import logging
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from config.settings import CODIGO_ACTUAL
from utils.extraction_quality import paginate_socrata

logger = logging.getLogger(__name__)

URL = "https://www.datos.gov.co/resource/{}.json"
DESCARGAS = 4

# Cultivo de la EVA → mapas de la UPRA. Cuando hay varios (un mapa por semestre, o maíz tradicional y tecnificado) se
# promedian sus porcentajes. Algunos mapas son de una sola variedad o sistema: lo dice ALCANCE.
MAPAS = {
    "Aguacate": ["tx7u-frn2"],
    "Ají": ["yhkr-7mkb"],
    "Algodón": ["daig-46wa", "5upd-m29d"],
    "Arroz": ["ibc9-9f7c"],
    "Banano": ["rcfj-3e57"],
    "Cacao": ["jdjx-qer4"],
    "Café": ["kwvf-nwea"],
    "Caña": ["p9xp-sm4v"],
    "Cebolla de bulbo": ["btsg-jtqh", "nxvg-ufyf"],
    "Fresa": ["emsg-94di"],
    "Granadilla": ["aikj-ub3k"],
    "Gulupa o cholupa": ["q6xp-whkm"],
    "Mango": ["xt32-m7dh"],
    "Maracuyá": ["hxs5-w7gt"],
    "Maíz": ["frjn-92um", "a5yc-uszt", "tzga-4zse"],
    "Papa": ["jwn7-76wn", "s455-c4e6", "krw4-fwxq", "xcau-7myt"],
    "Papaya": ["urxm-qzje"],
    "Pimentón": ["ejwn-f7s3"],
    "Piña": ["8fa5-z4v3"],
    "Soya": ["2qt2-dhv7", "hixf-wnis"],
}

ALCANCE = {
    "Aguacate": "Aguacate Hass",
    "Arroz": "Arroz secano mecanizado (no incluye el de riego)",
    "Banano": "Banano de exportación",
    "Caña": "Caña panelera",
    "Maíz": "Maíz tradicional y tecnificado",
}

# Texto de la fuente → columna y clase de la base de datos.
CLASES = {
    "Aptitud alta": "pct_alta",
    "Aptitud media": "pct_media",
    "Aptitud baja": "pct_baja",
    "No apta": "pct_no_apta",
    "Exclusión legal": "pct_exclusion_legal",
}
CLASE_BD = {"pct_alta": "alta", "pct_media": "moderada", "pct_baja": "marginal",
            "pct_no_apta": "no_apta", "pct_exclusion_legal": "no_apta"}


def porcentajes(areas: pd.DataFrame) -> pd.DataFrame:
    """De área por clase (id_municipio, clase, area) a porcentaje del municipio en cada clase."""
    desconocidas = set(areas["clase"]) - set(CLASES)
    if desconocidas:
        raise ValueError(f"La UPRA usa clases de aptitud nuevas: {sorted(desconocidas)}")
    tabla = areas.pivot_table(index="id_municipio", columns="clase", values="area", aggfunc="sum", fill_value=0.0)
    tabla = tabla.rename(columns=CLASES).reindex(columns=list(CLASES.values()), fill_value=0.0)
    return tabla.div(tabla.sum(axis=1), axis=0) * 100


def clase_dominante(pct: pd.DataFrame) -> pd.Series:
    """Clase que ocupa más área. Lo excluido por ley cuenta como no apto."""
    por_clase = pct.T.groupby(CLASE_BD).sum().T
    return por_clase.idxmax(axis=1)


def _mapa(conjunto: str) -> pd.DataFrame:
    filas = paginate_socrata(URL.format(conjunto), {
        "$select": "cod_dane_m, aptitud, sum(area_ha) as area", "$group": "cod_dane_m, aptitud"},
        orden="cod_dane_m, aptitud", timeout=300)
    df = pd.DataFrame(filas).rename(columns={"cod_dane_m": "id_municipio", "aptitud": "clase"})
    df["area"] = pd.to_numeric(df["area"])
    df["id_municipio"] = df["id_municipio"].str.zfill(5).replace(CODIGO_ACTUAL)
    df["clase"] = df["clase"].str.strip().str.capitalize()
    return porcentajes(df)


def extract_aptitud() -> pd.DataFrame:
    """Una fila por municipio y cultivo: porcentaje en cada clase y clase dominante."""
    conjuntos = [m for mapas in MAPAS.values() for m in mapas]
    with ThreadPoolExecutor(DESCARGAS) as grupo:
        por_mapa = dict(zip(conjuntos, grupo.map(_mapa, conjuntos)))
    partes = []
    for cultivo, mapas in MAPAS.items():
        pct = pd.concat([por_mapa[m] for m in mapas]).groupby(level=0).mean()
        partes.append(pct.round(2).assign(
            cultivo=cultivo, alcance=ALCANCE.get(cultivo, cultivo), clase_aptitud=clase_dominante(pct)).reset_index())
    df = pd.concat(partes, ignore_index=True)
    logger.info("Aptitud UPRA: %s cultivos, %s municipios", df["cultivo"].nunique(), df["id_municipio"].nunique())
    return df
