"""Suma variedades y semestres de las EVA hasta una fila por municipio, cultivo y año."""
import pandas as pd

from utils.texto import clave

LLAVE = ["id_municipio", "cultivo", "anio"]
MEDIDAS = ["area_sembrada_ha", "area_cosechada_ha", "produccion_total_ton"]

# La EVA usa dos nombres para el mismo cultivo en años distintos.
MISMO_CULTIVO = {"Estevia": "Stevia"}


def agregar_produccion(df: pd.DataFrame) -> pd.DataFrame:
    """
    El rendimiento es la producción total entre el área cosechada total. No se recorta el área cosechada a la
    sembrada: la EVA registra en un año cosechas de siembras anteriores, y recortarla infla el rendimiento.
    Sin cosecha no hay rendimiento: queda vacío, no en cero.
    """
    df = df.assign(cultivo=df["cultivo"].replace(MISMO_CULTIVO), anio=df["anio"].astype(int))
    total = df.groupby(LLAVE, as_index=False)[MEDIDAS].sum(min_count=1)
    hubo_cosecha = total["area_cosechada_ha"] > 0
    total["rendimiento_t_ha"] = (total["produccion_total_ton"] / total["area_cosechada_ha"]).where(hubo_cosecha)
    return total


def catalogo_cultivos(df: pd.DataFrame) -> pd.DataFrame:
    """Nombre, clave de cruce, ciclo y grupo de cada cultivo de la EVA."""
    cultivos = (
        df.assign(cultivo=df["cultivo"].replace(MISMO_CULTIVO), ciclo=df["ciclo"].str.lower())
        .groupby("cultivo", as_index=False)[["ciclo", "grupo"]].agg(lambda s: s.mode().iat[0])
        .rename(columns={"cultivo": "nombre_cultivo", "ciclo": "tipo_ciclo", "grupo": "familia_botanica"})
    )
    cultivos["nombre_normalizado"] = cultivos["nombre_cultivo"].map(clave)
    return cultivos
