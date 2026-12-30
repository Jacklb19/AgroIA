"""Carga de las dimensiones: región, tiempo, municipio, cultivo, estación, producto y mercado."""
import logging
from datetime import date

import pandas as pd

from clean.clean_municipios import region_por_municipio
from config.settings import REGIONES_NATURALES, YEAR_END, YEAR_START

from .db import ErrorCarga, upsert

logger = logging.getLogger(__name__)

MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio",
         "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def load_dim_region_natural(engine):
    upsert(engine, "dim_region_natural", pd.DataFrame({"nombre_region": REGIONES_NATURALES}), ["nombre_region"])


def load_dim_tiempo(engine, df_oni: pd.DataFrame):
    """Un registro por mes. Un año es "año Niño" si alguno de sus meses hace parte de un episodio según la NOAA."""
    anios_nino = set(df_oni.loc[df_oni["episodio_nino"], "anio"])
    upsert(engine, "dim_tiempo", pd.DataFrame([{
        "fecha": date(anio, mes, 1), "anio": anio, "mes": mes,
        "trimestre": (mes - 1) // 3 + 1, "semestre": "A" if mes <= 6 else "B", "nombre_mes": MESES[mes - 1],
        "es_anio_nino": anio in anios_nino, "es_cierre_anual": mes == 12,
    } for anio in range(YEAR_START, YEAR_END + 1) for mes in range(1, 13)]), ["fecha"])


def load_dim_municipio(engine, divipola: pd.DataFrame, altitud: pd.Series):
    regiones = pd.read_sql("SELECT id_region, nombre_region FROM dim_region_natural", engine)
    df = divipola.rename(columns={"lat": "latitud_centroide", "lon": "longitud_centroide"}).assign(
        id_region=region_por_municipio(divipola).map(regiones.set_index("nombre_region")["id_region"]),
        altitud_msnm=altitud)
    upsert(engine, "dim_municipio", df, ["id_municipio"])


def load_dim_cultivo(engine, cultivos: pd.DataFrame):
    upsert(engine, "dim_cultivo", cultivos, ["nombre_normalizado"])


def load_dim_estacion_ideam(engine, estaciones: pd.DataFrame):
    """`estaciones` ya trae id_municipio (clean_municipios.asignar_estaciones)."""
    df = estaciones.rename(columns={"lat": "latitud", "lon": "longitud"}).assign(
        estado_activa=estaciones["estado"] == "Activa")
    upsert(engine, "dim_estacion_ideam", df[[
        "id_estacion", "nombre_estacion", "tipo_estacion", "latitud", "longitud", "altitud_msnm", "id_municipio",
        "estado_activa"]], ["id_estacion"])


def load_dim_producto_mayorista(engine, productos: pd.DataFrame):
    """`productos` trae producto y cultivo (nombre de la EVA)."""
    cultivos = pd.read_sql("SELECT id_cultivo, nombre_cultivo FROM dim_cultivo", engine)
    df = productos[["producto", "cultivo"]].drop_duplicates("producto").merge(
        cultivos, left_on="cultivo", right_on="nombre_cultivo", how="left", validate="many_to_one")
    if df["id_cultivo"].isna().any():
        raise ErrorCarga(f"Cultivos que no están en la EVA: {sorted(df.loc[df['id_cultivo'].isna(), 'cultivo'].unique())}")
    upsert(engine, "dim_producto_mayorista",
           df[["producto", "id_cultivo"]].rename(columns={"producto": "nombre_producto"}), ["nombre_producto"])


def load_dim_insumo(engine, insumos: pd.DataFrame):
    llave = ["tipo_insumo", "nombre_insumo", "presentacion"]
    upsert(engine, "dim_insumo", insumos[llave].drop_duplicates(), llave)


def load_dim_central_abastos(engine, mercados: pd.DataFrame):
    """`mercados`: nombre_central, ciudad e id_municipio."""
    departamentos = pd.read_sql("SELECT id_municipio, id_departamento, nombre_departamento FROM dim_municipio", engine)
    upsert(engine, "dim_central_abastos", mercados.merge(departamentos, on="id_municipio", how="left"), ["nombre_central", "ciudad"])
