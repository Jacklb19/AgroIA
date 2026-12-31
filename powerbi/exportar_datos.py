"""Exporta las vistas de la base a los archivos Parquet que lee el informe de Power BI.

    python -m powerbi.exportar_datos                      # deja los archivos en web/public/datos
    python -m powerbi.exportar_datos --destino carpeta

El informe lee estos archivos desde la página, con datos que ya son públicos. Así se actualiza solo desde powerbi.com,
sin puerta de enlace y sin guardar la contraseña de la base en Power BI.
"""
import argparse
import re
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
from sqlalchemy import text

from load.db import get_engine

from .modelo import TABLAS

MESES_DIARIOS = 24  # la historia completa está en la base; el informe solo necesita comparar con el año anterior
PERIODOS = {"Últimos 30 días": 30, "Últimos 3 meses": 91, "Último año": 365, "Últimos 2 años": 731}
DESTINO = Path(__file__).parents[1] / "web" / "public" / "datos"
MINUSCULAS = {"de", "del", "la", "las", "los", "el", "y", "e", "en"}
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
# El nombre oficial completo no cabe en un filtro.
INSUMOS = {
    "indice_total": "Todos los insumos", "total_fertilizantes": "Fertilizantes (todos)", "total_simples": "Fertilizantes simples",
    "total_compuestos": "Fertilizantes compuestos", "total_plaguicidas": "Plaguicidas (todos)", "total_herbicidas": "Herbicidas (todos)",
    "total_fungicidas": "Fungicidas (todos)", "total_insecticidas": "Insecticidas (todos)", "total_coadyuvantes": "Coadyuvantes",
    "total_molusquicidas": "Molusquicidas", "total_reguladores": "Reguladores de crecimiento", "total_otros": "Otros insumos",
    "urea_46": "Urea 46 %", "urea_sulfato": "Urea + sulfato", "dap_18_46": "DAP 18-46", "kcl_0_0_60": "Cloruro de potasio 0-0-60",
    "sam": "Sulfato de amonio", "_2_4_d": "2,4-D", "_2_4_d_picloram": "2,4-D + picloram", "aminopiralid_2_4_d": "Aminopiralid + 2,4-D",
    "azoxistrobin_difenoconazol": "Azoxistrobin + difenoconazol", "mancozeb_cimoxanil": "Mancozeb + cimoxanil", "mancozeb_metalaxil_m": "Mancozeb + metalaxil-M",
    "propineb_fluopicolide": "Propineb + fluopicolide", "tebuconazol_trifloxistrobin": "Tebuconazol + trifloxistrobin",
    "profenofos_cipermetrina": "Profenofos + cipermetrina", "tiametoxam_lambdacihalotrina": "Tiametoxam + lambdacihalotrina",
    "glufosinato_de_amonio": "Glufosinato de amonio", "metsulfuron_metil": "Metsulfuron metil",
}
TIPOS_INSUMO = {"agregado": "Índice de cada grupo", "fertilizante": "Fertilizante", "fungicida": "Fungicida", "herbicida": "Herbicida", "insecticida": "Insecticida"}
DEPARTAMENTOS_CORTOS = {"Archipiélago de San Andrés, Providencia y Santa Catalina": "San Andrés y Providencia"}

CONSULTAS = {
    "municipio": """
        SELECT codigo_divipola AS "Código", nombre_municipio AS "Municipio", nombre_departamento AS "Departamento",
               nombre_region AS "Región", latitud_centroide AS "Latitud", longitud_centroide AS "Longitud",
               altitud_msnm AS "Altitud"
        FROM v_municipio ORDER BY 1""",
    "cultivo": """
        SELECT nombre_cultivo AS "Cultivo", COALESCE(familia_botanica, 'Sin dato') AS "Grupo",
               initcap(COALESCE(tipo_ciclo, 'sin dato')) AS "Ciclo"
        FROM dim_cultivo ORDER BY 1""",
    "produccion": """
        SELECT codigo_divipola AS "Código", nombre_cultivo AS "Cultivo", make_date(anio, 1, 1) AS "Fecha",
               area_sembrada_ha AS "Área sembrada", area_cosechada_ha AS "Área cosechada",
               produccion_total_ton AS "Producción", rendimiento_t_ha AS "Rendimiento reportado"
        FROM v_dashboard_agro ORDER BY 2, 1, 3""",
    "pronostico": """
        SELECT codigo_divipola AS "Código", nombre_cultivo AS "Cultivo", make_date(anio, 1, 1) AS "Fecha",
               escenario AS "Escenario", rendimiento_predicho AS "Esperado", limite_inferior AS "Mínimo",
               limite_superior AS "Máximo", referencia_t_ha AS "Referencia", referencia_anio AS "Año de referencia",
               prioridad_revision AS "Prioridad"
        FROM v_pronosticos ORDER BY 2, 4, 1, 3""",
    "validacion": """
        SELECT codigo_divipola AS "Código", nombre_cultivo AS "Cultivo", make_date(anio, 1, 1) AS "Fecha",
               rendimiento_real AS "Real", rendimiento_predicho AS "Pronosticado", error_absoluto AS "Error",
               intervalo_confianza_inferior AS "Mínimo", intervalo_confianza_superior AS "Máximo"
        FROM v_predicciones_modelo WHERE tipo = 'backtest' ORDER BY 2, 1, 3""",
    "error_modelo": """
        SELECT anio_evaluado AS "Año evaluado", anios_adelante AS "Años de anticipación",
               replace(casos_evaluados, ' por la limpieza', '') AS "Casos evaluados",
               CASE casos_evaluados WHEN 'Todas las cifras' THEN 1 WHEN 'Solo las que cambiaron' THEN 2 ELSE 3 END AS "Orden de casos",
               metodo AS "Método", CASE metodo WHEN 'Modelo Alpa' THEN 1 WHEN 'Repetir la última cifra' THEN 2 ELSE 3 END AS "Orden de método", numero_casos AS "Casos",
               mae_t_ha AS "Error medio", rmse_t_ha AS "Error cuadrático", r2 AS "R2"
        FROM v_metricas_modelo ORDER BY 2, 3, 4""",
    "cobertura_modelo": """
        SELECT anio AS "Año", anios_adelante AS "Años de anticipación", numero_casos AS "Casos",
               cobertura AS "Todas las cifras", cobertura_solo_las_que_cambiaron AS "Solo las que cambiaron"
        FROM v_cobertura_modelo ORDER BY 2, 1""",
    "clima": """
        SELECT codigo_divipola AS "Código", fecha AS "Fecha", precipitacion_mm AS "Lluvia",
               precipitacion_normal_mm AS "Lluvia normal", spi_3 AS "SPI-3", CASE WHEN spi_3 <= -2 THEN 'Sequía extrema' WHEN spi_3 <= -1.5 THEN 'Sequía severa'
                    WHEN spi_3 <= -1 THEN 'Sequía moderada' ELSE clase_spi END AS "Clase de lluvia",
               temperatura_media_c AS "Temperatura media", temperatura_max_c AS "Temperatura máxima",
               temperatura_min_c AS "Temperatura mínima", anomalia_temperatura_c AS "Diferencia de temperatura",
               humedad_relativa_pct AS "Humedad relativa", brillo_solar_horas_dia AS "Brillo solar"
        FROM v_clima_municipal ORDER BY 2, 1""",
    "lluvia_estaciones": """
        SELECT codigo_divipola AS "Código", nombre_estacion AS "Estación", fecha AS "Fecha",
               precipitacion_mm AS "Lluvia medida"
        FROM v_monitor_climatico ORDER BY 3, 1, 2""",
    "el_nino": """
        SELECT fecha AS "Fecha", indice_oni AS "ONI", fase_enso AS "Fase", mes_indice AS "Mes del índice"
        FROM v_enso_mensual WHERE mes_indice = fecha ORDER BY 1""",
    "precio_mensual": """
        SELECT nombre_central AS "Mercado", nombre_producto AS "Producto", fecha AS "Fecha",
               precio_min_cop_kg AS "Precio mínimo",
               precio_max_cop_kg AS "Precio máximo", precio_promedio_cop_kg AS "Precio promedio"
        FROM v_precios_mayoristas ORDER BY 2, 1, 3""",
    "precio_diario": f"""
        SELECT nombre_central AS "Mercado", nombre_producto AS "Producto", fecha AS "Fecha", precio_min_cop_kg AS "Precio mínimo",
               precio_max_cop_kg AS "Precio máximo", precio_promedio_cop_kg AS "Precio promedio"
        FROM v_precios_diarios WHERE fecha > (SELECT max(fecha) FROM v_precios_diarios) - interval '{MESES_DIARIOS} months' ORDER BY 2, 1, 3""",
    "pronostico_precio": """
        SELECT nombre_central AS "Mercado", nombre_producto AS "Producto", fecha AS "Fecha", dias_habiles_adelante AS "Días hábiles",
               precio_pronosticado_cop_kg AS "Esperado", limite_inferior_cop_kg AS "Mínimo", limite_superior_cop_kg AS "Máximo",
               metodo AS "Método", initcap(confianza) AS "Confianza"
        FROM v_pronostico_precios ORDER BY 2, 1, 3""",
    "error_precio": """
        SELECT nombre_producto AS "Producto", numero_casos AS "Casos", error_modelo_pct / 100 AS "Error del modelo",
               error_ultimo_precio_pct / 100 AS "Error del último precio",
               (SELECT (v.metricas_json -> 'publicado' ->> 'cobertura_p10_p90')::float FROM model_version v WHERE v.id_version = m.id_version) AS "Cobertura del rango"
        FROM v_metricas_precios m ORDER BY 1""",
    "abastecimiento": """
        SELECT nombre_central AS "Mercado", nombre_producto AS "Producto", fecha AS "Fecha", toneladas AS "Toneladas"
        FROM v_abastecimiento ORDER BY 2, 1, 3""",
    "producto": """
        SELECT nombre_producto AS "Producto", nombre_cultivo AS "Cultivo" FROM v_precios_mayoristas
        UNION SELECT nombre_producto, nombre_cultivo FROM v_abastecimiento
        UNION SELECT nombre_producto, NULLIF(nombre_cultivo, 'Sin cultivo en la EVA') FROM v_precios_diarios ORDER BY 1""",
    "mercado": """
        SELECT nombre_central AS "Mercado", codigo_divipola AS "Código" FROM v_precios_mayoristas
        UNION SELECT nombre_central, codigo_divipola FROM v_abastecimiento
        UNION SELECT nombre_central, codigo_divipola FROM v_precios_diarios ORDER BY 1""",
    "indice_insumos": """
        SELECT fecha AS "Fecha", tipo_insumo AS "Tipo", nombre_insumo AS "Insumo", indice AS "Índice"
        FROM v_precios_insumos ORDER BY 2, 3, 1""",
    "precio_insumo": """
        SELECT tipo_insumo AS "Tipo", nombre_insumo AS "Nombre", presentacion AS "Presentación", nombre_departamento AS "Departamento",
               fecha AS "Fecha", precio_cop AS "Precio"
        FROM v_precios_insumos_departamento ORDER BY 1, 2, 3, 4, 5""",
    "aptitud_suelo": """
        SELECT codigo_divipola AS "Código", nombre_cultivo AS "Cultivo", alcance AS "Alcance",
               CASE clase_aptitud WHEN 'alta' THEN 'Alta' WHEN 'moderada' THEN 'Media' WHEN 'marginal' THEN 'Baja'
                                  ELSE 'No apta' END AS "Clase que predomina", pct_alta AS "Aptitud alta", pct_media AS "Aptitud media",
               pct_baja AS "Aptitud baja", pct_no_apta AS "No apta", pct_exclusion_legal AS "Exclusión legal"
        FROM v_aptitud_suelo ORDER BY 2, 1""",
    "censo": """
        SELECT c.codigo_divipola AS "Código", u.uso AS "Uso del suelo", u.orden AS "Orden", u.ha AS "Hectáreas"
        FROM v_censo_agropecuario c
        CROSS JOIN LATERAL (VALUES
            (1, 'Cultivos', c.area_cultivos_ha),
            (2, 'Descanso y barbecho', c.area_descanso_ha + c.area_barbecho_ha),
            (3, 'Pastos', c.area_pastos_ha),
            (4, 'Rastrojo', c.area_rastrojo_ha),
            (5, 'Bosques', c.area_bosques_ha),
            (6, 'Otros usos', c.area_infraestructura_ha + c.area_no_agropecuaria_ha + c.area_otros_usos_ha)
        ) AS u(orden, uso, ha) ORDER BY 3, 1""",
    "fuente": """
        SELECT nombre AS "Fuente", entidad AS "Entidad", periodo AS "Periodo", unidad AS "Unidad",
               CASE WHEN licencia LIKE 'Creative Commons Attribution | Share Alike 4.0%' THEN 'CC BY-SA 4.0' ELSE licencia END AS "Licencia", referencia AS "Enlace", fecha_version AS "Fecha de la versión",
               fecha_descarga AS "Fecha de consulta", filas_origen AS "Filas de origen"
        FROM fuente_dato WHERE NOT es_sintetico ORDER BY 1""",
}


def titulo(s: str) -> str:
    """«SAN JOSÉ DE CÚCUTA» → «San José de Cúcuta». La misma regla de web/lib/modelo.js."""
    partes = re.split(r"(\s+|-)", s.strip().lower())
    s = "".join(p if i and p in MINUSCULAS else p[:1].upper() + p[1:] for i, p in enumerate(partes))
    return s.replace("D.c.", "D.C.")


def nombre_insumo(clave: str) -> str:
    if clave in INSUMOS:
        return INSUMOS[clave]
    if re.fullmatch(r"_\d+(_\d+)+", clave):
        return "Fertilizante " + clave[1:].replace("_", "-")
    if "_" in clave:
        raise SystemExit(f"Falta el nombre legible del insumo {clave} en INSUMOS")
    return clave.capitalize()


def calendario(anio_ini: int, anio_fin: int) -> pd.DataFrame:
    f = pd.date_range(f"{anio_ini}-01-01", f"{anio_fin}-12-31", freq="D")
    return pd.DataFrame({
        "Fecha": f.date, "Año": f.year.astype("int64"), "Número de mes": f.month.astype("int64"),
        "Mes": [MESES[m - 1] for m in f.month], "Inicio de mes": f.to_period("M").start_time.date,
        "Mes y año": [f"{MESES[m - 1]} {a}" for m, a in zip(f.month, f.year)],
        "Orden de mes y año": (f.year * 100 + f.month).astype("int64"),
    })


def separar_insumos(t: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(insumos, precios). El mismo insumo se vende en varias presentaciones, con precios que no se pueden promediar: cada una es un insumo."""
    llave = ["Tipo", "Nombre", "Presentación"]
    insumos = t[llave].drop_duplicates().reset_index(drop=True)
    insumos["Clave"] = insumos.index + 1
    nombre = insumos["Nombre"].str.strip()
    insumos["Insumo"] = nombre.where(insumos["Presentación"] == "No aplica", nombre + " (" + insumos["Presentación"] + ")")
    # Un producto que el DANE clasifica en dos tipos lleva el tipo en el nombre.
    repetido = insumos["Insumo"].duplicated(keep=False)
    insumos.loc[repetido, "Insumo"] += ", " + insumos.loc[repetido, "Tipo"]
    insumos["Tipo"] = insumos["Tipo"].str.capitalize()
    precios = t.merge(insumos.assign(Tipo=insumos["Tipo"].str.lower())[[*llave, "Clave"]], on=llave, how="left", validate="many_to_one")
    precios["Departamento"] = precios["Departamento"].map(titulo).replace(DEPARTAMENTOS_CORTOS)
    return insumos[["Clave", "Insumo", "Tipo", "Presentación"]], precios[["Clave", "Departamento", "Fecha", "Precio"]]


def exportar(destino: Path) -> dict[str, int]:
    destino.mkdir(parents=True, exist_ok=True)
    with get_engine().connect() as con:
        tablas = {n: pd.read_sql(text(q), con) for n, q in CONSULTAS.items()}
    m = tablas["municipio"]
    m["Municipio"] = m["Municipio"].map(titulo)
    m["Departamento"] = m["Departamento"].map(titulo).replace(DEPARTAMENTOS_CORTOS)
    m["Lugar"] = m["Municipio"].where(m["Municipio"] == m["Departamento"], m["Municipio"] + ", " + m["Departamento"])  # Bogotá no se repite
    if m["Lugar"].duplicated().any():
        raise SystemExit(f"Municipios con el mismo nombre en un departamento: {m.loc[m['Lugar'].duplicated(), 'Lugar'].tolist()}")
    i = tablas["indice_insumos"]
    i["Insumo"], i["Tipo"] = i["Insumo"].map(nombre_insumo), i["Tipo"].map(TIPOS_INSUMO)
    if i["Tipo"].isna().any():
        raise SystemExit("Hay un tipo de insumo sin nombre legible en TIPOS_INSUMO")
    tablas["insumo"], tablas["precio_insumo"] = separar_insumos(tablas["precio_insumo"])
    for n, llave in (("producto", "Producto"), ("mercado", "Mercado"), ("insumo", "Insumo")):
        if tablas[n][llave].duplicated().any():
            raise SystemExit(f"{llave} repetido: {tablas[n].loc[tablas[n][llave].duplicated(), llave].tolist()}")
    anios = pd.concat([pd.to_datetime(t["Fecha"]).dt.year for t in tablas.values() if "Fecha" in t])
    tablas["calendario"] = calendario(int(anios.min()), int(anios.max()))
    tablas["periodo"] = pd.DataFrame({"Periodo": list(PERIODOS), "Días": list(PERIODOS.values())})
    # El informe busca cada columna por su nombre: si falta una, Power BI falla al actualizar.
    for archivo, _, columnas in TABLAS.values():
        faltan = {c for c, *_ in columnas} ^ set(tablas[archivo].columns)
        if faltan:
            raise SystemExit(f"{archivo}: columnas distintas entre la exportación y modelo.py: {sorted(faltan)}")
    for nombre, t in tablas.items():
        pq.write_table(pa.Table.from_pandas(t, preserve_index=False), destino / f"{nombre}.parquet", compression="snappy")
    return {n: len(t) for n, t in tablas.items()}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--destino", type=Path, default=DESTINO)
    a = p.parse_args()
    for nombre, n in exportar(a.destino).items():
        print(f"{nombre:20} {n:>9,} filas  {(a.destino / f'{nombre}.parquet').stat().st_size / 1e6:6.2f} MB")
