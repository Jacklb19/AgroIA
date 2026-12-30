"""Compara las medidas del informe con la misma cuenta hecha en SQL.

    python -m powerbi.validar            # con el informe abierto y actualizado en Power BI Desktop (Windows)

Cada caso repite un filtro que alguien haría en el informe. Termina con código 1 si alguna cifra no coincide.
"""
import json
import subprocess
import sys
from pathlib import Path

from sqlalchemy import text

from load.db import get_engine

from .exportar_datos import MESES_DIARIOS
from .informe import PRIMERO, ULTIMO

ESPINAL = "Municipio[Lugar] = \"Espinal, Tolima\""
MAIZ = "Cultivo[Cultivo] = \"Maíz\""
P_ESPINAL = "codigo_divipola = '73268' AND nombre_cultivo = 'Maíz'"
UREA = "Insumo[Insumo] = \"Urea 46% (50 kilogramos)\""
S_UREA = "nombre_insumo = 'Urea 46%' AND presentacion = '50 kilogramos'"
P_DIARIO = "nombre_producto = 'Chócolo mazorca' AND nombre_central = 'Bogotá, D.C., Corabastos'"
RECIENTES = f"fecha > (SELECT max(fecha) FROM v_precios_diarios) - interval '{MESES_DIARIOS} months'"
ULT_CLIMA = "(SELECT max(fecha) FROM v_clima_municipal)"

# (nombre, medida, filtros en DAX, consulta en SQL)
CASOS = [
    ("Municipios en sequía, último mes", "Municipios en sequía", [], f"SELECT count(*) FROM v_clima_municipal WHERE fecha = {ULT_CLIMA} AND spi_3 <= -1"),
    ("Municipios en sequía, Tolima", "Municipios en sequía", ["Municipio[Departamento] = \"Tolima\""],
     f"SELECT count(*) FROM v_clima_municipal JOIN v_municipio USING (codigo_divipola) WHERE fecha = {ULT_CLIMA} AND spi_3 <= -1 AND codigo_divipola LIKE '73%'"),
    ("Municipios en sequía, enero de 2016", "Municipios en sequía", ["Calendario[Año] = 2016", "Calendario[Mes] = \"ene\""],
     "SELECT count(*) FROM v_clima_municipal WHERE fecha = '2016-01-01' AND spi_3 <= -1"),
    ("Exceso de lluvia, diciembre de 2010", "Municipios con exceso de lluvia", ["Calendario[Año] = 2010"],
     "SELECT count(*) FROM v_clima_municipal WHERE fecha = '2010-12-01' AND spi_3 >= 1"),
    ("SPI-3 del Espinal", "SPI-3", [ESPINAL], f"SELECT spi_3 FROM v_clima_municipal WHERE fecha = {ULT_CLIMA} AND codigo_divipola = '73268'"),
    ("Lluvia de 2025 en el Espinal", "Lluvia (mm)", [ESPINAL, "Calendario[Año] = 2025"],
     "SELECT sum(precipitacion_mm) FROM v_clima_municipal WHERE codigo_divipola = '73268' AND fecha BETWEEN '2025-01-01' AND '2025-12-31'"),
    ("Lluvia de 3 meses frente a lo normal, Espinal", "Lluvia de 3 meses frente a lo normal", [ESPINAL],
     f"SELECT sum(precipitacion_mm) / sum(precipitacion_normal_mm) - 1 FROM v_clima_municipal WHERE codigo_divipola = '73268' AND fecha > {ULT_CLIMA} - interval '3 months'"),
    ("Diferencia de temperatura del último mes", "Diferencia de temperatura del mes (°C)", [], f"SELECT avg(anomalia_temperatura_c) FROM v_clima_municipal WHERE fecha = {ULT_CLIMA}"),
    ("ONI más reciente", "ONI más reciente", [], "SELECT indice_oni FROM v_enso_mensual WHERE mes_indice = fecha ORDER BY fecha DESC LIMIT 1"),
    ("Lluvia medida, enero de 2025", "Lluvia medida en estaciones (mm)", ["Calendario[Año] = 2025", "Calendario[Mes] = \"ene\""],
     "SELECT avg(precipitacion_mm) FROM v_monitor_climatico WHERE fecha = '2025-01-01'"),
    ("Lluvia de noviembre, sin elegir año", "Lluvia del año elegido (mm)", ["Calendario[Mes] = \"nov\""],
     f"SELECT avg(precipitacion_mm) FROM v_clima_municipal WHERE extract(month FROM fecha) = 11 AND extract(year FROM fecha) = extract(year FROM {ULT_CLIMA})"),
    ("Sequía en un mes sin datos", "Municipios en sequía", ["Calendario[Año] = 2027"], "SELECT NULL::float"),
    ("Producción de 2025", "Producción del último año (t)", [], "SELECT sum(produccion_total_ton) FROM v_dashboard_agro WHERE anio = 2025"),
    ("Producción de maíz, Tolima, 2019", "Producción (t)", [MAIZ, "Municipio[Departamento] = \"Tolima\"", "Calendario[Año] = 2019"],
     "SELECT sum(produccion_total_ton) FROM v_dashboard_agro WHERE nombre_cultivo = 'Maíz' AND codigo_divipola LIKE '73%' AND anio = 2019"),
    ("Área cosechada de 2025", "Área cosechada (ha)", ["Calendario[Año] = 2025"], "SELECT sum(area_cosechada_ha) FROM v_dashboard_agro WHERE anio = 2025"),
    ("Rendimiento del maíz en Colombia, 2025", "Rendimiento (t/ha)", [MAIZ, "Calendario[Año] = 2025"],
     "SELECT sum(produccion_total_ton) / sum(area_cosechada_ha) FROM v_dashboard_agro WHERE nombre_cultivo = 'Maíz' AND anio = 2025"),
    ("Rendimiento sin elegir cultivo", "Rendimiento (t/ha)", ["Calendario[Año] = 2025"], "SELECT NULL::float"),
    ("Cambio anual de la producción de arroz, 2025", "Cambio anual de la producción", ["Cultivo[Cultivo] = \"Arroz\"", "Calendario[Año] = 2025"],
     "SELECT sum(produccion_total_ton) FILTER (WHERE anio = 2025) / sum(produccion_total_ton) FILTER (WHERE anio = 2024) - 1 FROM v_dashboard_agro WHERE nombre_cultivo = 'Arroz'"),
    ("Municipios que producen, 2025", "Municipios con producción", ["Calendario[Año] = 2025"], "SELECT count(DISTINCT codigo_divipola) FROM v_dashboard_agro WHERE anio = 2025 AND produccion_total_ton > 0"),
    ("Sin registro no es sin cosecha", "Rendimiento con aviso", ["Cultivo[Cultivo] = \"Higuerilla\"", "Calendario[Año] = 2025"],
     "SELECT CASE WHEN count(*) = 0 THEN 'Sin dato' END FROM v_dashboard_agro WHERE nombre_cultivo = 'Higuerilla' AND anio = 2025"),
    ("Pronósticos en clima neutral", "Pronósticos", [], "SELECT count(*) FROM v_pronosticos WHERE escenario = 'Neutral'"),
    ("Casos por revisar", "Casos por revisar", [], "SELECT count(*) FROM v_pronosticos WHERE escenario = 'Neutral' AND prioridad_revision = 'Revisar'"),
    ("Casos por revisar con La Niña", "Casos por revisar", ["'Pronóstico'[Escenario] = \"La Niña\""], "SELECT count(*) FROM v_pronosticos WHERE escenario = 'La Niña' AND prioridad_revision = 'Revisar'"),
    ("Municipios con pronóstico", "Municipios con pronóstico", [], "SELECT count(DISTINCT codigo_divipola) FROM v_pronosticos"),
    ("Cultivos con pronóstico", "Cultivos con pronóstico", [], "SELECT count(DISTINCT nombre_cultivo) FROM v_pronosticos"),
    ("Maíz del Espinal, 2026", "Esperado en el primer año (t/ha)", [ESPINAL, MAIZ], f"SELECT rendimiento_predicho FROM v_pronosticos WHERE {P_ESPINAL} AND anio = 2026 AND escenario = 'Neutral'"),
    ("Maíz del Espinal, 2027, El Niño", "Rendimiento esperado (t/ha)", [ESPINAL, MAIZ, "Calendario[Año] = 2027", "'Pronóstico'[Escenario] = \"El Niño\""],
     f"SELECT rendimiento_predicho FROM v_pronosticos WHERE {P_ESPINAL} AND anio = 2027 AND escenario = 'El Niño'"),
    ("Mínimo del maíz del Espinal, 2026", "Mínimo esperado (t/ha)", [ESPINAL, MAIZ, "Calendario[Año] = 2026"], f"SELECT limite_inferior FROM v_pronosticos WHERE {P_ESPINAL} AND anio = 2026 AND escenario = 'Neutral'"),
    ("Último rendimiento del maíz del Espinal", "Último rendimiento (t/ha)", [ESPINAL, MAIZ], f"SELECT DISTINCT referencia_t_ha FROM v_pronosticos WHERE {P_ESPINAL}"),
    ("Precio del maíz amarillo, último mes", "Precio del último mes ($/kg)", ["Producto[Producto] = \"Maíz amarillo trillado\""],
     "SELECT avg(precio_promedio_cop_kg) FROM v_precios_mayoristas WHERE nombre_producto = 'Maíz amarillo trillado' AND fecha = (SELECT max(fecha) FROM v_precios_mayoristas WHERE nombre_producto = 'Maíz amarillo trillado')"),
    ("Maíz amarillo frente a hace un año, mismos mercados", "Precio frente a hace un año", ["Producto[Producto] = \"Maíz amarillo trillado\""],
     "SELECT round((avg(a.precio_promedio_cop_kg) / avg(b.precio_promedio_cop_kg) - 1)::numeric, 3) FROM v_precios_mayoristas a JOIN v_precios_mayoristas b USING (nombre_producto, nombre_central) "
     "WHERE nombre_producto = 'Maíz amarillo trillado' AND a.fecha = (SELECT max(fecha) FROM v_precios_mayoristas WHERE nombre_producto = 'Maíz amarillo trillado') AND b.fecha = a.fecha - interval '1 year'"),
    ("Mercados con maíz amarillo, último mes", "Mercados en el último mes", ["Producto[Producto] = \"Maíz amarillo trillado\""],
     "SELECT count(*) FROM v_precios_mayoristas WHERE nombre_producto = 'Maíz amarillo trillado' AND fecha = (SELECT max(fecha) FROM v_precios_mayoristas WHERE nombre_producto = 'Maíz amarillo trillado')"),
    ("Toneladas de maíz, último mes", "Toneladas del último mes", ["Producto[Producto] = \"Maíz amarillo trillado\""],
     "SELECT sum(toneladas) FROM v_abastecimiento WHERE nombre_cultivo = 'Maíz' AND fecha = (SELECT max(fecha) FROM v_abastecimiento)"),
    ("Toneladas de plátano hartón verde, 2024", "Abastecimiento (t)", ["Producto[Producto] = \"Plátano hartón verde\"", "Calendario[Año] = 2024"],
     "SELECT sum(toneladas) FROM v_abastecimiento WHERE nombre_producto = 'Plátano hartón verde' AND fecha BETWEEN '2024-01-01' AND '2024-12-31'"),
    ("Toneladas que entraron, todas", "Abastecimiento (t)", [], "SELECT sum(toneladas) FROM v_abastecimiento"),
    ("Precio de la urea, último mes", "Precio más reciente del insumo ($)", [UREA],
     f"SELECT avg(precio_cop) FROM v_precios_insumos_departamento WHERE {S_UREA} AND fecha = (SELECT max(fecha) FROM v_precios_insumos_departamento WHERE {S_UREA})"),
    ("Urea frente a hace un año", "Insumo frente a hace un año", [UREA],
     f"SELECT round((avg(a.precio_cop) / avg(b.precio_cop) - 1)::numeric, 3) FROM v_precios_insumos_departamento a JOIN v_precios_insumos_departamento b "
     f"USING (tipo_insumo, nombre_insumo, presentacion, nombre_departamento) WHERE nombre_insumo = 'Urea 46%' AND presentacion = '50 kilogramos' "
     f"AND a.fecha = (SELECT max(fecha) FROM v_precios_insumos_departamento WHERE {S_UREA}) AND b.fecha = a.fecha - interval '1 year'"),
    ("Precio de la urea en Tolima, junio de 2022", "Precio del insumo ($)", [UREA, "'Precio de insumo'[Departamento] = \"Tolima\"", "Calendario[Fecha] = DATE ( 2022, 6, 1 )"],
     f"SELECT precio_cop FROM v_precios_insumos_departamento WHERE {S_UREA} AND nombre_departamento = 'TOLIMA' AND fecha = '2022-06-01'"),
    ("Todos los insumos en un año", "Todos los insumos en un año", [],
     "SELECT a.indice / b.indice - 1 FROM v_precios_insumos a JOIN v_precios_insumos b USING (nombre_insumo) WHERE nombre_insumo = 'indice_total' "
     "AND a.fecha = (SELECT max(fecha) FROM v_precios_insumos) AND b.fecha = a.fecha - interval '1 year'"),
    ("Cobertura del rango de precios", "Cobertura del rango de precios", [],
     "SELECT (metricas_json -> 'publicado' ->> 'cobertura_p10_p90')::float FROM model_version WHERE activo AND nombre_modelo = 'xgboost_precio_diario'"),
    ("Índice de la urea, 2025", "Índice del insumo", ["'Índice de insumos'[Insumo] = \"Urea 46 %\"", "Calendario[Año] = 2025"],
     "SELECT avg(indice) FROM v_precios_insumos WHERE nombre_insumo = 'urea_46' AND fecha BETWEEN '2025-01-01' AND '2025-12-31'"),
    ("Toneladas de maíz (todas sus variedades), 2024", "Abastecimiento del cultivo (t)", ["Producto[Producto] = \"Maíz amarillo trillado\"", "Calendario[Año] = 2024"],
     "SELECT sum(toneladas) FROM v_abastecimiento WHERE nombre_cultivo = 'Maíz' AND fecha BETWEEN '2024-01-01' AND '2024-12-31'"),
    ("Último año de la EVA, como dicen los rótulos", "Último año con producción", [], f"SELECT CASE WHEN max(anio) = {ULTIMO} THEN max(anio) END FROM v_dashboard_agro"),
    ("Primer año pronosticado, como dicen los rótulos", "Primer año pronosticado", [], f"SELECT CASE WHEN min(anio) = {PRIMERO} THEN min(anio) END FROM v_pronosticos"),
    ("Precio diario más reciente", "Precio más reciente ($/kg)", ["Producto[Producto] = \"Chócolo mazorca\"", "Mercado[Mercado] = \"Bogotá, D.C., Corabastos\""], f"SELECT precio_promedio_cop_kg FROM v_precios_diarios WHERE {P_DIARIO} ORDER BY fecha DESC LIMIT 1"),
    ("Precio diario, cambio en 7 días", "Cambio en 7 días", ["Producto[Producto] = \"Chócolo mazorca\"", "Mercado[Mercado] = \"Bogotá, D.C., Corabastos\""],
     f"SELECT round((a.p / (SELECT precio_promedio_cop_kg FROM v_precios_diarios WHERE {P_DIARIO} AND fecha <= a.fecha - 7 ORDER BY fecha DESC LIMIT 1) - 1)::numeric, 3) "
     f"FROM (SELECT fecha, precio_promedio_cop_kg p FROM v_precios_diarios WHERE {P_DIARIO} ORDER BY fecha DESC LIMIT 1) a"),
    ("Precio diario sin elegir mercado", "Precio más reciente ($/kg)", ["Producto[Producto] = \"Chócolo mazorca\""], "SELECT NULL::float"),
    ("Precio esperado en diez días hábiles", "Precio esperado en diez días ($/kg)", ["Producto[Producto] = \"Chócolo mazorca\"", "Mercado[Mercado] = \"Bogotá, D.C., Corabastos\""],
     f"SELECT precio_pronosticado_cop_kg FROM v_pronostico_precios WHERE {P_DIARIO} AND dias_habiles_adelante = 10"),
    ("Error del modelo de precios", "Error del modelo de precios", ["Producto[Producto] = \"Chócolo mazorca\""], "SELECT error_modelo_pct / 100 FROM v_metricas_precios WHERE nombre_producto = 'Chócolo mazorca'"),
    ("Mercados con precio diario", "Mercados con precio diario", [], f"SELECT count(DISTINCT nombre_central) FROM v_precios_diarios WHERE {RECIENTES}"),
    ("Suelo apto para maíz en el Espinal", "Suelo apto (%)", [ESPINAL, MAIZ], f"SELECT pct_alta + pct_media FROM v_aptitud_suelo WHERE {P_ESPINAL}"),
    ("Municipios con más de la mitad apta para maíz", "Municipios con más de la mitad apta", [MAIZ], "SELECT count(*) FROM v_aptitud_suelo WHERE nombre_cultivo = 'Maíz' AND pct_alta + pct_media > 50"),
    ("Hectáreas censadas", "Área rural censada (ha)", [], "SELECT sum(area_total_ha) FROM v_censo_agropecuario"),
    ("Error medio", "Error medio (t/ha)", [], "SELECT avg(error_absoluto) FROM v_predicciones_modelo WHERE tipo = 'backtest'"),
    ("Dentro del rango", "Dentro del rango", [],
     "SELECT avg((rendimiento_real BETWEEN intervalo_confianza_inferior AND intervalo_confianza_superior)::int) FROM v_predicciones_modelo WHERE tipo = 'backtest'"),
    ("Casos evaluados de papa, 2024", "Casos evaluados", ["Cultivo[Cultivo] = \"Papa\"", "Calendario[Año] = 2024"],
     "SELECT count(*) FROM v_predicciones_modelo WHERE tipo = 'backtest' AND nombre_cultivo = 'Papa' AND anio = 2024"),
]

# Filas de cada tabla del modelo frente a su origen
FILAS = {"Municipio": "v_municipio", "Cultivo": "dim_cultivo", "Producción": "v_dashboard_agro", "Pronóstico": "v_pronosticos", "Clima": "v_clima_municipal",
         "Lluvia medida": "v_monitor_climatico", "Precio mensual": "v_precios_mayoristas", "Abastecimiento": "v_abastecimiento", "Índice de insumos": "v_precios_insumos", "Precio de insumo": "v_precios_insumos_departamento",
         "Aptitud del suelo": "v_aptitud_suelo", "Precio diario": f"v_precios_diarios WHERE {RECIENTES}", "Pronóstico de precio": "v_pronostico_precios"}


def dax() -> dict:
    ps = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(Path(__file__).with_name("consultar.ps1"))]
    medidas = ", ".join(f'"c{i}", CALCULATE ( [{m}]{"".join(", " + f for f in fs)} )' for i, (_, m, fs, _) in enumerate(CASOS))
    filas = ", ".join(f"\"f{i}\", COUNTROWS ( '{t}' )" for i, t in enumerate(FILAS))
    # Llaves sin pareja: una fila de datos que no encuentra su municipio, cultivo, fecha, mercado o producto
    huerfanas = "\"h\", " + " + ".join(f"COUNTROWS ( FILTER ( '{a}', ISBLANK ( RELATED ( '{b}'[{c}] ) ) ) )" for a, b, c in (
        ("Producción", "Municipio", "Código"), ("Producción", "Cultivo", "Cultivo"), ("Pronóstico", "Municipio", "Código"), ("Pronóstico", "Cultivo", "Cultivo"),
        ("Clima", "Municipio", "Código"), ("Precio mensual", "Producto", "Producto"), ("Abastecimiento", "Mercado", "Mercado"),
        ("Precio diario", "Producto", "Producto"), ("Precio diario", "Mercado", "Mercado"), ("Pronóstico de precio", "Producto", "Producto"), ("Mercado", "Municipio", "Código"),
        ("Aptitud del suelo", "Cultivo", "Cultivo"), ("Clima", "Calendario", "Fecha"), ("Precio de insumo", "Insumo", "Clave"), ("Precio de insumo", "Calendario", "Fecha"))) + " + 0"
    r = subprocess.run([*ps, "-Json"], input=f"EVALUATE ROW ( {medidas}, {filas}, {huerfanas} )".encode(), capture_output=True, timeout=110)
    if r.returncode:
        raise SystemExit((r.stdout + r.stderr).decode("utf-8", "replace"))
    return json.loads(r.stdout.decode("utf-8-sig"))[0]


def igual(a, b):
    if a is None or b is None or isinstance(b, str):
        return a == b
    return abs(float(a) - float(b)) <= max(1e-6, abs(float(b)) * 1e-6)


def main():
    informe, malas = dax(), 0
    with get_engine().connect() as con:
        for i, (nombre, _, _, sql) in enumerate(CASOS):
            a, b = informe.get(f"[c{i}]"), con.execute(text(sql)).scalar()
            ok = igual(a, b)
            malas += not ok
            print(f"{'bien' if ok else 'MAL ':5} {nombre:48} informe {a}  base {b}")
        for i, (tabla, vista) in enumerate(FILAS.items()):
            a, b = informe.get(f"[f{i}]"), con.execute(text(f"SELECT count(*) FROM {vista}")).scalar()
            ok = igual(a, b)
            malas += not ok
            print(f"{'bien' if ok else 'MAL ':5} filas de {tabla:39} informe {a}  base {b}")
    malas += bool(informe["[h]"])
    print(f"{'MAL ' if informe['[h]'] else 'bien':5} filas sin municipio, cultivo, producto o fecha: {informe['[h]']}")
    print(f"\n{malas} diferencias en {len(CASOS) + len(FILAS) + 1} comprobaciones")
    return 1 if malas else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
