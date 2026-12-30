"""Modelo semántico de Alpa en TMDL: tablas, relaciones y medidas."""
import uuid
from pathlib import Path

NS = uuid.UUID("6f1d2c1e-6a0b-4c58-9f3e-a1fa00000000")
SERVIDOR = "https://alpa-colombia.vercel.app"


def guid(s):
    return str(uuid.uuid5(NS, s))


def q(n):
    """Nombre entre comillas simples cuando TMDL lo exige."""
    return n if n.isascii() and n.replace("_", "").isalnum() and not n[0].isdigit() else "'" + n.replace("'", "''") + "'"


T, N, E, F = "string", "double", "int64", "dateTime"
FECHA, MES = "dd/mm/yyyy", "mmm yyyy"

# tabla: (archivo, descripción, [(columna, tipo, opciones)])
TABLAS = {
    "Municipio": ("municipio", "Los 1.122 municipios y áreas no municipalizadas de la DIVIPOLA.", [
        ("Código", T, dict(clave=True, desc="Código DIVIPOLA de cinco dígitos. Es texto: conserva el cero inicial.")),
        ("Municipio", T, {}), ("Departamento", T, dict(cat="StateOrProvince")),
        ("Región", T, dict(desc="Región natural del departamento completo.")),
        ("Lugar", T, dict(desc="Municipio y departamento. Distingue los municipios que se llaman igual.")),
        ("Latitud", N, dict(cat="Latitude", f="0.0000")), ("Longitud", N, dict(cat="Longitude", f="0.0000")),
        ("Altitud", N, dict(f="#,0"))]),
    "Cultivo": ("cultivo", "Cultivos de las Evaluaciones Agropecuarias Municipales.", [
        ("Cultivo", T, dict(clave=True)), ("Grupo", T, {}), ("Ciclo", T, {})]),
    "Calendario": ("calendario", "Una fila por día. Los datos anuales usan el 1 de enero y los mensuales, el día 1.", [
        ("Fecha", F, dict(clave=True, f=FECHA)), ("Año", E, dict(f="0")),
        ("Número de mes", E, dict(f="0", oculta=True)), ("Mes", T, dict(orden="Número de mes")),
        ("Inicio de mes", F, dict(f=MES)), ("Mes y año", T, dict(orden="Orden de mes y año")),
        ("Orden de mes y año", E, dict(f="0", oculta=True))]),
    "Producción": ("produccion", "Área, producción y rendimiento anual por municipio y cultivo (EVA, UPRA).", [
        ("Código", T, dict(oculta=True)), ("Cultivo", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Área sembrada", N, dict(oculta=True, f="#,0")), ("Área cosechada", N, dict(oculta=True, f="#,0")),
        ("Producción", N, dict(oculta=True, f="#,0")), ("Rendimiento reportado", N, dict(oculta=True, f="#,0.00"))]),
    "Pronóstico": ("pronostico", "Rendimiento esperado con su rango, para tres escenarios de clima.", [
        ("Código", T, dict(oculta=True)), ("Cultivo", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Escenario", T, {}), ("Esperado", N, dict(oculta=True, f="#,0.00")), ("Mínimo", N, dict(oculta=True, f="#,0.00")),
        ("Máximo", N, dict(oculta=True, f="#,0.00")), ("Referencia", N, dict(oculta=True, f="#,0.00")),
        ("Año de referencia", E, dict(oculta=True, f="0")), ("Prioridad", T, {})]),
    "Validación": ("validacion", "Pronósticos hechos sin conocer el año, frente a lo que ocurrió.", [
        ("Código", T, dict(oculta=True)), ("Cultivo", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Real", N, dict(oculta=True, f="#,0.00")), ("Pronosticado", N, dict(oculta=True, f="#,0.00")),
        ("Error", N, dict(oculta=True, f="#,0.00")), ("Mínimo", N, dict(oculta=True, f="#,0.00")),
        ("Máximo", N, dict(oculta=True, f="#,0.00"))]),
    "Error del modelo": ("error_modelo", "Error de Alpa y de dos métodos sencillos, medido en los mismos casos.", [
        ("Año evaluado", E, dict(f="0")), ("Años de anticipación", E, dict(f="0")), ("Casos evaluados", T, dict(orden="Orden de casos")),
        ("Orden de casos", E, dict(oculta=True, f="0")), ("Método", T, dict(orden="Orden de método")), ("Orden de método", E, dict(oculta=True, f="0")), ("Casos", E, dict(oculta=True, f="#,0")), ("Error medio", N, dict(oculta=True, f="0.00")),
        ("Error cuadrático", N, dict(oculta=True, f="0.00")), ("R2", N, dict(oculta=True, f="0.000"))]),
    "Cobertura del modelo": ("cobertura_modelo", "Cuántas veces el valor real cayó dentro del rango.", [
        ("Año", E, dict(f="0")), ("Años de anticipación", E, dict(f="0")), ("Casos", E, dict(oculta=True, f="#,0")),
        ("Todas las cifras", N, dict(oculta=True, f="0.0%")), ("Solo las que cambiaron", N, dict(oculta=True, f="0.0%"))]),
    "Clima": ("clima", "Clima mensual estimado en la cabecera de cada municipio (CHIRPS y NASA POWER, ajustados con el IDEAM).", [
        ("Código", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)), ("Lluvia", N, dict(oculta=True, f="#,0.0")),
        ("Lluvia normal", N, dict(oculta=True, f="#,0.0")), ("SPI-3", N, dict(oculta=True, f="0.00")), ("Clase de lluvia", T, {}),
        ("Temperatura media", N, dict(oculta=True, f="0.0")), ("Temperatura máxima", N, dict(oculta=True, f="0.0")),
        ("Temperatura mínima", N, dict(oculta=True, f="0.0")), ("Diferencia de temperatura", N, dict(oculta=True, f="0.0")),
        ("Humedad relativa", N, dict(oculta=True, f="0")), ("Brillo solar", N, dict(oculta=True, f="0.0"))]),
    "Lluvia medida": ("lluvia_estaciones", "Lluvia que registraron las estaciones automáticas del IDEAM.", [
        ("Código", T, dict(oculta=True)), ("Estación", T, {}), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Lluvia medida", N, dict(oculta=True, f="#,0.0"))]),
    "El Niño": ("el_nino", "Índice Oceánico El Niño (ONI) de la NOAA.", [
        ("Fecha", F, dict(oculta=True, f=FECHA)), ("ONI", N, dict(oculta=True, f="+0.00;-0.00;0.00")), ("Fase", T, {}),
        ("Mes del índice", F, dict(oculta=True, f=MES))]),
    "Producto": ("producto", "Productos de los mercados mayoristas y el cultivo al que pertenecen.", [
        ("Producto", T, dict(clave=True)), ("Cultivo", T, dict(oculta=True))]),
    "Mercado": ("mercado", "Centrales de abastos y mercados mayoristas del SIPSA.", [
        ("Mercado", T, dict(clave=True)), ("Código", T, dict(oculta=True))]),
    "Precio mensual": ("precio_mensual", "Precio mayorista mensual (SIPSA, DANE). No es el precio que recibe quien produce.", [
        ("Mercado", T, dict(oculta=True)), ("Producto", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Precio mínimo", N, dict(oculta=True, f="$ #,0")), ("Precio máximo", N, dict(oculta=True, f="$ #,0")),
        ("Precio promedio", N, dict(oculta=True, f="$ #,0"))]),
    "Precio diario": ("precio_diario", "Precio mayorista de cada día en los últimos dos años (SIPSA, DANE).", [
        ("Mercado", T, dict(oculta=True)), ("Producto", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Precio mínimo", N, dict(oculta=True, f="$ #,0")), ("Precio máximo", N, dict(oculta=True, f="$ #,0")),
        ("Precio promedio", N, dict(oculta=True, f="$ #,0"))]),
    "Pronóstico de precio": ("pronostico_precio", "Precio esperado para los próximos diez días hábiles, con su rango.", [
        ("Mercado", T, dict(oculta=True)), ("Producto", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Días hábiles", E, dict(f="0")), ("Esperado", N, dict(oculta=True, f="$ #,0")), ("Mínimo", N, dict(oculta=True, f="$ #,0")),
        ("Máximo", N, dict(oculta=True, f="$ #,0")), ("Método", T, {}), ("Confianza", T, {})]),
    "Error del precio": ("error_precio", "Error del pronóstico de cada producto, medido con precios que el modelo no conocía.", [
        ("Producto", T, dict(oculta=True)), ("Casos", E, dict(oculta=True, f="#,0")), ("Error del modelo", N, dict(oculta=True, f="0.0%")),
        ("Error del último precio", N, dict(oculta=True, f="0.0%")), ("Cobertura del rango", N, dict(oculta=True, f="0.0%"))]),
    "Periodo": ("periodo", "Cuánta historia muestra el gráfico de precios diarios.", [
        ("Periodo", T, dict(orden="Días")), ("Días", E, dict(oculta=True, f="0"))]),
    "Abastecimiento": ("abastecimiento", "Toneladas que entraron a cada mercado (SIPSA, DANE).", [
        ("Mercado", T, dict(oculta=True)), ("Producto", T, dict(oculta=True)), ("Fecha", F, dict(oculta=True, f=FECHA)),
        ("Toneladas", N, dict(oculta=True, f="#,0"))]),
    "Índice de insumos": ("indice_insumos", "Índice de precios de insumos agrícolas (UPRA). Enero de 2021 = 100.", [
        ("Fecha", F, dict(oculta=True, f=FECHA)), ("Tipo", T, {}), ("Insumo", T, {}), ("Índice", N, dict(oculta=True, f="0.0"))]),
    "Insumo": ("insumo", "Insumos y servicios del campo. Cada presentación es un insumo distinto.", [
        ("Clave", E, dict(clave=True, oculta=True, f="0")), ("Insumo", T, {}), ("Tipo", T, {}), ("Presentación", T, {})]),
    "Precio de insumo": ("precio_insumo", "Precio de cada insumo por departamento y mes, en pesos (SIPSA, DANE).", [
        ("Clave", E, dict(oculta=True, f="0")), ("Departamento", T, {}), ("Fecha", F, dict(oculta=True, f=FECHA)), ("Precio", N, dict(oculta=True, f="$ #,0"))]),
    "Aptitud del suelo": ("aptitud_suelo", "Qué parte de cada municipio sirve para un cultivo, según la UPRA.", [
        ("Código", T, dict(oculta=True)), ("Cultivo", T, dict(oculta=True)), ("Alcance", T, dict(desc="Variedad o sistema que evaluó la UPRA.")),
        ("Clase que predomina", T, {}), ("Aptitud alta", N, dict(oculta=True, f="0.0")), ("Aptitud media", N, dict(oculta=True, f="0.0")),
        ("Aptitud baja", N, dict(oculta=True, f="0.0")), ("No apta", N, dict(oculta=True, f="0.0")),
        ("Exclusión legal", N, dict(oculta=True, f="0.0"))]),
    "Censo": ("censo", "Uso del suelo rural en el Censo Nacional Agropecuario de 2014.", [
        ("Código", T, dict(oculta=True)), ("Uso del suelo", T, dict(orden="Orden")), ("Orden", E, dict(oculta=True, f="0")),
        ("Hectáreas", N, dict(oculta=True, f="#,0"))]),
    "Fuente": ("fuente", "De dónde sale cada dato y qué tan reciente es.", [
        ("Fuente", T, {}), ("Entidad", T, {}), ("Periodo", T, {}), ("Unidad", T, {}), ("Licencia", T, {}),
        ("Enlace", T, dict(cat="WebUrl")), ("Fecha de la versión", F, dict(f=FECHA)), ("Fecha de consulta", F, dict(f=FECHA)),
        ("Filas de origen", E, dict(f="#,0"))]),
}

RELACIONES = [
    ("Producción", "Código", "Municipio", "Código"), ("Producción", "Cultivo", "Cultivo", "Cultivo"), ("Producción", "Fecha", "Calendario", "Fecha"),
    ("Pronóstico", "Código", "Municipio", "Código"), ("Pronóstico", "Cultivo", "Cultivo", "Cultivo"), ("Pronóstico", "Fecha", "Calendario", "Fecha"),
    ("Validación", "Código", "Municipio", "Código"), ("Validación", "Cultivo", "Cultivo", "Cultivo"), ("Validación", "Fecha", "Calendario", "Fecha"),
    ("Clima", "Código", "Municipio", "Código"), ("Clima", "Fecha", "Calendario", "Fecha"),
    ("Lluvia medida", "Código", "Municipio", "Código"), ("Lluvia medida", "Fecha", "Calendario", "Fecha"),
    ("El Niño", "Fecha", "Calendario", "Fecha"),
    ("Producto", "Cultivo", "Cultivo", "Cultivo"), ("Mercado", "Código", "Municipio", "Código"),
    ("Precio mensual", "Mercado", "Mercado", "Mercado"), ("Precio mensual", "Producto", "Producto", "Producto"), ("Precio mensual", "Fecha", "Calendario", "Fecha"),
    ("Precio diario", "Mercado", "Mercado", "Mercado"), ("Precio diario", "Producto", "Producto", "Producto"), ("Precio diario", "Fecha", "Calendario", "Fecha"),
    ("Pronóstico de precio", "Mercado", "Mercado", "Mercado"), ("Pronóstico de precio", "Producto", "Producto", "Producto"), ("Pronóstico de precio", "Fecha", "Calendario", "Fecha"),
    ("Error del precio", "Producto", "Producto", "Producto"),
    ("Abastecimiento", "Mercado", "Mercado", "Mercado"), ("Abastecimiento", "Producto", "Producto", "Producto"), ("Abastecimiento", "Fecha", "Calendario", "Fecha"),
    ("Índice de insumos", "Fecha", "Calendario", "Fecha"),
    ("Precio de insumo", "Clave", "Insumo", "Clave"), ("Precio de insumo", "Fecha", "Calendario", "Fecha"),
    ("Aptitud del suelo", "Código", "Municipio", "Código"), ("Aptitud del suelo", "Cultivo", "Cultivo", "Cultivo"),
    ("Censo", "Código", "Municipio", "Código"),
]

UNO = "HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] )"
ESC = "VAR e = SELECTEDVALUE ( 'Pronóstico'[Escenario], \"Neutral\" )"
UN_PRECIO = "HASONEVALUE ( Producto[Producto] ) && HASONEVALUE ( Mercado[Mercado] )"
ULT_PRECIO = "VAR d = [Último día con precio]"


def cambio_desde(fechas):
    """Cambio del último precio frente al más reciente de los días que cumplen la condición."""
    return (f"{ULT_PRECIO}\nVAR antes =\n\tCALCULATE ( MAX ( 'Precio diario'[Fecha] ), REMOVEFILTERS ( Calendario ), FILTER ( ALL ( Calendario[Fecha] ), {fechas} ) )\n"
            "VAR p = CALCULATE ( [Precio diario ($/kg)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = antes )\n"
            "RETURN\n\tIF ( NOT ISBLANK ( antes ), ROUND ( DIVIDE ( [Precio más reciente ($/kg)] - p, p ), 3 ) )")


ULT_CLIMA = "VAR m = MAX ( Clima[Fecha] )"

# nombre: (carpeta, formato, DAX, descripción)
MEDIDAS = {
    # Producción
    "Producción (t)": ("Producción", "#,0", "SUM ( 'Producción'[Producción] )", "Toneladas producidas."),
    "Área sembrada (ha)": ("Producción", "#,0", "SUM ( 'Producción'[Área sembrada] )", ""),
    "Área cosechada (ha)": ("Producción", "#,0", "SUM ( 'Producción'[Área cosechada] )", ""),
    "Rendimiento (t/ha)": ("Producción", "#,0.00",
        "IF (\n\tHASONEVALUE ( Cultivo[Cultivo] ),\n\tDIVIDE ( [Producción (t)], [Área cosechada (ha)] )\n)",
        "Producción total entre área cosechada total. Solo con un cultivo: las toneladas de caña y de café no se comparan."),
    "Municipios con producción": ("Producción", "#,0",
        "CALCULATE ( DISTINCTCOUNT ( 'Producción'[Código] ), 'Producción'[Producción] > 0 ) + 0", ""),
    "Último año con producción": ("Producción", "0", "YEAR ( CALCULATE ( MAX ( 'Producción'[Fecha] ), ALL () ) )", ""),
    "Producción del último año (t)": ("Producción", "#,0",
        "VAR a = [Último año con producción]\nRETURN\n\tCALCULATE ( [Producción (t)], REMOVEFILTERS ( Calendario ), Calendario[Año] = a )", ""),
    "Cambio anual de la producción": ("Producción", "+0.0%;-0.0%;0.0%",
        "VAR a = MAX ( Calendario[Año] )\nVAR previa = CALCULATE ( [Producción (t)], REMOVEFILTERS ( Calendario ), Calendario[Año] = a - 1 )\n"
        "RETURN\n\tIF ( HASONEVALUE ( Calendario[Año] ) && NOT ISBLANK ( [Producción (t)] ), DIVIDE ( [Producción (t)] - previa, previa ) )",
        "Frente al año anterior, en el mismo lugar y cultivo."),
    "Magnitud de la producción": ("Producción", "0.0",
        "VAR p = [Producción (t)]\nRETURN\n\tIF ( p > 0, LOG10 ( p + 1 ) )",
        "Orden de magnitud, para dar color al mapa: 3 son mil toneladas y 6, un millón."),

    # Pronóstico
    "Primer año pronosticado": ("Pronóstico", "0", "YEAR ( CALCULATE ( MIN ( 'Pronóstico'[Fecha] ), ALL () ) )", ""),
    "Rendimiento esperado (t/ha)": ("Pronóstico", "#,0.00",
        f"{ESC}\nRETURN\n\tIF ( {UNO}, CALCULATE ( AVERAGE ( 'Pronóstico'[Esperado] ), 'Pronóstico'[Escenario] = e ) )",
        "Un municipio y un cultivo a la vez. Sin escenario elegido, usa el neutral."),
    "Mínimo esperado (t/ha)": ("Pronóstico", "#,0.00",
        f"{ESC}\nRETURN\n\tIF ( {UNO}, CALCULATE ( AVERAGE ( 'Pronóstico'[Mínimo] ), 'Pronóstico'[Escenario] = e ) )", "Límite inferior del rango del 90 %."),
    "Máximo esperado (t/ha)": ("Pronóstico", "#,0.00",
        f"{ESC}\nRETURN\n\tIF ( {UNO}, CALCULATE ( AVERAGE ( 'Pronóstico'[Máximo] ), 'Pronóstico'[Escenario] = e ) )", "Límite superior del rango del 90 %."),
    "Último rendimiento (t/ha)": ("Pronóstico", "#,0.00",
        f"{ESC}\nRETURN\n\tIF ( {UNO}, CALCULATE ( AVERAGE ( 'Pronóstico'[Referencia] ), 'Pronóstico'[Escenario] = e ) )",
        "La cifra más reciente que reportó la EVA para ese municipio y cultivo."),
    # Para tablas de todo el país ya filtradas por escenario. Las medidas de arriba deciden caso por caso y cruzar así todos los
    # municipios, cultivos y años tarda más de un minuto; estas solo recorren los pronósticos que existen.
    "Último de la fila (t/ha)": ("Pronóstico", "#,0.00", "AVERAGE ( 'Pronóstico'[Referencia] )", "Solo en tablas con un municipio, un cultivo y un año por fila, filtradas por escenario."),
    "Esperado de la fila (t/ha)": ("Pronóstico", "#,0.00", "AVERAGE ( 'Pronóstico'[Esperado] )", "Solo en tablas con un municipio, un cultivo y un año por fila, filtradas por escenario."),
    "Máximo de la fila (t/ha)": ("Pronóstico", "#,0.00", "AVERAGE ( 'Pronóstico'[Máximo] )", "Solo en tablas con un municipio, un cultivo y un año por fila, filtradas por escenario."),
    "Cambio de la fila": ("Pronóstico", "+0.0%;-0.0%;0.0%", "DIVIDE ( [Esperado de la fila (t/ha)] - [Último de la fila (t/ha)], [Último de la fila (t/ha)] )", ""),
    "Año del último rendimiento": ("Pronóstico", "0", f"IF ( {UNO}, MAX ( 'Pronóstico'[Año de referencia] ) )", ""),
    "Cambio frente al último": ("Pronóstico", "+0.0%;-0.0%;0.0%",
        "ROUND ( DIVIDE ( [Rendimiento esperado (t/ha)] - [Último rendimiento (t/ha)], [Último rendimiento (t/ha)] ), 3 )", ""),
    "Esperado en el primer año (t/ha)": ("Pronóstico", "#,0.00",
        "VAR a = [Primer año pronosticado]\nRETURN\n\tCALCULATE ( [Rendimiento esperado (t/ha)], REMOVEFILTERS ( Calendario ), Calendario[Año] = a )", ""),
    "Rango en el primer año": ("Pronóstico", None,
        "VAR a = [Primer año pronosticado]\n"
        "VAR lo = CALCULATE ( [Mínimo esperado (t/ha)], REMOVEFILTERS ( Calendario ), Calendario[Año] = a )\n"
        "VAR hi = CALCULATE ( [Máximo esperado (t/ha)], REMOVEFILTERS ( Calendario ), Calendario[Año] = a )\n"
        "RETURN\n\tIF ( NOT ISBLANK ( lo ), FORMAT ( lo, \"#,0.00\", \"es-CO\" ) & \" a \" & FORMAT ( hi, \"#,0.00\", \"es-CO\" ) )", ""),
    "Cambio en el primer año": ("Pronóstico", "+0.0%;-0.0%;0.0%",
        "VAR a = [Primer año pronosticado]\nRETURN\n\tCALCULATE ( [Cambio frente al último], REMOVEFILTERS ( Calendario ), Calendario[Año] = a )", ""),
    "Qué hacer": ("Pronóstico", None,
        f"{ESC}\n"
        "VAR n = CALCULATE ( COUNTROWS ( 'Pronóstico' ), 'Pronóstico'[Escenario] = e, REMOVEFILTERS ( Calendario ) )\n"
        "VAR r = CALCULATE ( MIN ( 'Pronóstico'[Fecha] ), 'Pronóstico'[Escenario] = e, 'Pronóstico'[Prioridad] = \"Revisar\", REMOVEFILTERS ( Calendario ) )\n"
        f"RETURN\n\tSWITCH (\n\t\tTRUE (),\n\t\tNOT ( {UNO} ), \"Elige uno\",\n\t\tISBLANK ( n ), \"Sin pronóstico\",\n\t\tNOT ISBLANK ( r ), \"Revisar en \" & YEAR ( r ),\n\t\t\"Monitorear\"\n\t)",
        "Revisar: todo el rango esperado queda por debajo del último rendimiento. Mira todos los años pronosticados."),
    "Pronósticos": ("Pronóstico", "#,0", f"{ESC}\nRETURN\n\tCALCULATE ( COUNTROWS ( 'Pronóstico' ), 'Pronóstico'[Escenario] = e ) + 0", "Municipio, cultivo y año."),
    "Casos por revisar": ("Pronóstico", "#,0",
        f"{ESC}\nRETURN\n\tCALCULATE ( COUNTROWS ( 'Pronóstico' ), 'Pronóstico'[Escenario] = e, 'Pronóstico'[Prioridad] = \"Revisar\" ) + 0",
        "Pronósticos cuyo rango completo queda por debajo del último rendimiento."),
    "Casos por revisar con aviso": ("Pronóstico", None, "IF ( ISEMPTY ( 'Pronóstico' ), \"Sin pronóstico\", FORMAT ( [Casos por revisar], \"0\" ) )", ""),
    "Municipios con pronóstico": ("Pronóstico", "#,0", "DISTINCTCOUNT ( 'Pronóstico'[Código] ) + 0", ""),
    "Cultivos con pronóstico": ("Pronóstico", "#,0", "DISTINCTCOUNT ( 'Pronóstico'[Cultivo] ) + 0", ""),
    "Rendimiento observado (t/ha)": ("Pronóstico", "#,0.00",
        f"IF ( {UNO}, DIVIDE ( [Producción (t)], [Área cosechada (ha)] ) )", "Para comparar la historia con el pronóstico."),

    # Clima
    "Último mes con clima": ("Clima", MES, "CALCULATE ( MAX ( Clima[Fecha] ), ALL () )", ""),
    "Mes del clima": ("Clima", MES, "MAX ( Clima[Fecha] )", "Último mes que dejan ver los filtros."),
    "Municipios en sequía": ("Clima", "#,0",
        f"{ULT_CLIMA}\nRETURN\n\tIF ( NOT ISBLANK ( m ), CALCULATE ( DISTINCTCOUNT ( Clima[Código] ), Clima[SPI-3] <= -1, Clima[Fecha] = m ) + 0 )",
        "Con un SPI-3 de −1 o menos en el último mes visible."),
    "Municipios con exceso de lluvia": ("Clima", "#,0",
        f"{ULT_CLIMA}\nRETURN\n\tIF ( NOT ISBLANK ( m ), CALCULATE ( DISTINCTCOUNT ( Clima[Código] ), Clima[SPI-3] >= 1, Clima[Fecha] = m ) + 0 )", "Con un SPI-3 de 1 o más."),
    "Municipios con clima": ("Clima", "#,0", f"{ULT_CLIMA}\nRETURN\n\tCALCULATE ( DISTINCTCOUNT ( Clima[Código] ), Clima[Fecha] = m )", ""),
    "% de municipios en sequía": ("Clima", "0.0%", "DIVIDE ( [Municipios en sequía], [Municipios con clima] )", ""),
    "SPI-3": ("Clima", "0.00", f"{ULT_CLIMA}\nRETURN\n\tIF ( HASONEVALUE ( Municipio[Código] ), CALCULATE ( AVERAGE ( Clima[SPI-3] ), Clima[Fecha] = m ) )",
        "Lluvia de tres meses frente a la de 1991 a 2020. De −1 hacia abajo es sequía; de 1 hacia arriba, exceso."),
    "Clase de lluvia del mes": ("Clima", None,
        f"{ULT_CLIMA}\nRETURN\n\tIF ( HASONEVALUE ( Municipio[Código] ), CALCULATE ( SELECTEDVALUE ( Clima[Clase de lluvia] ), Clima[Fecha] = m ), \"Elige un municipio\" )", ""),
    # Sin año elegido muestran el último con datos: la página no se queda en un año viejo cuando llega el siguiente.
    "Año de la lluvia": ("Clima", "0", "VAR a = YEAR ( CALCULATE ( MAX ( Clima[Fecha] ), REMOVEFILTERS ( Municipio ), REMOVEFILTERS ( Calendario ), VALUES ( Calendario[Año] ) ) )\nRETURN\n\ta", "El año elegido o, si no hay, el último con datos."),
    "Lluvia del año elegido (mm)": ("Clima", "#,0", "VAR a = [Año de la lluvia]\nRETURN\n\tCALCULATE ( [Lluvia (mm)], KEEPFILTERS ( Calendario[Año] = a ) )", ""),
    "Lluvia normal del año elegido (mm)": ("Clima", "#,0", "VAR a = [Año de la lluvia]\nRETURN\n\tCALCULATE ( [Lluvia normal (mm)], KEEPFILTERS ( Calendario[Año] = a ) )", ""),
    "Lluvia medida del año elegido (mm)": ("Clima", "#,0",
        "VAR a = [Año de la lluvia]\nVAR n = CALCULATE ( [Estaciones con dato], KEEPFILTERS ( Calendario[Año] = a ) )\n"
        "RETURN\n\tIF ( n >= 20 || ( n > 0 && ISFILTERED ( Municipio ) ), CALCULATE ( [Lluvia medida en estaciones (mm)], KEEPFILTERS ( Calendario[Año] = a ) ) )",
        "Para todo el país, solo los meses con al menos veinte estaciones: con menos, el promedio no lo representa."),
    "Estaciones del año elegido": ("Clima", "#,0", "VAR a = [Año de la lluvia]\nRETURN\n\tCALCULATE ( [Estaciones con dato], KEEPFILTERS ( Calendario[Año] = a ) )", ""),
    "Meses desde el último clima": ("Clima", "0", "DATEDIFF ( MAX ( Clima[Fecha] ), [Último mes con clima], MONTH )", ""),
    "Lluvia (mm)": ("Clima", "#,0", "DIVIDE ( SUM ( Clima[Lluvia] ), DISTINCTCOUNT ( Clima[Código] ) )", "Promedio por municipio."),
    "Lluvia normal (mm)": ("Clima", "#,0", "DIVIDE ( SUM ( Clima[Lluvia normal] ), DISTINCTCOUNT ( Clima[Código] ) )", "Promedio de 1991 a 2020."),
    "Lluvia frente a lo normal": ("Clima", "+0%;-0%;0%", "DIVIDE ( SUM ( Clima[Lluvia] ) - SUM ( Clima[Lluvia normal] ), SUM ( Clima[Lluvia normal] ) )", ""),
    "Lluvia de 3 meses frente a lo normal": ("Clima", "+0%;-0%;0%",
        # El último mes es el mismo en todo el país: buscarlo una sola vez, y no por municipio, baja el mapa de 5 s a 0,03 s.
        "VAR m = CALCULATE ( MAX ( Clima[Fecha] ), REMOVEFILTERS ( Municipio ) )\nVAR desde = EDATE ( m, -3 )\nVAR primero = CALCULATE ( MIN ( Clima[Fecha] ), ALL () )\nRETURN\n\tIF (\n\t\tdesde >= EDATE ( primero, -1 ),\n\t\tCALCULATE (\n\t\t\tDIVIDE ( SUM ( Clima[Lluvia] ) - SUM ( Clima[Lluvia normal] ), SUM ( Clima[Lluvia normal] ) ),\n\t\t\tREMOVEFILTERS ( Calendario ),\n\t\t\tClima[Fecha] > desde,\n\t\t\tClima[Fecha] <= m\n\t\t)\n\t)",
        "Los tres meses que terminan en el último mes visible."),
    "Temperatura media (°C)": ("Clima", "0.0", "AVERAGE ( Clima[Temperatura media] )", ""),
    "Diferencia de temperatura (°C)": ("Clima", "+0.0;-0.0;0.0", "AVERAGE ( Clima[Diferencia de temperatura] )", "Frente a 1991-2020."),
    "Diferencia de temperatura del mes (°C)": ("Clima", "+0.0;-0.0;0.0",
        f"{ULT_CLIMA}\nRETURN\n\tCALCULATE ( [Diferencia de temperatura (°C)], Clima[Fecha] = m )", "En el último mes visible, frente a 1991-2020."),
    "Lluvia medida en estaciones (mm)": ("Clima", "#,0", "AVERAGE ( 'Lluvia medida'[Lluvia medida] )", "Promedio mensual de las estaciones con dato."),
    "Estaciones con dato": ("Clima", "#,0", "DISTINCTCOUNT ( 'Lluvia medida'[Estación] ) + 0", ""),
    "ONI": ("Clima", "+0.00;-0.00;0.00", "AVERAGE ( 'El Niño'[ONI] )", "Temperatura del Pacífico frente a lo normal. Desde +0,5 es El Niño y desde −0,5, La Niña."),
    "ONI más reciente": ("Clima", "+0.0;-0.0;0.0", "VAR m = CALCULATE ( MAX ( 'El Niño'[Fecha] ), ALL () )\nRETURN\n\tCALCULATE ( [ONI], ALL (), 'El Niño'[Fecha] = m )", ""),
    "Fase más reciente": ("Clima", None, "VAR m = CALCULATE ( MAX ( 'El Niño'[Fecha] ), ALL () )\nRETURN\n\tCALCULATE ( SELECTEDVALUE ( 'El Niño'[Fase] ), ALL (), 'El Niño'[Fecha] = m )", ""),

    # Mercado
    "Precio mayorista ($/kg)": ("Mercado", "$ #,0", "IF ( HASONEVALUE ( Producto[Producto] ), AVERAGE ( 'Precio mensual'[Precio promedio] ) )",
        "Promedio de los mercados. Solo con un producto: mezclar productos cambia la cifra sin que cambien los precios."),
    "Último mes con precio": ("Mercado", MES, "MAX ( 'Precio mensual'[Fecha] )", ""),
    "Precio del último mes ($/kg)": ("Mercado", "$ #,0", "VAR m = MAX ( 'Precio mensual'[Fecha] )\nRETURN\n\tCALCULATE ( [Precio mayorista ($/kg)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m )", ""),
    "Precio frente a hace un año": ("Mercado", "+0.0%;-0.0%;0.0%",
        "VAR m = MAX ( 'Precio mensual'[Fecha] )\n"
        "VAR ahora = CALCULATETABLE ( VALUES ( 'Precio mensual'[Mercado] ), REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m )\n"
        "VAR antes = CALCULATETABLE ( VALUES ( 'Precio mensual'[Mercado] ), REMOVEFILTERS ( Calendario ), Calendario[Fecha] = EDATE ( m, -12 ) )\n"
        "VAR iguales = INTERSECT ( ahora, antes )\n"
        "VAR a = CALCULATE ( [Precio mayorista ($/kg)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m, iguales )\n"
        "VAR b = CALCULATE ( [Precio mayorista ($/kg)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = EDATE ( m, -12 ), iguales )\n"
        "RETURN\n\tIF ( NOT ISEMPTY ( iguales ), ROUND ( DIVIDE ( a - b, b ), 3 ) )",
        "Compara solo los mercados con precio en los dos meses: así no cambia porque entró o salió uno más caro."),
    "Precio frente a hace un año con aviso": ("Mercado", None,
        "VAR c = [Precio frente a hace un año]\nRETURN\n\tIF ( ISBLANK ( c ), IF ( [Mercados con precio] = 0, \"Sin dato\", \"Sin dato previo\" ), FORMAT ( c, \"+0.0%;-0.0%;0.0%\", \"es-CO\" ) )", ""),
    "Mercados en el último mes": ("Mercado", "#,0",
        "VAR m = MAX ( 'Precio mensual'[Fecha] )\nRETURN\n\tCALCULATE ( DISTINCTCOUNT ( 'Precio mensual'[Mercado] ), REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m )", "Mercados con precio en el último mes con dato."),
    "Precio mínimo ($/kg)": ("Mercado", "$ #,0", "IF ( HASONEVALUE ( Producto[Producto] ), AVERAGE ( 'Precio mensual'[Precio mínimo] ) )", "Promedio de los mínimos de cada mercado."),
    "Precio máximo ($/kg)": ("Mercado", "$ #,0", "IF ( HASONEVALUE ( Producto[Producto] ), AVERAGE ( 'Precio mensual'[Precio máximo] ) )", "Promedio de los máximos de cada mercado."),
    "Meses sin precio": ("Mercado", "0", "DATEDIFF ( [Último mes con precio], CALCULATE ( MAX ( 'Precio mensual'[Fecha] ), REMOVEFILTERS ( Producto ), REMOVEFILTERS ( Mercado ) ), MONTH )",
        "Meses entre el último precio y el más reciente de todos los productos, dentro del año elegido."),
    "Mercados con precio": ("Mercado", "#,0", "DISTINCTCOUNT ( 'Precio mensual'[Mercado] ) + 0", ""),
    "Abastecimiento (t)": ("Mercado", "#,0", "SUM ( Abastecimiento[Toneladas] )", ""),
    "Índice del insumo": ("Insumos", "0.0", "IF ( HASONEVALUE ( 'Índice de insumos'[Insumo] ), AVERAGE ( 'Índice de insumos'[Índice] ) )", "Enero de 2021 = 100."),
    "Abastecimiento del cultivo (t)": ("Mercado", "#,0",
        "IF (\n\tISFILTERED ( Producto[Producto] ),\n\tCALCULATE ( [Abastecimiento (t)], REMOVEFILTERS ( Producto ), VALUES ( Producto[Cultivo] ) ),\n\t[Abastecimiento (t)]\n)",
        "Suma todas las variedades del cultivo al que pertenece el producto: el DANE usa otros nombres en abastecimiento que en precios."),
    "Toneladas del último mes": ("Mercado", "#,0",
        "VAR m = CALCULATE ( MAX ( Abastecimiento[Fecha] ), REMOVEFILTERS ( Producto ) )\nRETURN\n\tCALCULATE ( [Abastecimiento del cultivo (t)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m )",
        "Del último mes con datos de abastecimiento, dentro del año elegido."),
    "Toneladas con su mes": ("Mercado", None,
        "VAR t = [Toneladas del último mes]\nVAR m = CALCULATE ( MAX ( Abastecimiento[Fecha] ), REMOVEFILTERS ( Producto ) )\n"
        "RETURN\n\tIF ( ISBLANK ( t ), \"Sin dato\", FORMAT ( t, \"#,0\", \"es-CO\" ) & \" (\" & FORMAT ( m, \"mmm yyyy\", \"es-CO\" ) & \")\" )", "El abastecimiento se publica con más atraso que los precios: el mes puede ser otro."),

    # Insumos
    "Último mes del insumo": ("Insumos", MES, "CALCULATE ( MAX ( 'Precio de insumo'[Fecha] ), REMOVEFILTERS ( Calendario ) )", ""),
    "Precio del insumo ($)": ("Insumos", "$ #,0", "IF ( HASONEVALUE ( Insumo[Insumo] ), AVERAGE ( 'Precio de insumo'[Precio] ) )",
        "Promedio de los departamentos, por la presentación completa. Solo con un insumo."),
    "Precio mínimo del insumo ($)": ("Insumos", "$ #,0", "IF ( HASONEVALUE ( Insumo[Insumo] ), MIN ( 'Precio de insumo'[Precio] ) )", "El departamento más barato."),
    "Precio máximo del insumo ($)": ("Insumos", "$ #,0", "IF ( HASONEVALUE ( Insumo[Insumo] ), MAX ( 'Precio de insumo'[Precio] ) )", "El departamento más caro."),
    "Precio más reciente del insumo ($)": ("Insumos", "$ #,0",
        "VAR m = [Último mes del insumo]\nRETURN\n\tCALCULATE ( [Precio del insumo ($)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m )", ""),
    "Insumo frente a hace un año": ("Insumos", "+0.0%;-0.0%;0.0%",
        "VAR m = [Último mes del insumo]\n"
        "VAR ahora = CALCULATETABLE ( VALUES ( 'Precio de insumo'[Departamento] ), REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m )\n"
        "VAR antes = CALCULATETABLE ( VALUES ( 'Precio de insumo'[Departamento] ), REMOVEFILTERS ( Calendario ), Calendario[Fecha] = EDATE ( m, -12 ) )\n"
        "VAR iguales = INTERSECT ( ahora, antes )\n"
        "VAR a = CALCULATE ( [Precio del insumo ($)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m, iguales )\n"
        "VAR b = CALCULATE ( [Precio del insumo ($)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = EDATE ( m, -12 ), iguales )\n"
        "RETURN\n\tIF ( NOT ISEMPTY ( iguales ), ROUND ( DIVIDE ( a - b, b ), 3 ) )",
        "Compara solo los departamentos con precio en los dos meses: así no cambia porque entró o salió uno más caro."),
    "Departamentos con precio reciente": ("Insumos", "#,0",
        "VAR m = [Último mes del insumo]\nRETURN\n\tCALCULATE ( DISTINCTCOUNT ( 'Precio de insumo'[Departamento] ), REMOVEFILTERS ( Calendario ), Calendario[Fecha] = m ) + 0", "En el último mes con dato."),
    "Departamentos que lo publican": ("Insumos", "#,0", "CALCULATE ( [Departamentos con precio reciente], REMOVEFILTERS ( 'Precio de insumo'[Departamento] ) )",
        "Cuenta en todo el país, aunque haya un departamento elegido."),
    "Precios de insumos": ("Insumos", "#,0", "COUNTROWS ( 'Precio de insumo' ) + 0", ""),
    "Meses sin precio del insumo": ("Insumos", "0", "DATEDIFF ( [Último mes del insumo], CALCULATE ( MAX ( 'Precio de insumo'[Fecha] ), ALL () ), MONTH )",
        "Meses entre el último precio del insumo y el más reciente de todos."),
    "Todos los insumos en un año": ("Insumos", "+0.0%;-0.0%;0.0%",
        "VAR m = CALCULATE ( MAX ( 'Índice de insumos'[Fecha] ), ALL () )\n"
        "VAR a = CALCULATE ( AVERAGE ( 'Índice de insumos'[Índice] ), ALL (), 'Índice de insumos'[Insumo] = \"Todos los insumos\", 'Índice de insumos'[Fecha] = m )\n"
        "VAR b = CALCULATE ( AVERAGE ( 'Índice de insumos'[Índice] ), ALL (), 'Índice de insumos'[Insumo] = \"Todos los insumos\", 'Índice de insumos'[Fecha] = EDATE ( m, -12 ) )\n"
        "RETURN\n\tDIVIDE ( a - b, b )", "Índice general de la UPRA, último mes frente al mismo mes del año anterior."),

    # Precios de cada día
    "Precio diario ($/kg)": ("Precios diarios", "$ #,0", f"IF ( {UN_PRECIO}, AVERAGE ( 'Precio diario'[Precio promedio] ) )",
        "Un producto y un mercado a la vez."),
    "Último día con precio": ("Precios diarios", FECHA, "CALCULATE ( MAX ( 'Precio diario'[Fecha] ), REMOVEFILTERS ( Calendario ) )", ""),
    "Precio más reciente ($/kg)": ("Precios diarios", "$ #,0", f"{ULT_PRECIO}\nRETURN\n\tCALCULATE ( [Precio diario ($/kg)], REMOVEFILTERS ( Calendario ), Calendario[Fecha] = d )", ""),
    "Cambio desde el precio anterior": ("Precios diarios", "+0.0%;-0.0%;0.0%", cambio_desde("Calendario[Fecha] < d"),
        "Frente al día anterior con precio en ese mercado."),
    "Cambio en 7 días": ("Precios diarios", "+0.0%;-0.0%;0.0%", cambio_desde("Calendario[Fecha] <= d - 7 && Calendario[Fecha] > d - 21"),
        "Frente al precio de hace siete días o al más cercano antes de esa fecha."),
    "Cambio en 30 días": ("Precios diarios", "+0.0%;-0.0%;0.0%", cambio_desde("Calendario[Fecha] <= d - 30 && Calendario[Fecha] > d - 60"), ""),
    "Precio en el periodo ($/kg)": ("Precios diarios", "$ #,0",
        "VAR n = SELECTEDVALUE ( Periodo[Días], 91 )\nVAR d = CALCULATE ( MAX ( 'Precio diario'[Fecha] ), ALL ( Calendario ) )\n"
        "RETURN\n\tIF ( MAX ( Calendario[Fecha] ) > d - n, [Precio diario ($/kg)] )", "Los últimos días que se eligen en el filtro de periodo."),
    "Precio esperado ($/kg)": ("Precios diarios", "$ #,0", f"IF ( {UN_PRECIO}, AVERAGE ( 'Pronóstico de precio'[Esperado] ) )", "Próximos diez días hábiles."),
    "Precio esperado, mínimo ($/kg)": ("Precios diarios", "$ #,0", f"IF ( {UN_PRECIO}, AVERAGE ( 'Pronóstico de precio'[Mínimo] ) )", "El rango busca contener el precio 8 de cada 10 veces. Lo que logró está en «Cobertura del rango de precios»."),
    "Precio esperado, máximo ($/kg)": ("Precios diarios", "$ #,0", f"IF ( {UN_PRECIO}, AVERAGE ( 'Pronóstico de precio'[Máximo] ) )", ""),
    "Precio esperado en diez días ($/kg)": ("Precios diarios", "$ #,0", "CALCULATE ( [Precio esperado ($/kg)], 'Pronóstico de precio'[Días hábiles] = 10 )", "Diez días hábiles después del último precio."),
    "Método del pronóstico": ("Precios diarios", None,
        f"VAR m = SELECTEDVALUE ( 'Pronóstico de precio'[Método] )\nRETURN\n\tIF ( {UN_PRECIO}, SWITCH ( m, \"Modelo Alpa\", \"Modelo Alpa\", \"Repetir el último precio\", \"Último precio\" ) )",
        "Donde el modelo no supera a repetir el último precio, se publica ese precio."),
    "Método a diez días": ("Precios diarios", None, "COALESCE ( CALCULATE ( [Método del pronóstico], 'Pronóstico de precio'[Días hábiles] = 10 ), \"Sin pronóstico\" )", ""),
    "Rango esperado del precio": ("Precios diarios", None,
        "VAR a = [Precio esperado, mínimo ($/kg)]\nRETURN\n\tIF ( NOT ISBLANK ( a ), FORMAT ( a, \"$ #,0\", \"es-CO\" ) & \" a \" & FORMAT ( [Precio esperado, máximo ($/kg)], \"#,0\", \"es-CO\" ) )",
        "El rango busca contener el precio 8 de cada 10 veces. Lo que logró está en «Cobertura del rango de precios»."),
    "Cobertura del rango de precios": ("Precios diarios", "0.0%", "CALCULATE ( MAX ( 'Error del precio'[Cobertura del rango] ), ALL () )", "Parte de los precios de la prueba que cayó dentro del rango."),
    "Días con modelo": ("Precios diarios", "0", "CALCULATE ( COUNTROWS ( 'Pronóstico de precio' ), 'Pronóstico de precio'[Método] = \"Modelo Alpa\" ) + 0", "Días del pronóstico que se calcularon con el modelo."),
    "Error del modelo de precios": ("Precios diarios", "0.0%", "IF ( HASONEVALUE ( Producto[Producto] ), AVERAGE ( 'Error del precio'[Error del modelo] ) )", "Error medio en la validación."),
    "Error de repetir el último precio": ("Precios diarios", "0.0%", "IF ( HASONEVALUE ( Producto[Producto] ), AVERAGE ( 'Error del precio'[Error del último precio] ) )", ""),
    "Mercados con precio diario": ("Precios diarios", "#,0", "DISTINCTCOUNT ( 'Precio diario'[Mercado] ) + 0", ""),
    "Productos con precio diario": ("Precios diarios", "#,0", "DISTINCTCOUNT ( 'Precio diario'[Producto] ) + 0", ""),
    "Días sin precio": ("Precios diarios", "0", "VAR d = CALCULATE ( MAX ( 'Precio diario'[Fecha] ), ALL () )\nRETURN\n\tIF ( NOT ISBLANK ( [Último día con precio] ), INT ( d - [Último día con precio] ) )",
        "Días entre el último precio de ese mercado y el más reciente de todos."),

    # Suelo
    "Suelo apto (%)": ("Suelo", "0.0", "IF ( HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] ), SUM ( 'Aptitud del suelo'[Aptitud alta] ) + SUM ( 'Aptitud del suelo'[Aptitud media] ) )",
        "Parte del municipio con aptitud alta o media."),
    "Aptitud alta (%)": ("Suelo", "0.0", "IF ( HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] ), SUM ( 'Aptitud del suelo'[Aptitud alta] ) )", ""),
    "Aptitud media (%)": ("Suelo", "0.0", "IF ( HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] ), SUM ( 'Aptitud del suelo'[Aptitud media] ) )", ""),
    "Aptitud baja (%)": ("Suelo", "0.0", "IF ( HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] ), SUM ( 'Aptitud del suelo'[Aptitud baja] ) )", ""),
    "No apta (%)": ("Suelo", "0.0", "IF ( HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] ), SUM ( 'Aptitud del suelo'[No apta] ) )", ""),
    "Exclusión legal (%)": ("Suelo", "0.0", "IF ( HASONEVALUE ( Municipio[Código] ) && HASONEVALUE ( Cultivo[Cultivo] ), SUM ( 'Aptitud del suelo'[Exclusión legal] ) )", "Parques, resguardos y otras zonas donde no se puede sembrar."),
    "Municipios con más de la mitad apta": ("Suelo", "#,0",
        "COUNTROWS ( FILTER ( 'Aptitud del suelo', 'Aptitud del suelo'[Aptitud alta] + 'Aptitud del suelo'[Aptitud media] > 50 ) ) + 0", "Con aptitud alta o media en más de la mitad de su área."),
    "Municipios evaluados": ("Suelo", "#,0", "DISTINCTCOUNT ( 'Aptitud del suelo'[Código] ) + 0", ""),
    "Variedad evaluada": ("Suelo", None,
        "VAR a = IF ( ISEMPTY ( 'Aptitud del suelo' ), \"Sin dato en este lugar\", SELECTEDVALUE ( 'Aptitud del suelo'[Alcance], \"Elige un cultivo\" ) )\nVAR p = SEARCH ( \" (\", a, 1, 0 )\nRETURN\n\tIF ( p > 0, LEFT ( a, p - 1 ), a )", "Sin la aclaración entre paréntesis, que va en el pie de la página."),
    "Uso del suelo (ha)": ("Suelo", "#,0", "SUM ( Censo[Hectáreas] )", "Censo Nacional Agropecuario de 2014."),

    "Área de cultivos en el censo (ha)": ("Suelo", "#,0", "CALCULATE ( [Uso del suelo (ha)], Censo[Uso del suelo] = \"Cultivos\" )", ""),
    "Área rural censada (ha)": ("Suelo", "#,0", "[Uso del suelo (ha)]", ""),

    # Modelo
    "Error medio (t/ha)": ("Modelo", "0.00", "AVERAGE ( 'Validación'[Error] )", "Diferencia promedio entre lo pronosticado y lo que ocurrió."),
    "Dentro del rango": ("Modelo", "0.0%",
        "DIVIDE (\n\tCALCULATE ( COUNTROWS ( 'Validación' ), FILTER ( 'Validación', 'Validación'[Real] >= 'Validación'[Mínimo] && 'Validación'[Real] <= 'Validación'[Máximo] ) ),\n\tCOUNTROWS ( 'Validación' )\n)",
        "Cuántas veces el valor real cayó dentro del rango anunciado."),
    "Casos evaluados": ("Modelo", "#,0", "COUNTROWS ( 'Validación' ) + 0", ""),
    "Valor real (t/ha)": ("Modelo", "#,0.00", "AVERAGE ( 'Validación'[Real] )", ""),
    "Valor pronosticado (t/ha)": ("Modelo", "#,0.00", "AVERAGE ( 'Validación'[Pronosticado] )", ""),
    "Real de un cultivo (t/ha)": ("Modelo", "#,0.00", "VAR c = [Cultivo de los puntos]\nRETURN\n\tCALCULATE ( [Valor real (t/ha)], Cultivo[Cultivo] = c )", ""),
    "Pronosticado de un cultivo (t/ha)": ("Modelo", "#,0.00", "VAR c = [Cultivo de los puntos]\nRETURN\n\tCALCULATE ( [Valor pronosticado (t/ha)], Cultivo[Cultivo] = c )", ""),
    "MAE (t/ha)": ("Modelo", "0.00", "AVERAGE ( 'Error del modelo'[Error medio] )", "Error medio absoluto. Pesa igual todos los errores."),
    "RMSE (t/ha)": ("Modelo", "0.00", "AVERAGE ( 'Error del modelo'[Error cuadrático] )", "Error cuadrático medio. Castiga más los errores grandes."),
    "Cobertura, todas las cifras": ("Modelo", "0.0%", "AVERAGE ( 'Cobertura del modelo'[Todas las cifras] )", ""),
    "Cobertura, solo las que cambiaron": ("Modelo", "0.0%", "AVERAGE ( 'Cobertura del modelo'[Solo las que cambiaron] )", ""),

    # Textos y colores que cambian con los filtros
    "Lugar elegido": ("Textos", None,
        "SWITCH (\n\tTRUE (),\n\tHASONEVALUE ( Municipio[Lugar] ), VALUES ( Municipio[Lugar] ),\n\tISFILTERED ( Municipio[Departamento] ) && HASONEVALUE ( Municipio[Departamento] ), VALUES ( Municipio[Departamento] ),\n\tISCROSSFILTERED ( Municipio ), \"los municipios elegidos\",\n\t\"Colombia\"\n)", ""),
    "Cultivo elegido": ("Textos", None,
        "SWITCH ( TRUE (), HASONEVALUE ( Cultivo[Cultivo] ), VALUES ( Cultivo[Cultivo] ), ISFILTERED ( Cultivo ), \"los cultivos elegidos\", \"todos los cultivos\" )", ""),
    "Cultivo en minúscula": ("Textos", None, "VAR c = [Cultivo elegido]\nRETURN\n\tLOWER ( LEFT ( c, 1 ) ) & MID ( c, 2, 100 )", ""),
    "Título del abastecimiento": ("Textos", None,
        "VAR c = CALCULATE ( SELECTEDVALUE ( Producto[Cultivo] ) )\nRETURN\n\tIF ( ISBLANK ( c ), \"Toneladas que entran a los mercados\", \"Toneladas de \" & LOWER ( LEFT ( c, 1 ) ) & MID ( c, 2, 100 ) & \" que entran a los mercados\" )", ""),
    "Título del mapa de lluvia": ("Textos", None,
        "IF ( ISBLANK ( [Mes del clima] ), \"Sin datos de clima para ese mes\", \"Sequía y exceso de lluvia en \" & FORMAT ( [Mes del clima], \"mmmm \\d\\e yyyy\", \"es-CO\" ) )", ""),
    "Título de la lluvia": ("Textos", None, "\"Lluvia de cada mes de \" & [Año de la lluvia]", ""),
    "Detalle de los casos por revisar": ("Textos", None,
        "IF ( [Casos por revisar] = 0, \"Ningún pronóstico cumple la regla con este lugar y cultivo.\", \"Todo el rango esperado queda por debajo del último rendimiento. Con clima neutral.\" )", ""),
    "Detalle del rendimiento": ("Textos", None,
        "SWITCH ( TRUE (), CALCULATE ( [Pronósticos], REMOVEFILTERS ( Cultivo ) ) = 0, \"Este municipio no tiene pronósticos. Elige otro municipio.\",\n"
        "\tISBLANK ( [Esperado en el primer año (t/ha)] ), \"Este municipio no tiene pronóstico de ese cultivo. Elige otro: la lista solo trae los que sí.\", \"Toneladas por hectárea.\" )", ""),
    "Cultivo de los puntos": ("Textos", None, "SELECTEDVALUE ( Cultivo[Cultivo], \"Maíz\" )", "Mezclar cultivos en una misma nube de puntos no es comparable: sin elección, muestra maíz."),
    "Título de los puntos": ("Textos", None, "[Cultivo de los puntos] & \": real y pronosticado en cada municipio\"", ""),
    "Título del mapa de producción": ("Textos", None,
        "\"Producción de \" & [Cultivo en minúscula] & IF ( HASONEVALUE ( Calendario[Año] ), \" en \" & VALUES ( Calendario[Año] ) )", ""),
    "Título del mapa de suelo": ("Textos", None, "\"Suelo apto para \" & [Cultivo en minúscula]", ""),
    "Título del rendimiento": ("Textos", None, "\"Rendimiento de \" & [Cultivo en minúscula] & \" en \" & [Lugar elegido]", ""),
    "Título del precio": ("Textos", None, "VAR p = SELECTEDVALUE ( Producto[Producto], \"un producto a la vez\" )\nRETURN\n\t\"Precio de \" & LOWER ( LEFT ( p, 1 ) ) & MID ( p, 2, 100 )", ""),
    # Sin filas, Power BI calcula el subtítulo sin ningún mes: para contar los otros mercados hay que quitar ese filtro.
    "Mercados en las barras": ("Mercado", "#,0",
        "VAR m = CALCULATE ( MAX ( 'Precio mensual'[Fecha] ), REMOVEFILTERS ( Producto ), REMOVEFILTERS ( Mercado ), REMOVEFILTERS ( Calendario[Inicio de mes] ) )\n"
        "RETURN\n\tCALCULATE ( [Mercados con precio], REMOVEFILTERS ( Mercado ), REMOVEFILTERS ( Calendario[Inicio de mes] ), 'Precio mensual'[Fecha] >= EDATE ( m, -3 ) )",
        "Mercados con precio del producto en los últimos tres meses, dentro del año elegido."),
    "Detalle del precio mensual": ("Textos", None,
        "VAR anio = ISFILTERED ( Calendario[Año] )\n"
        "VAR algun_mercado = CALCULATE ( [Mercados con precio], REMOVEFILTERS ( Mercado ), REMOVEFILTERS ( Calendario[Inicio de mes] ) )\n"
        "RETURN\n\tSWITCH ( TRUE (),\n"
        "\t\talgun_mercado = 0, \"Ese producto no tiene precio en el año elegido. Prueba otro año.\",\n"
        "\t\t[Mercados con precio] = 0, IF ( COUNTROWS ( VALUES ( Mercado[Mercado] ) ) = 1, \"Este mercado no publica\", \"Estos mercados no publican\" ) & \" ese producto\" & IF ( anio, \" en el año elegido\" )\n"
        "\t\t\t& IF ( [Mercados en las barras] > 0, \". Las barras muestran cuáles sí.\", \". Quita el mercado para ver el precio en los demás.\" ),\n"
        "\t\tHASONEVALUE ( Mercado[Mercado] ), \"Pesos por kilo.\", \"Pesos por kilo, promedio de los mercados.\" )", ""),
    "Título del precio diario": ("Textos", None,
        "VAR p = SELECTEDVALUE ( Producto[Producto], \"un producto a la vez\" )\nVAR m = SELECTEDVALUE ( Mercado[Mercado] )\n"
        "RETURN\n\t\"Precio de \" & LOWER ( LEFT ( p, 1 ) ) & MID ( p, 2, 100 ) & IF ( NOT ISBLANK ( m ), \" en \" & m )", ""),
    "Detalle del precio diario": ("Textos", None,
        "VAR a = [Error del modelo de precios]\nVAR r = [Error de repetir el último precio]\nVAR u = [Último día con precio]\nVAR d = [Días sin precio]\n"
        "RETURN\n\tIF ( ISBLANK ( u ), \"Este mercado no publica ese producto. Las tablas y las barras muestran cuáles sí.\", \"Pesos por kilo. Último precio: \" & FORMAT ( u, \"d \\d\\e mmmm \\d\\e yyyy\", \"es-CO\" ) & \".\"\n"
        "\t\t& SWITCH ( TRUE (),\n"
        "\t\t\t[Método a diez días] = \"Sin pronóstico\", IF ( d >= 8, \" Van \" & FORMAT ( d, \"#,0\", \"es-CO\" ) & \" días sin precio de este producto en este mercado: por eso no hay pronóstico.\", \" No hay pronóstico de este producto en este mercado.\" ),\n"
        "\t\t\tISBLANK ( a ), \"\",\n"
        "\t\t\t[Días con modelo] = 0, \" Se espera el último precio: el modelo no lo mejoró\" & IF ( a < r, \" lo suficiente\" ) & \" (error de \" & FORMAT ( a, \"0.0%\", \"es-CO\" ) & \" frente a \" & FORMAT ( r, \"0.0%\", \"es-CO\" ) & \").\",\n"
        "\t\t\t\" Error medio en la prueba: \" & FORMAT ( a, \"0.0%\", \"es-CO\" ) & \" con el modelo y \" & FORMAT ( r, \"0.0%\", \"es-CO\" ) & \" repitiendo el último precio.\" ) )", ""),
    "Detalle del rango de precios": ("Textos", None,
        "\"Pesos por kilo. El rango busca contener el precio 8 de cada 10 veces; en la prueba lo logró \" & FORMAT ( [Cobertura del rango de precios] * 10, \"0\" ) & \".\"", ""),
    "Título del insumo": ("Textos", None, "SELECTEDVALUE ( Insumo[Insumo], \"Elige un insumo\" )", ""),
    "Último rendimiento con año": ("Textos", None,
        "IF ( NOT ISBLANK ( [Último rendimiento (t/ha)] ), FORMAT ( [Último rendimiento (t/ha)], \"#,0.00\", \"es-CO\" ) & \" (\" & [Año del último rendimiento] & \")\", \"Sin dato\" )", ""),
    "Rendimiento con aviso": ("Textos", None,
        "SWITCH ( TRUE (), NOT HASONEVALUE ( Cultivo[Cultivo] ), \"Elige un cultivo\", ISEMPTY ( 'Producción' ), \"Sin dato\", ISBLANK ( [Rendimiento (t/ha)] ), \"Sin cosecha\", FORMAT ( [Rendimiento (t/ha)], \"#,0.00\", \"es-CO\" ) )", ""),
    "Color de la lluvia": ("Textos", None,
        "VAR s = [SPI-3]\nRETURN\n\tSWITCH ( TRUE (), ISBLANK ( s ), \"#eceef1\", s <= -2, \"#8c3b0a\", s <= -1, \"#d97706\", s < 1, \"#e3e5e9\", s < 2, \"#7aa9d4\", \"#1d4f8a\" )", ""),
    "Color de la producción": ("Textos", None,
        "VAR p = [Producción (t)]\nRETURN\n\tSWITCH ( TRUE (), p <= 0, \"#eceef1\", p < 1000, \"#a3d4b5\", p < 10000, \"#69b188\", p < 100000, \"#3a8a5d\", p < 1000000, \"#17643b\", \"#08301b\" )", ""),
    "Color del suelo apto": ("Textos", None,
        "VAR a = [Suelo apto (%)]\nRETURN\n\tSWITCH ( TRUE (), ISBLANK ( a ), \"#a9b0bb\", a < 5, \"#e3e5e9\", a < 25, \"#c5e0cf\", a < 50, \"#7db894\", a < 75, \"#3b8f60\", \"#12502f\" )", ""),
}


def _bloque(expr, sangria):
    return "\n".join((sangria + ln) if ln else ln for ln in expr.split("\n"))


def tabla_tmdl(nombre):
    archivo, desc, cols = TABLAS[nombre]
    s = [f"/// {desc}", f"table {q(nombre)}", f"\tlineageTag: {guid(nombre)}"]
    if nombre == "Calendario":
        s.append("\tdataCategory: Time")
    s.append("")
    for c, tipo, o in cols:
        if o.get("desc"):
            s.append(f"\t/// {o['desc']}")
        s.append(f"\tcolumn {q(c)}")
        s.append(f"\t\tdataType: {tipo}")
        if o.get("clave"):
            s.append("\t\tisKey")
        if o.get("oculta"):
            s.append("\t\tisHidden")
        if o.get("f"):
            s.append(f"\t\tformatString: {o['f']}")
        s.append(f"\t\tlineageTag: {guid(nombre + '.' + c)}")
        if o.get("cat"):
            s.append(f"\t\tdataCategory: {o['cat']}")
        s.append("\t\tsummarizeBy: none")
        s.append(f"\t\tsourceColumn: {c}")
        if o.get("orden"):
            s.append(f"\t\tsortByColumn: {q(o['orden'])}")
        s += ["", "\t\tannotation SummarizationSetBy = User", ""]
    s += [f"\tpartition {q(nombre)} = m", "\t\tmode: import", "\t\tsource =", "\t\t\t\tlet",
          f"\t\t\t\t    Origen = Parquet.Document ( Binary.Buffer ( Web.Contents ( Servidor, [RelativePath = \"datos/{archivo}.parquet\"] ) ) )",
          "\t\t\t\tin", "\t\t\t\t    Origen", "", "\tannotation PBI_ResultType = Table", ""]
    return "\n".join(s)


def medidas_tmdl():
    s = ["/// Todas las medidas del informe, por carpetas.", "table Medidas", f"\tlineageTag: {guid('Medidas')}", ""]
    for n, (carpeta, f, dax, desc) in MEDIDAS.items():
        if desc:
            s.append(f"\t/// {desc}")
        s.append(f"\tmeasure {q(n)} =")
        s.append(_bloque(dax, "\t\t\t"))
        if f:
            s.append(f"\t\tformatString: {f}")
        s.append(f"\t\tdisplayFolder: {carpeta}")
        s.append(f"\t\tlineageTag: {guid('m.' + n)}")
        s.append("")
    s += ["\tcolumn Columna", "\t\tdataType: string", "\t\tisHidden", f"\t\tlineageTag: {guid('Medidas.Columna')}", "\t\tsummarizeBy: none",
          "\t\tsourceColumn: Columna", "", "\t\tannotation SummarizationSetBy = Automatic", "",
          "\tpartition Medidas = m", "\t\tmode: import", "\t\tsource =", "\t\t\t\tlet",
          "\t\t\t\t    Origen = #table ( type table [Columna = text], {} )", "\t\t\t\tin", "\t\t\t\t    Origen", "",
          "\tannotation PBI_ResultType = Table", ""]
    return "\n".join(s)


def escribir(raiz: Path, servidor=SERVIDOR):
    d = raiz / "definition"
    (d / "tables").mkdir(parents=True, exist_ok=True)
    for f in (d / "tables").glob("*.tmdl"):
        f.unlink()

    def w(ruta, txt):
        ruta.write_text(txt, encoding="utf-8", newline="\n")

    w(raiz / "definition.pbism", '{\n  "$schema": "https://developer.microsoft.com/json-schemas/fabric/item/semanticModel/definitionProperties/1.0.0/schema.json",\n  "version": "4.2",\n  "settings": {}\n}\n')
    w(d / "database.tmdl", "database\n\tcompatibilityLevel: 1600\n\n")
    nombres = list(TABLAS) + ["Medidas"]
    w(d / "model.tmdl", "model Model\n\tculture: es-CO\n\tdefaultPowerBIDataSourceVersion: powerBI_V3\n\tsourceQueryCulture: es-CO\n"
      "\tdiscourageImplicitMeasures\n\tdataAccessOptions\n\t\tlegacyRedirects\n\t\treturnErrorValuesAsNull\n\n"
      "annotation PBI_QueryOrder = " + __import__("json").dumps(["Servidor"] + nombres, ensure_ascii=False) + "\n\n"
      "annotation __PBI_TimeIntelligenceEnabled = 0\n\nannotation PBI_ProTooling = [\"DevMode\"]\n\n"
      + "".join(f"ref table {q(n)}\n" for n in nombres) + "\nref cultureInfo es-CO\n\n")
    (d / "cultures").mkdir(exist_ok=True)
    w(d / "cultures" / "es-CO.tmdl", "cultureInfo es-CO\n\n")
    w(d / "expressions.tmdl", f"/// Dirección de la página que publica los datos.\nexpression Servidor = \"{servidor}\" meta [IsParameterQuery=true, Type=\"Text\", IsParameterQueryRequired=true]\n"
      f"\tlineageTag: {guid('Servidor')}\n\n\tannotation PBI_ResultType = Text\n\n")
    w(d / "relationships.tmdl", "\n".join(f"relationship {guid('|'.join(r))}\n\tfromColumn: {q(r[0])}.{q(r[1])}\n\ttoColumn: {q(r[2])}.{q(r[3])}\n" for r in RELACIONES))
    for n in TABLAS:
        w(d / "tables" / f"{n}.tmdl", tabla_tmdl(n))
    w(d / "tables" / "Medidas.tmdl", medidas_tmdl())
