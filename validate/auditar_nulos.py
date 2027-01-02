"""
Busca huecos en la base antes de armar tableros: valores vacíos, tablas sin datos, meses que faltan o llegaron a medias y
filas repetidas en las vistas.

  python -m validate.auditar_nulos

Un hueco solo se acepta si está en las listas de abajo, con su razón. Cualquier otro hace que el comando termine con
código 1. Los aceptados se muestran igual, para que quien arme un tablero sepa que existen.
"""
import sys

import pandas as pd
from sqlalchemy import text

from load.db import get_engine

SIN_COSECHA = "ese año no hubo cosecha: no hay rendimiento que calcular"
POR_VENIR = "el año todavía no tiene dato oficial"
SIN_RANGO = "el DANE no publicó ese límite: el boletín en Excel no lo trae y el servicio web a veces lo entrega en cero"
SERIE_NUEVA = "la serie no tiene un precio anterior con el cual comparar"

ESPERADOS = {       # (tabla o vista, columna): (razón, condición de la fila)
    ("fact_produccion_agricola", "rendimiento_t_ha"): (SIN_COSECHA, "area_cosechada_ha = 0"),
    ("pred_pronostico", "rendimiento_real"): (POR_VENIR, "tipo = 'pronostico'"),
    ("pred_pronostico", "shap_top"): ("los factores solo se guardan para los años por venir", "tipo = 'backtest'"),
    ("pred_pronostico", "referencia_t_ha"): ("la referencia solo se usa en los años por venir", "tipo = 'backtest'"),
    ("pred_pronostico", "referencia_anio"): ("la referencia solo se usa en los años por venir", "tipo = 'backtest'"),
    ("v_predicciones_modelo", "rendimiento_real"): (POR_VENIR, "tipo = 'pronostico'"),
    ("v_predicciones_modelo", "error_absoluto"): (POR_VENIR, "tipo = 'pronostico'"),
    **{(v, c): ("más de tres meses sin índice publicado", "fase_enso = 'Sin dato'")
       for v, c in [("v_enso_mensual", "indice_oni"), ("v_enso_mensual", "mes_indice"), ("v_monitor_climatico", "indice_oni"),
                    ("v_clima_municipal", "indice_oni"), ("v_clima_municipal", "mes_indice")]},
    **{(r, c): (SIN_RANGO, "TRUE") for r, c in [
        ("fact_precio_diario", "precio_min_kg"), ("fact_precio_diario", "precio_max_kg"), ("v_precio_actual", "precio_min_kg"),
        ("v_precio_actual", "precio_max_kg"), ("v_precios_diarios", "precio_min_cop_kg"), ("v_precios_diarios", "precio_max_cop_kg"),
        ("fact_precios_mayoristas", "precio_min_cop_kg"), ("v_precios_mayoristas", "precio_min_cop_kg")]},
    **{("v_precio_actual", c): (SERIE_NUEVA, "TRUE")
       for c in ("precio_anterior", "fecha_anterior", "var_dia_pct", "precio_7d", "var_7d_pct")},
    ("dim_producto_precio", "id_cultivo"): ("la EVA no tiene ese cultivo", "nombre_normalizado LIKE 'MANZANA%'"),
    ("model_version", "commit_codigo"): ("entrenado fuera de un repositorio de git", "TRUE"),
    ("model_version", "ejecucion"): ("entrenado en un equipo, no en una plataforma", "TRUE"),
}
# Conversaciones, bitácora de cargas y control de migraciones: no son datos del proyecto.
FUERA = ("chat_", "schema_", "ingest_run", "v_ingest_run")
# Tablas de los modelos anteriores al pronóstico: nada las lee.
SIN_USO = {"pred_alerta_climatica", "pred_rendimiento", "pred_clima_forecast"}

# Vistas con datos por mes, y por qué la fuente deja meses sin dato o a medias. Sin razón no debería faltar ninguno.
MENSUALES = {
    "v_clima_municipal": "",
    "v_alertas_climaticas": "",
    "v_precios_insumos": "",
    "v_precios_insumos_departamento": "",
    "v_monitor_climatico": "el IDEAM perdió lecturas y pocas estaciones llegan al 90 % del mes",
    "v_abastecimiento": "el DANE no publicó el mes o lo entregó a medias",
    "v_precios_mayoristas": "el DANE no publicó la consulta mensual: solo hay los productos de la diaria",
}
POCAS_FILAS = 0.7       # de las que tienen los meses vecinos

LLAVES = {              # columnas que identifican una fila de cada vista
    "v_municipio": "codigo_divipola",
    "v_dashboard_agro": "codigo_divipola, nombre_cultivo, anio",
    "v_monitor_climatico": "nombre_estacion, codigo_divipola, anio, mes",
    "v_predicciones_modelo": "codigo_divipola, nombre_cultivo, anio",
    "v_metricas_modelo": "anios_adelante, casos_evaluados, metodo",
    "v_cobertura_modelo": "anios_adelante, anio",
    "v_alertas_climaticas": "codigo_divipola, anio, mes",
    "v_clima_municipal": "codigo_divipola, anio, mes",
    "v_enso_mensual": "anio, mes",
    "v_pronosticos": "codigo_divipola, nombre_cultivo, anio, escenario",
    "v_precios_mayoristas": "nombre_central, nombre_producto, anio, mes",
    "v_abastecimiento": "nombre_central, nombre_producto, anio, mes",
    "v_precios_insumos": "nombre_insumo, anio, mes",
    "v_precios_insumos_departamento": "codigo_departamento, tipo_insumo, nombre_insumo, presentacion, anio, mes",
    "v_precios_diarios": "nombre_central, nombre_producto, fecha",
    "v_pronostico_precios": "nombre_central, nombre_producto, fecha",
    "v_metricas_precios": "nombre_producto",
    "v_precio_actual": "id_central, id_producto",
    "v_aptitud_suelo": "codigo_divipola, nombre_cultivo",
    "v_censo_agropecuario": "codigo_divipola",
}


def _relaciones(conn) -> pd.DataFrame:
    return pd.read_sql(text("""
        SELECT c.table_name AS relacion, t.table_type = 'VIEW' AS es_vista, c.column_name AS columna
        FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = 'public' ORDER BY es_vista, relacion, c.ordinal_position"""), conn)


def auditar(engine) -> pd.DataFrame:
    """Una fila por columna: relacion, columna, filas, nulos, inesperados y razon."""
    salida = []
    with engine.connect() as conn:
        for relacion, grupo in _relaciones(conn).groupby("relacion", sort=False):
            if relacion.startswith(FUERA):
                continue
            cuentas = ["COUNT(*)"]
            for columna in grupo["columna"]:
                _, condicion = ESPERADOS.get((relacion, columna), ("", "FALSE"))
                cuentas += [f'COUNT(*) FILTER (WHERE "{columna}" IS NULL)',
                            f'COUNT(*) FILTER (WHERE "{columna}" IS NULL AND ({condicion}) IS NOT TRUE)']
            filas, *resto = conn.execute(text(f"SELECT {', '.join(cuentas)} FROM {relacion}")).one()
            for i, columna in enumerate(grupo["columna"]):
                salida.append((relacion, columna, filas, resto[2 * i], resto[2 * i + 1],
                               ESPERADOS.get((relacion, columna), ("",))[0]))
    return pd.DataFrame(salida, columns=["relacion", "columna", "filas", "nulos", "inesperados", "razon"])


def meses_con_huecos(engine) -> pd.DataFrame:
    """Meses sin filas o con muchas menos que sus vecinos: vista, mes, filas, problema y razon (vacía: es un error)."""
    salida = []
    with engine.connect() as conn:
        for vista, razon in MENSUALES.items():
            filas = pd.read_sql(text(f"SELECT anio, mes, COUNT(*) AS n FROM {vista} GROUP BY 1, 2"), conn)
            if filas.empty:
                continue
            n = filas.set_index(pd.PeriodIndex.from_fields(year=filas["anio"], month=filas["mes"], freq="M"))["n"].sort_index()
            n = n.reindex(pd.period_range(n.index[0], n.index[-1], freq="M"), fill_value=0)
            vecinos = n.where(n > 0).rolling(13, center=True, min_periods=1).median()
            for mes in n.index[(n == 0) | (n < POCAS_FILAS * vecinos)]:
                salida.append((vista, str(mes), int(n[mes]), "sin datos" if n[mes] == 0 else "a medias", razon))
    return pd.DataFrame(salida, columns=["vista", "mes", "filas", "problema", "razon"])


def periodos(engine) -> dict[str, str]:
    """Primer y último mes de cada vista mensual: una descarga que se quedó atrás se nota aquí."""
    with engine.connect() as conn:
        return {v: "{} a {}".format(*conn.execute(text(f"SELECT to_char(MIN(make_date(anio, mes, 1)), 'YYYY-MM'),"
                                                       f" to_char(MAX(make_date(anio, mes, 1)), 'YYYY-MM') FROM {v}")).one()) for v in MENSUALES}


def repetidas(engine) -> dict[str, int]:
    """Vistas con más de una fila para la misma llave: un tablero las sumaría dos veces."""
    with engine.connect() as conn:
        sobran = {v: conn.execute(text(f"SELECT COUNT(*) - COUNT(DISTINCT ({llave})) FROM {v}")).scalar()
                  for v, llave in LLAVES.items()}
    return {v: n for v, n in sobran.items() if n}


def _miles(n: int) -> str:
    return f"{n:,}".replace(",", ".")


def main() -> int:
    engine = get_engine()
    df, meses, dobles, errores = auditar(engine), meses_con_huecos(engine), repetidas(engine), []

    por_relacion = df.groupby("relacion", sort=False).agg(filas=("filas", "first"), nulos=("nulos", "sum"))
    for relacion, r in por_relacion.iterrows():
        estado = "vacía" if not r["filas"] else "completa" if not r["nulos"] else f"{_miles(r['nulos'])} nulos"
        print(f"{relacion:32}{_miles(r['filas']):>10} filas   {estado}")
        if not r["filas"] and relacion not in SIN_USO:
            errores.append(f"{relacion}: no tiene datos")

    print("\nNulos aceptados:")
    for f in df[(df["nulos"] > 0) & (df["inesperados"] == 0)].itertuples():
        print(f"  {f.relacion}.{f.columna}: {_miles(f.nulos)} · {f.razon}")
    errores += [f"{f.relacion}.{f.columna}: {_miles(f.inesperados)} nulos en {_miles(f.filas)} filas"
                for f in df[df["inesperados"] > 0].itertuples()]

    print("\nPeriodo de cada serie:")
    for vista, periodo in periodos(engine).items():
        print(f"  {vista}: {periodo}")

    print("\nMeses que la fuente no publicó completos:")
    for (vista, problema, razon), g in meses.groupby(["vista", "problema", "razon"]):
        if razon:
            print(f"  {vista}, {problema}: {', '.join(g['mes'])} · {razon}")
        else:
            errores.append(f"{vista}: {problema} en {', '.join(g['mes'])}")
    errores += [f"{vista}: {_miles(n)} filas repetidas" for vista, n in dobles.items()]

    if errores:
        print("\nHuecos que no deberían estar:", *errores, sep="\n  ")
        return 1
    print("\nNo hay huecos inesperados.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
