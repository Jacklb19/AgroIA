"""
Carga de las tablas de hechos. Cada función recibe los datos ya limpios, les pone las claves de las dimensiones y
reemplaza la carga anterior en una sola transacción. Una clave que no existe es un error: no se descartan filas en
silencio.

`minimo` es la parte de las filas anteriores que debe traer la nueva carga para aceptarla (load.db.reemplazar).
"""
import logging

import pandas as pd
from sqlalchemy import text

from utils.texto import clave

from .db import MINIMO, ErrorCarga, reemplazar

logger = logging.getLogger(__name__)


def _unir(df: pd.DataFrame, dimension: pd.DataFrame, por: list[str], id_: str) -> pd.DataFrame:
    """Agrega la clave `id_` de la dimensión y comprueba que ninguna fila se quede sin ella."""
    df = df.merge(dimension, on=por, how="left", validate="many_to_one")
    sin_clave = df[id_].isna()
    if sin_clave.any():
        ejemplos = df.loc[sin_clave, por].drop_duplicates().head(5).to_dict("records")
        raise ErrorCarga(f"{int(sin_clave.sum())} filas no tienen {id_}. Por ejemplo: {ejemplos}")
    return df


def _con_mes(engine, df: pd.DataFrame) -> pd.DataFrame:
    return _unir(df, pd.read_sql("SELECT id_tiempo, anio, mes FROM dim_tiempo", engine), ["anio", "mes"], "id_tiempo")


def _con_cultivo(engine, df: pd.DataFrame) -> pd.DataFrame:
    df = df.assign(nombre_normalizado=df["cultivo"].map(clave))
    return _unir(df, pd.read_sql("SELECT id_cultivo, nombre_normalizado FROM dim_cultivo", engine),
                 ["nombre_normalizado"], "id_cultivo")


def _en_todas_las_regiones(engine, df: pd.DataFrame) -> pd.DataFrame:
    """El dato es nacional y la tabla lo guarda por región: se repite en las cinco."""
    return df.merge(pd.read_sql("SELECT id_region FROM dim_region_natural", engine), how="cross")


def load_fact_produccion(engine, produccion: pd.DataFrame, minimo: float = MINIMO):
    """`produccion`: resultado de clean_produccion.agregar_produccion. Reemplaza los años que trae."""
    anios = sorted(int(a) for a in produccion["anio"].unique())
    df = _con_mes(engine, _con_cultivo(engine, produccion.assign(mes=12)))
    df["fuente_origen"] = f"EVA {anios[0]}-{anios[-1]} (UPRA)"
    # Las cargas anteriores guardaban el año en enero o en diciembre: se borra por año, no por mes.
    reemplazar(engine, "fact_produccion_agricola", df[[
        "id_municipio", "id_cultivo", "id_tiempo", "area_sembrada_ha", "area_cosechada_ha", "produccion_total_ton",
        "rendimiento_t_ha", "fuente_origen"]],
        "id_tiempo IN (SELECT id_tiempo FROM dim_tiempo WHERE anio = ANY(%s))", (anios,), minimo=minimo)


def load_fact_alerta_enso(engine, oni: pd.DataFrame, minimo: float = MINIMO):
    """`oni`: anio, mes, indice_oni y fase_enso."""
    primero = pd.read_sql("SELECT MIN(anio) AS anio FROM dim_tiempo", engine)["anio"].iat[0]
    df = _en_todas_las_regiones(engine, _con_mes(engine, oni[oni["anio"] >= primero]))
    df = df.assign(fuente_origen="NOAA ONI", es_sintetico=False)
    reemplazar(engine, "fact_alerta_enso", df[[
        "id_tiempo", "id_region", "fase_enso", "indice_oni", "fuente_origen", "es_sintetico"]], minimo=minimo)


def load_fact_precios_insumos(engine, insumos: pd.DataFrame, minimo: float = MINIMO):
    """`insumos`: anio, mes, tipo_insumo, nombre_insumo e indice."""
    df = _en_todas_las_regiones(engine, _con_mes(engine, insumos)).rename(columns={"indice": "precio_cop_unidad"})
    df = df.assign(unidad_medida="Índice (enero de 2021 = 100)", fuente_origen="IPIA (UPRA)", es_sintetico=False)
    reemplazar(engine, "fact_precios_insumos", df[[
        "id_tiempo", "tipo_insumo", "nombre_insumo", "precio_cop_unidad", "unidad_medida", "id_region",
        "fuente_origen", "es_sintetico"]], minimo=minimo)


def load_fact_precio_insumo_departamento(engine, insumos: pd.DataFrame, minimo: float = MINIMO):
    """`insumos`: resultado de extract_insumos_sipsa."""
    llave = ["tipo_insumo", "nombre_insumo", "presentacion"]
    df = _unir(_con_mes(engine, insumos), pd.read_sql("SELECT * FROM dim_insumo", engine), llave, "id_insumo")
    reemplazar(engine, "fact_precio_insumo_departamento", df[[
        "id_insumo", "id_departamento", "id_tiempo", "precio_cop", "numero_articulos"]], minimo=minimo)


def _con_mercado_y_producto(engine, df: pd.DataFrame) -> pd.DataFrame:
    mercados = pd.read_sql("SELECT id_central, nombre_central AS mercado FROM dim_central_abastos", engine)
    productos = pd.read_sql("SELECT id_producto, id_cultivo, nombre_producto AS producto FROM dim_producto_mayorista", engine)
    return _unir(_unir(df, mercados, ["mercado"], "id_central"), productos, ["producto"], "id_producto")


def load_fact_precios_mayoristas(engine, precios: pd.DataFrame, minimo: float = MINIMO):
    """`precios`: resultado de clean_precios.unir_precios."""
    df = _con_mercado_y_producto(engine, _con_mes(engine, precios)).rename(columns={
        "precio_min": "precio_min_cop_kg", "precio_max": "precio_max_cop_kg", "precio_promedio": "precio_promedio_cop_kg"})
    reemplazar(engine, "fact_precios_mayoristas", df[[
        "id_central", "id_producto", "id_cultivo", "id_tiempo", "precio_min_cop_kg", "precio_max_cop_kg",
        "precio_promedio_cop_kg"]], minimo=minimo)


def load_fact_abastecimiento(engine, abastecimiento: pd.DataFrame, minimo: float = MINIMO):
    df = _con_mercado_y_producto(engine, _con_mes(engine, abastecimiento))
    reemplazar(engine, "fact_abastecimiento", df[["id_central", "id_producto", "id_tiempo", "toneladas"]], minimo=minimo)


def retirar_productos_de_dim_cultivo(engine):
    """
    Las cargas anteriores guardaban los productos del SIPSA como cultivos, sin grupo. Al reemplazar los precios nadie
    los usa: se quitan junto con el producto provisional que creó la migración 010.
    """
    with engine.begin() as conn:
        sobran = "SELECT id_cultivo FROM dim_cultivo WHERE familia_botanica IS NULL"
        conn.execute(text(f"""
            DELETE FROM dim_producto_mayorista p WHERE p.id_cultivo IN ({sobran})
              AND NOT EXISTS (SELECT 1 FROM fact_precios_mayoristas f WHERE f.id_producto = p.id_producto)
              AND NOT EXISTS (SELECT 1 FROM fact_abastecimiento f WHERE f.id_producto = p.id_producto)"""))
        usos = conn.execute(text("""
            SELECT conrelid::regclass::text, a.attname FROM pg_constraint c
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            WHERE c.contype = 'f' AND c.confrelid = 'dim_cultivo'::regclass""")).all()
        libres = " AND ".join(f"NOT EXISTS (SELECT 1 FROM {t} x WHERE x.{col} = c.id_cultivo)" for t, col in usos)
        n = conn.execute(text(f"DELETE FROM dim_cultivo c WHERE c.familia_botanica IS NULL AND {libres}")).rowcount
    if n:
        logger.info("dim_cultivo: se retiraron %s productos del SIPSA que no son cultivos de la EVA", n)


def retirar_mercados_sin_datos(engine):
    """Los nombres que el DANE dejó de usar quedan sin precios ni toneladas, y saldrían vacíos en un filtro."""
    with engine.begin() as conn:
        conn.execute(text("""
            DELETE FROM dim_central_abastos c
            WHERE NOT EXISTS (SELECT 1 FROM fact_precios_mayoristas f WHERE f.id_central = c.id_central)
              AND NOT EXISTS (SELECT 1 FROM fact_abastecimiento f WHERE f.id_central = c.id_central)
              AND NOT EXISTS (SELECT 1 FROM fact_precio_diario f WHERE f.id_central = c.id_central)"""))


def load_fact_aptitud_suelo(engine, aptitud: pd.DataFrame, minimo: float = MINIMO):
    """`aptitud`: resultado de extract_aptitud."""
    df = _con_cultivo(engine, aptitud)
    municipios = set(pd.read_sql("SELECT id_municipio FROM dim_municipio", engine)["id_municipio"])
    fuera = sorted(set(df["id_municipio"]) - municipios)
    if fuera:
        logger.warning("Aptitud: códigos de municipio que no están en DIVIPOLA, se omiten: %s", fuera)
        df = df[df["id_municipio"].isin(municipios)]
    reemplazar(engine, "fact_aptitud_suelo", df[[
        "id_municipio", "id_cultivo", "clase_aptitud", "alcance", "pct_alta", "pct_media", "pct_baja", "pct_no_apta",
        "pct_exclusion_legal"]], minimo=minimo)


def load_fact_censo_agropecuario(engine, censo: pd.DataFrame, minimo: float = MINIMO):
    df = _con_mes(engine, censo.assign(anio=censo["anio_censo"], mes=12)).drop(columns=["anio", "mes"])
    anios = [int(a) for a in df["anio_censo"].unique()]
    reemplazar(engine, "fact_censo_agropecuario", df, "anio_censo = ANY(%s)", (anios,), minimo=minimo)


def load_fact_clima_mensual(engine, clima: pd.DataFrame, minimo: float = MINIMO):
    """Lluvia medida en cada estación, con temperatura, humedad y brillo solar estimados para su ubicación."""
    estaciones = pd.read_sql("SELECT id_estacion, id_municipio FROM dim_estacion_ideam", engine)
    df = _unir(_con_mes(engine, clima), estaciones, ["id_estacion"], "id_municipio").assign(temperatura_estimada=True)
    reemplazar(engine, "fact_clima_mensual", df[[
        "id_estacion", "id_municipio", "id_tiempo", "precipitacion_mm", "temperatura_media_c", "temperatura_max_c",
        "temperatura_min_c", "humedad_relativa_pct", "brillo_solar_horas_dia", "temperatura_estimada"]], minimo=minimo)


def load_fact_clima_municipio(engine, clima: pd.DataFrame, minimo: float = MINIMO):
    df = _con_mes(engine, clima).rename(columns={"id": "id_municipio"})
    reemplazar(engine, "fact_clima_municipio", df[[
        "id_municipio", "id_tiempo", "precipitacion_mm", "precipitacion_normal_mm", "spi_3", "clase_spi", "percentil_lluvia_3m",
        "temperatura_media_c", "temperatura_max_c", "temperatura_min_c", "anomalia_temperatura_c",
        "humedad_relativa_pct", "brillo_solar_horas_dia"]], minimo=minimo)
