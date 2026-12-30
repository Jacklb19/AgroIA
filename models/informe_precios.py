"""
Informe de cada día de precios mayoristas (tabla informe_precio_diario): lo que más subió y bajó, la brecha entre mercados, el
resumen por departamento, los precios atípicos y cuántas series reportaron. Son cuentas sobre los datos, sin texto generado.
"""
import json
import logging
from datetime import date

import pandas as pd
from sqlalchemy import text

logger = logging.getLogger(__name__)

HISTORIA = 45               # días que se consultan, y con los que se calcula el promedio de cada serie
# Con qué precio se compara el del día, en días hacia atrás. Son los mismos de HACE_UN_DIA y HACE_UNA_SEMANA en web/lib/precios.js:
# hay mercados que reportan una vez por semana.
ANTERIOR, SEMANA = (1, 7), (7, 14)
SERIE_ACTIVA = 30           # días sin reportar para dejar de contar una serie
MAYORES = 8
MERCADOS_BRECHA = 3
MINIMO_Z, UMBRAL_Z = 10, 3.0      # precios que hacen falta para calcularlo, y desviaciones para alejarse de él
SERIE = ["id_central", "id_producto"]
LISTAS = ("mayores_subidas_dia", "mayores_bajadas_dia", "mayores_subidas_7d", "mayores_bajadas_7d", "brecha_entre_mercados",
          "por_departamento", "atipicos")


def _redondear(v, decimales: int = 1):
    return None if pd.isna(v) else round(float(v), decimales)


def _ultimo(df: pd.DataFrame, dia: pd.Timestamp, desde: int, hasta: int, nombre: str) -> pd.Series:
    """Último precio de cada serie entre `hasta` y `desde` días antes."""
    ventana = df[df["fecha"].between(dia - pd.Timedelta(days=hasta), dia - pd.Timedelta(days=desde))]
    return ventana.sort_values("fecha").groupby(SERIE)["precio_prom_kg"].last().rename(nombre)


def _fila(r, **mas) -> dict:
    return {"producto": r.producto, "mercado": r.mercado, "departamento": r.departamento, "precio": _redondear(r.precio_prom_kg, 0), **mas}


def _mayores(hoy: pd.DataFrame, variacion: str, anterior: str, suben: bool) -> list[dict]:
    v = hoy[hoy[variacion] > 0] if suben else hoy[hoy[variacion] < 0]
    return [_fila(r, anterior=_redondear(getattr(r, anterior), 0), var_pct=_redondear(getattr(r, variacion)))
            for r in v.sort_values(variacion, ascending=not suben).head(MAYORES).itertuples()]


def _brechas(hoy: pd.DataFrame) -> list[dict]:
    """Diferencia entre el mercado más caro y el más barato de cada producto."""
    def extremo(r):
        return {"mercado": r["mercado"], "departamento": r["departamento"], "precio": _redondear(r["precio_prom_kg"], 0)}

    brechas = []
    for producto, g in hoy.groupby("producto"):
        if len(g) >= MERCADOS_BRECHA:
            barato, caro = g.loc[g["precio_prom_kg"].idxmin()], g.loc[g["precio_prom_kg"].idxmax()]
            brechas.append({"producto": producto, "n_mercados": len(g), "mediana": _redondear(g["precio_prom_kg"].median(), 0),
                            "mas_barato": extremo(barato), "mas_caro": extremo(caro),
                            "brecha_pct": _redondear((caro["precio_prom_kg"] / barato["precio_prom_kg"] - 1) * 100)})
    return sorted(brechas, key=lambda b: b["brecha_pct"], reverse=True)


def _atipicos(df: pd.DataFrame, hoy: pd.DataFrame, dia: pd.Timestamp) -> list[dict]:
    """Todos los precios a más de tres desviaciones del promedio de los HISTORIA días anteriores, del más alejado al menos."""
    previas = df[df["fecha"].between(dia - pd.Timedelta(days=HISTORIA), dia, inclusive="left")]
    z = hoy.merge(previas.groupby(SERIE)["precio_prom_kg"].agg(promedio="mean", desviacion="std", n="count").reset_index(), on=SERIE)
    z = z[(z["n"] >= MINIMO_Z) & (z["desviacion"] > 0)]
    z = z.assign(z=(z["precio_prom_kg"] - z["promedio"]) / z["desviacion"])
    z = z[z["z"].abs() >= UMBRAL_Z].sort_values("z", key=abs, ascending=False)
    return [_fila(r, z=_redondear(r.z), promedio_45d=_redondear(r.promedio, 0)) for r in z.itertuples(index=False)]


def calcular_informe(df: pd.DataFrame, fecha: date) -> dict:
    """`df`: precios recientes con id_central, mercado, departamento, id_producto, producto, fecha y precio_prom_kg."""
    dia = pd.Timestamp(fecha)
    df = df[df["fecha"] <= dia]
    hoy, activas = df[df["fecha"] == dia], df[df["fecha"] >= dia - pd.Timedelta(days=SERIE_ACTIVA)]
    informe = {
        "fecha": f"{dia:%Y-%m-%d}", "fuente": "DANE - SIPSA (precios mayoristas, $/kg)",
        "cobertura": {"series_activas": len(activas[SERIE].drop_duplicates()), "series_con_dato": len(hoy),
                      "mercados_activos": activas["id_central"].nunique(), "mercados_con_dato": hoy["id_central"].nunique()},
    }
    if hoy.empty:
        return informe | {lista: [] for lista in LISTAS}

    hoy = hoy.join(_ultimo(df, dia, *ANTERIOR, "anterior"), on=SERIE).join(_ultimo(df, dia, *SEMANA, "hace_7d"), on=SERIE)
    hoy = hoy.assign(dia_pct=(hoy["precio_prom_kg"] / hoy["anterior"] - 1) * 100, semana_pct=(hoy["precio_prom_kg"] / hoy["hace_7d"] - 1) * 100)
    return informe | {
        "mayores_subidas_dia": _mayores(hoy, "dia_pct", "anterior", True), "mayores_bajadas_dia": _mayores(hoy, "dia_pct", "anterior", False),
        "mayores_subidas_7d": _mayores(hoy, "semana_pct", "hace_7d", True), "mayores_bajadas_7d": _mayores(hoy, "semana_pct", "hace_7d", False),
        "brecha_entre_mercados": _brechas(hoy),
        "por_departamento": [{"departamento": d, "series": len(g), "var_dia_mediana": _redondear(g["dia_pct"].median()),
                              "var_7d_mediana": _redondear(g["semana_pct"].median()), "suben_dia": int((g["dia_pct"] > 0).sum()),
                              "bajan_dia": int((g["dia_pct"] < 0).sum())} for d, g in hoy.groupby("departamento")],
        "atipicos": _atipicos(df, hoy, dia),
    }


def informes_guardados(engine) -> list[date]:
    with engine.connect() as conn:
        return list(conn.execute(text("SELECT fecha FROM informe_precio_diario ORDER BY fecha")).scalars())


def generar_informe(engine, fecha: date) -> dict:
    """Calcula el informe de un día y lo guarda. Si ya existía, lo reemplaza."""
    df = pd.read_sql(text("""
        SELECT f.id_central, c.nombre_central AS mercado, c.nombre_departamento AS departamento, f.id_producto, p.nombre AS producto,
               f.fecha, f.precio_prom_kg
        FROM fact_precio_diario f JOIN dim_central_abastos c USING (id_central) JOIN dim_producto_precio p USING (id_producto)
        WHERE f.fecha BETWEEN CAST(:f AS DATE) - :dias AND :f"""), engine, params={"f": fecha, "dias": HISTORIA}, parse_dates=["fecha"])
    informe = calcular_informe(df, fecha)
    with engine.begin() as conn:
        conn.execute(text("""
            INSERT INTO informe_precio_diario (fecha, payload) VALUES (:f, CAST(:p AS JSONB))
            ON CONFLICT (fecha) DO UPDATE SET payload = EXCLUDED.payload, generado_at = NOW()"""),
            {"f": fecha, "p": json.dumps(informe, ensure_ascii=False)})
    logger.info("Informe del %s: %s", fecha, informe["cobertura"])
    return informe
