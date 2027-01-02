"""
Manifiesto de fuentes: qué se cargó, de dónde salió, de cuándo es y con qué calidad (tabla fuente_dato).
Lo muestran /api/catalogo y /api/calidad, y respalda la procedencia de cada versión del modelo.
"""
import hashlib
import json
from dataclasses import dataclass
from datetime import date

import pandas as pd

from utils.extraction_quality import ficha_socrata

from .db import upsert

DATOS_GOV = "https://www.datos.gov.co/d/"


@dataclass(frozen=True)
class Fuente:
    nombre: str
    entidad: str
    tabla: str
    nivel: str
    unidad: str
    referencia: str = ""      # vacía: conjunto de datos.gov.co con el mismo identificador
    licencia: str = ""        # vacía: la que declara datos.gov.co


DANE = "Uso y transformación permitidos citando la fuente (términos del DANE)"
SIPSA = "https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/sistema-de-informacion-de-precios-sipsa"
FUENTES = {
    "gdxc-w37w": Fuente("División político-administrativa (DIVIPOLA)", "DANE", "dim_municipio", "municipio", "código y grados"),
    "GLO-90": Fuente("Modelo de elevación Copernicus de 90 m", "Agencia Espacial Europea, vía Open-Meteo", "dim_municipio",
                     "municipio", "m", "https://doi.org/10.5270/ESA-c5d3d65", "Licencia libre de Copernicus, con atribución"),
    "uejq-wxrr": Fuente("Evaluaciones Agropecuarias Municipales (EVA)", "UPRA", "fact_produccion_agricola", "municipio",
                        "ha, t y t/ha"),
    "ONI": Fuente("Índice Oceánico El Niño (ONI)", "NOAA", "fact_alerta_enso", "océano Pacífico", "°C",
                  "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt", "Dominio público (Gobierno de EE. UU.)"),
    "CHIRPS": Fuente("Precipitación CHIRPS v3.0", "Climate Hazards Center, UC Santa Bárbara", "fact_clima_municipio",
                     "malla de 0,05°", "mm", "https://doi.org/10.15780/G2JQ0P", "CC BY 4.0"),
    "NASA-POWER": Fuente("Temperatura, humedad y radiación NASA POWER", "NASA Langley Research Center", "fact_clima_municipio",
                         "malla de 0,5° y 1°", "°C, % y MJ/m² al día", "https://power.larc.nasa.gov",
                         "Uso libre citando el proyecto POWER"),
    "nsz2-kzcq": Fuente("Normales climatológicas 1991-2020", "IDEAM", "fact_clima_municipio", "estación",
                        "mm, °C, % y horas al día"),
    "hp9r-jxuu": Fuente("Catálogo nacional de estaciones", "IDEAM", "dim_estacion_ideam", "estación", "grados y m"),
    "s54a-sgyg": Fuente("Precipitación de estaciones automáticas", "IDEAM", "fact_clima_mensual", "estación", "mm"),
    "gwbi-fnzs": Fuente("Índice de precios de insumos agrícolas (IPIA)", "UPRA", "fact_precios_insumos", "país",
                        "índice, enero de 2021 = 100"),
    "SIPSA": Fuente("Precios mayoristas de alimentos (SIPSA)", "DANE", "fact_precios_mayoristas", "mercado", "COP/kg", SIPSA, DANE),
    "SIPSA-DIARIO": Fuente("Precios mayoristas de cada día (SIPSA)", "DANE", "fact_precio_diario", "mercado", "COP/kg", SIPSA, DANE),
    "SIPSA-I": Fuente("Precios de insumos agropecuarios (SIPSA-I)", "DANE", "fact_precio_insumo_departamento", "departamento",
                      "COP por presentación", SIPSA + "/componente-insumos-1", DANE),
    "SIPSA-A": Fuente("Abastecimiento de alimentos (SIPSA)", "DANE", "fact_abastecimiento", "mercado", "t", SIPSA, DANE),
    "SIPRA": Fuente("Zonificación de aptitud del suelo", "UPRA", "fact_aptitud_suelo", "municipio", "% del municipio",
                    "https://www.datos.gov.co/browse?q=zonificacion%20de%20aptitud%20UPRA", "CC BY-SA 4.0"),
    "CNA-2014": Fuente("Censo Nacional Agropecuario 2014", "DANE", "fact_censo_agropecuario", "municipio", "ha",
                       "https://www.dane.gov.co/index.php/estadisticas-por-tema/agropecuario/censo-nacional-agropecuario-2014", DANE),
}


def _calidad(df: pd.DataFrame, llave: list[str] | None) -> dict:
    return {
        "completitud_pct": (df.notna().mean() * 100).round(2).to_dict(),
        "duplicados": int(df.duplicated(subset=llave).sum()),
    }


def registrar(engine, id_fuente: str, df: pd.DataFrame, periodo: str, llave: list[str] | None = None,
              version: date | None = None):
    """
    Anota la carga de una fuente. `df` son los datos como llegaron; `llave`, las columnas que no deberían repetirse, y
    `version`, la fecha que declara la fuente (en datos.gov.co se consulta sola).
    """
    anotar(engine, id_fuente, periodo, len(df), hashlib.sha256(df.to_csv(index=False).encode()).hexdigest(), _calidad(df, llave),
           version=version)


def anotar(engine, id_fuente: str, periodo: str, filas: int, sha256: str, calidad: dict, version: date | None = None,
           descarga: date | None = None):
    """Lo mismo, con las cuentas ya hechas. `descarga`: cuándo llegaron los datos; si falta, hoy."""
    f = FUENTES[id_fuente]
    referencia, licencia = f.referencia, f.licencia
    if not referencia:
        referencia = DATOS_GOV + id_fuente
        version, licencia = ficha_socrata(id_fuente)
    descarga = descarga or date.today()
    upsert(engine, "fuente_dato", pd.DataFrame([{
        "id_fuente": id_fuente, "nombre": f.nombre, "entidad": f.entidad, "referencia": referencia, "licencia": licencia,
        "tabla": f.tabla, "nivel": f.nivel, "periodo": periodo, "unidad": f.unidad,
        # Si la fuente no declara versión, lo único demostrable es que ese día estaba disponible.
        "fecha_version": version or descarga, "fecha_disponible": version or descarga, "fecha_descarga": descarga,
        "filas_origen": filas, "sha256": sha256, "es_sintetico": False, "calidad": json.dumps(calidad, ensure_ascii=False),
    }]), ["id_fuente"])


def procedencia(engine, ids: list[str]) -> list[dict]:
    """
    Fuentes con el formato de model_version.fuentes. `fecha_es_consulta` dice que la fuente no declara versión: la fecha es
    la de la descarga, no la de publicación.
    """
    df = pd.read_sql("SELECT id_fuente, nombre, referencia, fecha_disponible, fecha_version = fecha_descarga AS consulta"
                     " FROM fuente_dato WHERE NOT es_sintetico", engine)
    df = df[df["id_fuente"].isin(ids)]
    faltan = sorted(set(ids) - set(df["id_fuente"]))
    if faltan:
        raise ValueError(f"Faltan en fuente_dato las fuentes {', '.join(faltan)}. Carga los datos antes de entrenar.")
    return [{"nombre": f.nombre, "referencia": f.referencia, "fecha_disponible": f"{f.fecha_disponible:%Y-%m-%d}",
             "fecha_es_consulta": bool(f.consulta)}
            for f in df.itertuples()]
