"""Control de calidad de la lluvia que miden las estaciones automáticas del IDEAM."""
import logging

import pandas as pd

logger = logging.getLogger(__name__)

MES = ["id_estacion", "anio", "mes"]
COMPLETITUD_MINIMA = 0.9     # de los días del mes, y de las lecturas habituales del sensor
# Cuánto puede apartarse un pluviómetro de lo que CHIRPS estima en el mismo punto antes de darlo por dañado.
EXCESO_VECES, EXCESO_MM = 3, 150
TAPADO_VECES, TAPADO_MM = 0.05, 60


def limpiar_lluvia(lluvia: pd.DataFrame, chirps: pd.DataFrame) -> pd.DataFrame:
    """
    Deja solo los meses completos y creíbles de cada estación, sin estimar nada: el mes que no pasa no aparece.

    `lluvia` es el resultado de extract_lluvia_estaciones; `chirps` (id, anio, mes, precipitacion_mm), la estimación
    satelital en la ubicación de cada estación. Se descartan los meses con días o lecturas faltantes, los pluviómetros
    descompuestos (el de Malpelo llegó a marcar 455.000 mm en un mes) y los tapados, que marcan cero en temporada.

    Donde dos sensores miden la misma lluvia queda uno: el que cubre más días y, si empatan, el más cercano al satélite.
    """
    df = lluvia.merge(chirps.rename(columns={"id": "id_estacion", "precipitacion_mm": "satelite"}),
                      on=MES, how="left", validate="many_to_one")
    dias_mes = pd.to_datetime(df[["anio", "mes"]].set_axis(["year", "month"], axis=1).assign(day=1)).dt.days_in_month
    por_dia = df["lecturas"] / df["dias"]
    habitual = por_dia.groupby([df["id_estacion"], df["sensor"]]).transform("median")
    mm, satelite = df["precipitacion_mm"], df["satelite"]
    motivos = {
        "faltan días": df["dias"] < COMPLETITUD_MINIMA * dias_mes,
        "faltan lecturas": por_dia < COMPLETITUD_MINIMA * habitual,
        "sin ubicación comparable": satelite.isna(),
        "exceso imposible": (mm > EXCESO_VECES * satelite + EXCESO_MM) | (mm < 0),
        "pluviómetro tapado": (satelite > TAPADO_MM) & (mm < TAPADO_VECES * satelite),
    }
    descartar = pd.Series(False, index=df.index)
    for motivo, casos in motivos.items():
        logger.info("Lluvia IDEAM: %s meses descartados: %s", int((casos & ~descartar).sum()), motivo)
        descartar |= casos
    limpio = df[~descartar].assign(diferencia=(mm - satelite).abs())
    limpio = limpio.sort_values(["dias", "diferencia"], ascending=[False, True]).drop_duplicates(MES).sort_values(MES)
    logger.info("Lluvia IDEAM: en %s meses de estación había dos sensores y quedó uno", int((~descartar).sum()) - len(limpio))
    return limpio[[*MES, "precipitacion_mm"]].round({"precipitacion_mm": 1}).reset_index(drop=True)
