"""Escribe el proyecto de Power BI de Alpa: modelo semántico, tema y páginas.

    python -m powerbi.informe                                  # datos de la página publicada
    python -m powerbi.informe --servidor http://localhost:8765 --destino carpeta
"""
import argparse
import shutil
from pathlib import Path

from . import modelo
from .piezas import (AMBAR, AMBAR_TEXTO, ANCHO, ANCHO_VERTICAL, AZUL, BLANCO, BORDE, DER, ESQ, GAP, GRIS, SUAVE, TINTA, VERDE, VIOLETA, X, Pagina, de_medida, escribir_json, f_mayor, f_top,
                     f_valores, lit, props, proy, tema)

AQUI = Path(__file__).parent
MUNI, CULTI = "Espinal, Tolima", "Maíz"
ULTIMO, PRIMERO = 2025, 2026  # último año de la EVA y primero del pronóstico; validar.py avisa si los datos cambian de año
Y_F, Y_K, Y_C, Y_FIN = 60, 126, 210, 690  # filtros, cifras, gráficos y final


def columnas(n, x=X, ancho=ANCHO, gap=GAP):
    w = (ancho - gap * (n - 1)) / n
    return [(round(x + i * (w + gap), 1), round(w, 1)) for i in range(n)]


def cifras(p, *lista, primera=1.0):
    """Fila de tarjetas. `primera` ensancha la primera cuando lleva texto."""
    base = (ANCHO - GAP * (len(lista) - 1)) / (len(lista) - 1 + primera)
    x = X
    for i, (clave, medida, etiqueta, *o) in enumerate(lista):
        w = base * (1 if i else primera)
        p.cifra(clave, medida, round(x, 1), Y_K, round(w, 1), etiqueta, **(o[0] if o else {}))
        x += w + GAP


def mapa(p, clave, x, y, w, h, titulo, color, tips, leyenda, sub, alt):
    pie = 24
    este = p.poner(clave, "shapeMap", x, y, w, h, {"Category": [proy("Municipio[Código]", activo=True)], "Tooltips": [proy(t, n) for t, n in tips]}, {
        "shape": [props(map={"geoJson": {"type": lit("packaged"), "name": lit("municipios_colombia.json"), "content": {"expr": {"ResourcePackageItem": {
            "PackageName": "RegisteredResources", "PackageType": 1, "ItemName": "municipios_colombia.json"}}}}}, projectionEnum="mercator")],
        "dataPoint": [{"properties": {"fill": {"solid": {"color": {"expr": modelo_campo(color)}}}},
                       "selector": {"data": [{"dataViewWildcard": {"matchingOption": 1}}]}}],
        "defaultColors": [props(defaultShow=True, defaultColor=BLANCO, borderColor=BLANCO, borderThickness=0)],
        "zoom": [props(autoZoom=True, selectionZoom=False, manualZoom=True)]},
        {**p._marco(titulo, alt, sub), "padding": [props(top=8, bottom=8 + pie, left=10, right=10)]})
    p.leyendas[este] = p.texto(clave + "_leyenda", x + 12, y + h - pie - 2, w - 24, 20,
                               [[r for c, t in leyenda for r in (("■ ", {"fontSize": "11pt", "color": c}), (t + "    ", {"fontSize": "8pt", "color": GRIS}))]])


def modelo_campo(m):
    return {"Measure": {"Expression": {"SourceRef": {"Entity": "Medidas"}}, "Property": m}}


def series(*pares):
    """Color, grosor y trazo de cada medida de un gráfico de líneas."""
    return {"dataPoint": [props(de_medida(m), fill=c) for m, c, *_ in pares],
            "lineStyles": [props(de_medida(m), strokeWidth=o.get("w", 2), lineStyle=o.get("t", "solid"), showMarker=o.get("p", False)) for m, _, o in pares]}


def tabla(p, clave, x, y, w, h, cols, titulo, alt, filtros=None, orden=None, sub=None, anchos=None, objetos=None, vertical=None):
    """`vertical`: {columna: ancho relativo} de las que lleva en el informe para teléfono."""
    if anchos:  # deja sitio a la barra de desplazamiento: así nunca aparece una horizontal
        libre = w - 44
        anchos = [a * min(1, libre / sum(anchos)) for a in anchos]
    o = {"columnWidth": [props({"metadata": ref_de(c)}, value=float(a)) for (c, _), a in zip(cols, anchos or [])], **(objetos or {})}
    este = p.poner(clave, "tableEx", x, y, w, h, {"Values": [proy(c, n) for c, n in cols]}, o, p._marco(titulo, alt, sub), filtros, orden)
    p.columnas_vertical[este] = vertical
    return este


def ref_de(c):
    from .piezas import ref
    return ref(c)


SPI_LEYENDA = [("#8c3b0a", "Sequía extrema"), ("#d97706", "Sequía"), ("#e3e5e9", "Normal"), ("#7aa9d4", "Exceso"), ("#1d4f8a", "Exceso extremo")]
SPI_TIPS = [("Lugar elegido", "Municipio"), ("SPI-3", "SPI-3"), ("Clase de lluvia del mes", "Lluvia"), ("Mes del clima", "Mes")]


def resumen():
    p = Pagina("Resumen", "Qué está pasando en el campo", "Sequía, pronósticos que conviene revisar y producción de los 1.122 municipios.",
               "EVA (UPRA), CHIRPS, NASA POWER, IDEAM y NOAA. El clima municipal es una estimación en la cabecera.")
    p.base()
    p.filtro("depto", "Municipio[Departamento]", X, Y_F, 250, "Departamento", grupo="Departamento")
    p.filtro("lugar", "Municipio[Lugar]", X + 262, Y_F, 290, "Municipio (escribe para buscar)", grupo="Municipio")
    p.filtro("cultivo", "Cultivo[Cultivo]", X + 564, Y_F, 250, "Cultivo", grupo="Cultivo")
    cifras(p, ("k1", "Municipios en sequía", "Municipios en sequía", dict(tono=AMBAR)),
           ("k2", "ONI más reciente", "Índice de El Niño (desde +0,5)", dict(tono=AMBAR)),
           ("k3", "Casos por revisar", "Pronósticos por revisar"),
           ("k4", "Municipios con pronóstico", "Municipios con pronóstico"),
           ("k5", "Producción del último año (t)", f"Toneladas producidas en {ULTIMO}", dict()))
    mapa(p, "mapa", X, Y_C, 452, Y_FIN - Y_C, "Título del mapa de lluvia", "Color de la lluvia", SPI_TIPS, SPI_LEYENDA,
         "Lluvia de los últimos tres meses frente a la de 1991 a 2020.", "Mapa de municipios según la lluvia de los últimos tres meses")
    x2, w2 = X + 464, DER - X - 464
    tabla(p, "revisar", x2, Y_C, w2, 232,
          [("Municipio[Lugar]", "Municipio"), ("Cultivo[Cultivo]", "Cultivo"), ("Calendario[Año]", "Año"), ("Último de la fila (t/ha)", "Último (t/ha)"),
           ("Esperado de la fila (t/ha)", "Esperado"), ("Máximo de la fila (t/ha)", "Máximo esperado"), ("Cambio de la fila", "Cambio")],
          "Pronósticos por revisar primero", "Tabla de pronósticos cuyo rango completo queda por debajo del último rendimiento",
          [f_valores("Pronóstico[Prioridad]", ["Revisar"]), f_valores("Pronóstico[Escenario]", ["Neutral"])], ("Cambio de la fila", "Ascending"),
          "Detalle de los casos por revisar", [158, 92, 44, 66, 72, 76, 62], vertical={"Municipio": 120, "Cultivo": 84, "Año": 42, "Cambio": 58})
    p.poner("sequia", "areaChart", x2, Y_C + 244, w2, Y_FIN - Y_C - 244,
            {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)], "Y": [proy("% de municipios en sequía")]},
            {"dataPoint": [props(de_medida("% de municipios en sequía"), fill=AMBAR)], "legend": [props(show=False)],
             "valueAxis": [props(start=0.0)]},
            p._marco("Municipios en sequía cada mes", "Porcentaje de municipios en sequía por mes desde 2007", "Porcentaje con un SPI-3 de −1 o menos. Cambia con el departamento; un clic lleva el mapa a ese mes."),
            [f_mayor("Municipios con clima")])
    p.no_filtra("cultivo", "mapa", "sequia", "k1")
    p.no_filtra("lugar", "sequia")
    p.no_filtra("mapa", "sequia")
    p.solo_se_resalta("revisar")
    p.solo_se_resalta("sequia", salvo=("mapa", "k1"))
    return p


def pronostico():
    p = Pagina("Pronóstico", "Qué se espera cosechar", "El rendimiento esperado de un cultivo en un municipio, con su rango.",
               f"EVA (UPRA) hasta {ULTIMO} y modelo de Alpa. El rango busca contener el valor real 9 de cada 10 veces.")
    p.base()
    p.filtro("lugar", "Municipio[Lugar]", X, Y_F, 330, "Municipio (escribe para buscar)", MUNI, True, True, filtros=[f_mayor("Pronósticos")], grupo="Municipio elegido")
    p.filtro("cultivo", "Cultivo[Cultivo]", X + 342, Y_F, 270, "Cultivo de ese municipio", CULTI, True, True, filtros=[f_mayor("Pronósticos")], grupo="Cultivo elegido")
    p.filtro("escenario", "Pronóstico[Escenario]", X + 624, Y_F, 220, "Escenario de clima", "Neutral", True, True, False)
    cifras(p, ("k1", "Qué hacer", "Qué hacer"), ("k2", "Esperado en el primer año (t/ha)", f"Esperado en {PRIMERO} (t/ha)"),
           ("k3", "Rango en el primer año", f"Rango en {PRIMERO} (t/ha)"), ("k4", "Último rendimiento con año", "Último reportado (t/ha)", dict(tono=GRIS)),
           ("k5", "Cambio en el primer año", "Cambio frente al último", dict(tono=GRIS)))
    x2 = X + 656
    p.poner("historia", "lineChart", X, Y_C, 644, Y_FIN - Y_C,
            {"Category": [proy("Calendario[Año]", activo=True)],
             "Y": [proy("Rendimiento observado (t/ha)", "Reportado"), proy("Rendimiento esperado (t/ha)", "Esperado"),
                   proy("Máximo esperado (t/ha)", "Máximo esperado"), proy("Mínimo esperado (t/ha)", "Mínimo esperado")]},
            {**series(("Rendimiento observado (t/ha)", TINTA, dict(w=2, p=True)), ("Rendimiento esperado (t/ha)", VERDE, dict(w=3, p=True)),
                      ("Máximo esperado (t/ha)", "#5b9b77", dict(w=2, t="dashed", p=True)), ("Mínimo esperado (t/ha)", "#5b9b77", dict(w=2, t="dashed", p=True))),
             "valueAxis": [props(start=0.0)], "categoryAxis": [props(axisType="Categorical")]},
            p._marco("Título del rendimiento", "Rendimiento reportado por año y rendimiento esperado con su rango", "Detalle del rendimiento"))
    p.poner("escenarios", "clusteredColumnChart", x2, Y_C, DER - x2, 200,
            {"Category": [proy("Pronóstico[Escenario]", activo=True)], "Y": [proy("Rendimiento esperado (t/ha)", "Esperado")], "Series": [proy("Calendario[Año]")]},
            {"labels": [props(show=True, fontSize=9, labelPrecision=2)], "valueAxis": [props(show=False, start=0.0)]},
            p._marco("Si el clima cambia", "Rendimiento esperado en cada escenario de clima", f"Rendimiento esperado (t/ha). Con {ULTIMO - 2018} años de cosechas, el modelo aún no mide bien este efecto."))
    tabla(p, "otros", x2, Y_C + 212, DER - x2, Y_FIN - Y_C - 212,
          [("Cultivo[Cultivo]", "Cultivo"), ("Último rendimiento (t/ha)", "Último"), ("Esperado en el primer año (t/ha)", str(PRIMERO)), ("Rango en el primer año", "Rango"),
           ("Qué hacer", "Qué hacer")],
          "Cultivos del municipio", "Pronóstico de todos los cultivos del municipio elegido", [f_mayor("Pronósticos")],
          ("Cultivo[Cultivo]", "Ascending"), None, [104, 54, 52, 88, 104],
          vertical={"Cultivo": 98, "Último": 54, str(PRIMERO): 50, "Qué hacer": 98})
    p.no_filtra("escenario", "escenarios")
    p.no_filtra("lugar", "escenario")
    p.no_filtra("cultivo", "otros", "lugar", "escenario")  # la lista de cultivos se ajusta al municipio, y no al revés: así se puede buscar cualquier municipio
    p.no_filtra("otros", "lugar", "cultivo", "escenario", "k1", "k2", "k3", "k4", "k5", "historia", "escenarios")
    p.no_filtra("escenarios", "historia", "k1", "k2", "k3", "k4", "k5", "otros")
    p.no_filtra("historia", "escenarios", "k1", "k2", "k3", "k4", "k5", "otros")
    return p


def produccion():
    p = Pagina("Producción", "Dónde y cuánto se produce", f"Área, producción y rendimiento por municipio y cultivo, de 2019 a {ULTIMO}.",
               "Evaluaciones Agropecuarias Municipales (UPRA). El rendimiento es la producción total entre el área cosechada.")
    p.base()
    p.filtro("anio", "Calendario[Año]", X, Y_F, 130, "Año", ULTIMO, True, True, False, filtros=[f_mayor("Área sembrada (ha)")], descendente=True)
    p.filtro("depto", "Municipio[Departamento]", X + 142, Y_F, 230, "Departamento", grupo="Departamento")
    p.filtro("lugar", "Municipio[Lugar]", X + 384, Y_F, 280, "Municipio (escribe para buscar)", grupo="Municipio")
    p.filtro("grupo", "Cultivo[Grupo]", X + 676, Y_F, 190, "Grupo de cultivo", buscar=False)
    p.filtro("cultivo", "Cultivo[Cultivo]", X + 878, Y_F, 210, "Cultivo", grupo="Cultivo")
    cifras(p, ("k1", "Producción (t)", "Producción (t)"), ("k2", "Cambio anual de la producción", "Frente al año anterior", dict(tono=GRIS)),
           ("k3", "Área cosechada (ha)", "Área cosechada (ha)"), ("k4", "Rendimiento con aviso", "Rendimiento (t/ha)", dict(tamano=15.0)),
           ("k5", "Municipios con producción", "Municipios que producen", dict(tono=GRIS)))
    mapa(p, "mapa", X, Y_C, 420, Y_FIN - Y_C, "Título del mapa de producción", "Color de la producción",
         [("Lugar elegido", "Municipio"), ("Producción (t)", "Producción (t)"), ("Área cosechada (ha)", "Área cosechada (ha)"), ("Rendimiento (t/ha)", "Rendimiento (t/ha)")],
         [("#eceef1", "0 o sin dato"), ("#a3d4b5", "<1 mil"), ("#69b188", "<10 mil"), ("#3a8a5d", "<100 mil"), ("#17643b", "<1 millón"), ("#08301b", "más")],
         "Toneladas del año elegido.", "Mapa de municipios según las toneladas producidas")
    x2, w2 = X + 432, DER - X - 432
    p.poner("historia", "clusteredColumnChart", x2, Y_C, w2, 172, {"Category": [proy("Calendario[Año]", activo=True)], "Y": [proy("Producción (t)")]},
            {"categoryAxis": [props(axisType="Categorical")], "valueAxis": [props(labelDisplayUnits=1.0)], "legend": [props(show=False)]},
            p._marco("Producción por año", "Toneladas producidas por año", "Toneladas. Responde a los filtros de lugar y cultivo."), [f_mayor("Producción (t)")])
    (xa, wa), (xb, wb) = columnas(2, x2, w2)
    for clave, col, titulo, x, w, c in (("cultivos", "Cultivo[Cultivo]", "Cultivos con más producción", xa, wa, VERDE),
                                        ("municipios", "Municipio[Lugar]", "Municipios con más producción", xb, wb, VERDE)):
        p.poner(clave, "clusteredBarChart", x, Y_C + 184, w, Y_FIN - Y_C - 184, {"Category": [proy(col, activo=True)], "Y": [proy("Producción (t)")]},
                {"labels": [props(show=True, fontSize=9, labelDisplayUnits=1.0)], "valueAxis": [props(show=False)], "legend": [props(show=False)],
                 "categoryAxis": [props(maxMarginFactor=48)]},
                p._marco(titulo, titulo, "Los diez primeros, en toneladas."), [f_top(col, "Producción (t)", 10), f_mayor("Producción (t)")], ("Producción (t)", "Descending"))
    p.no_filtra("anio", "historia")
    for origen in ("depto", "lugar", "grupo", "cultivo"):
        p.no_filtra(origen, "anio")  # siempre se puede volver a otro año
    p.solo_se_resalta("historia")
    return p


def clima():
    p = Pagina("Clima y sequía", "Cuánto ha llovido y cómo viene El Niño", "Lluvia mensual de cada municipio frente a la de 1991 a 2020.",
               "CHIRPS y NASA POWER ajustados con normales del IDEAM (estimación en la cabecera), estaciones del IDEAM y NOAA.")
    p.base()
    p.filtro("anio", "Calendario[Año]", X, Y_F, 146, "Año (opcional)", unico=True, buscar=False, filtros=[f_mayor("Municipios con clima")], descendente=True)
    p.filtro("mes", "Calendario[Mes]", X + 158, Y_F, 146, "Mes (opcional)", unico=True, buscar=False, filtros=[f_mayor("Municipios con clima")])
    p.filtro("depto", "Municipio[Departamento]", X + 316, Y_F, 244, "Departamento", grupo="Departamento")
    p.filtro("lugar", "Municipio[Lugar]", X + 572, Y_F, 290, "Municipio (escribe para buscar)", grupo="Municipio")
    cifras(p, ("k1", "Municipios en sequía", "Municipios en sequía", dict(tono=AMBAR)), ("k2", "Municipios con exceso de lluvia", "Con exceso de lluvia", dict(tono=AZUL)),
           ("k3", "Lluvia de 3 meses frente a lo normal", "3 meses frente a lo normal", dict(tono=AZUL)),
           ("k4", "Diferencia de temperatura del mes (°C)", "Temperatura: diferencia (°C)", dict(tono=AMBAR)),
           ("k5", "Mes del clima", "Mes que se muestra", dict(tono=GRIS)))
    mapa(p, "mapa", X, Y_C, 420, Y_FIN - Y_C, "Título del mapa de lluvia", "Color de la lluvia", SPI_TIPS + [("Lluvia de 3 meses frente a lo normal", "Frente a lo normal")],
         SPI_LEYENDA, "Índice SPI-3: lluvia de tres meses frente a la de 1991 a 2020.", "Mapa de municipios según la lluvia de los últimos tres meses")
    x2, w2 = X + 432, DER - X - 432
    p.poner("lluvia", "lineClusteredColumnComboChart", x2, Y_C, w2, 232,
            {"Category": [proy("Calendario[Mes]", activo=True)], "Y": [proy("Lluvia del año elegido (mm)", "Lluvia estimada")],
             "Y2": [proy("Lluvia normal del año elegido (mm)", "Normal 1991 a 2020"), proy("Lluvia medida del año elegido (mm)", "Medida en estaciones")],
             "Tooltips": [proy("Estaciones del año elegido", "Estaciones con dato")]},
            {**series(("Lluvia normal del año elegido (mm)", TINTA, dict(w=2)), ("Lluvia medida del año elegido (mm)", VIOLETA, dict(w=0, p=True))),
             "dataPoint": [props(defaultColor=AZUL), props(de_medida("Lluvia del año elegido (mm)"), fill=AZUL), props(de_medida("Lluvia normal del año elegido (mm)"), fill=TINTA),
                           props(de_medida("Lluvia medida del año elegido (mm)"), fill=VIOLETA)],
             "valueAxis": [props(start=0.0, secShow=False, alignZeros=True)]},
            p._marco("Título de la lluvia", "Lluvia estimada por mes, lluvia normal y lluvia medida en estaciones",
                     "Milímetros, promedio por municipio. Las estaciones no cubren todos los municipios ni todos los meses."),
            orden=("Calendario[Mes]", "Ascending"))
    (xa, wa), (xb, wb) = columnas(2, x2, w2)
    y3, h3 = Y_C + 244, Y_FIN - Y_C - 244
    p.poner("oni", "areaChart", xa, y3, wa, h3, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)], "Y": [proy("ONI")]},
            {"dataPoint": [props(de_medida("ONI"), fill=AMBAR)], "legend": [props(show=False)],
             "y1AxisReferenceLine": [props("1", show=True, value=0.5, lineColor=AMBAR, style="dashed", transparency=0.0, displayName="El Niño", dataLabelShow=True,
                                           dataLabelText="Name", dataLabelColor=AMBAR_TEXTO, dataLabelHorizontalPosition="left"),
                                     props("2", show=True, value=-0.5, lineColor=AZUL, style="dashed", transparency=0.0, displayName="La Niña", dataLabelShow=True,
                                           dataLabelText="Name", dataLabelColor=AZUL, dataLabelHorizontalPosition="left", dataLabelVerticalPosition="under")]},
            p._marco("El Niño y La Niña", "Índice Oceánico El Niño por mes desde 2007", "Índice ONI de la NOAA, en °C."), [f_mayor("ONI", -9.0)])
    p.poner("sequia", "areaChart", xb, y3, wb, h3, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)], "Y": [proy("% de municipios en sequía")]},
            {"dataPoint": [props(de_medida("% de municipios en sequía"), fill=AMBAR)], "legend": [props(show=False)], "valueAxis": [props(start=0.0)]},
            p._marco("Municipios en sequía cada mes", "Porcentaje de municipios en sequía por mes desde 2007", "Porcentaje con un SPI-3 de −1 o menos."),
            [f_mayor("Municipios con clima")])
    p.no_filtra("anio", "oni", "sequia")
    p.no_filtra("mes", "oni", "sequia", "lluvia", "anio")
    p.no_filtra("lugar", "sequia")
    p.no_filtra("mapa", "sequia")
    p.solo_se_resalta("lluvia", "oni", "sequia")
    return p


PRODUCTO_DIARIO, MERCADO_DIARIO = "Chócolo mazorca", "Bogotá, D.C., Corabastos"


def precios():
    p = Pagina("Precios diarios", "Precios de cada día", "Precio mayorista por mercado, cambios recientes y lo que se espera para los próximos diez días hábiles.",
               "SIPSA (DANE) y modelo de precios de Alpa. El precio mayorista no es el que recibe quien produce.")
    p.base()
    p.filtro("producto", "Producto[Producto]", X, Y_F, 320, "Producto (escribe para buscar)", PRODUCTO_DIARIO, True, True, filtros=[f_mayor("Mercados con precio diario")])
    p.filtro("mercado", "Mercado[Mercado]", X + 332, Y_F, 400, "Mercado (escribe para buscar)", MERCADO_DIARIO, True, True, filtros=[f_mayor("Productos con precio diario")])
    p.filtro("periodo", "Periodo[Periodo]", X + 744, Y_F, 200, "Historia del gráfico", "Últimos 3 meses", True, True, buscar=False)
    cifras(p, ("k1", "Precio más reciente ($/kg)", "Último precio ($/kg)"), ("k2", "Cambio desde el precio anterior", "Desde el anterior", dict(tono=GRIS)),
           ("k3", "Cambio en 7 días", "En 7 días", dict(tono=GRIS)), ("k4", "Cambio en 30 días", "En 30 días", dict(tono=GRIS)),
           ("k5", "Precio esperado en diez días ($/kg)", "En diez días hábiles", dict(tono=AMBAR)), ("k6", "Método a diez días", "Cómo se calculó", dict(tono=AMBAR, tamano=13.0)))
    w = 660
    x2, w2, h = X + w + GAP, ANCHO - w - GAP, 250
    y2, h2 = Y_C + h + GAP, Y_FIN - Y_C - h - GAP
    p.poner("precio", "lineChart", X, Y_C, w, h, {"Category": [proy("Calendario[Fecha]", "Día", True)],
            "Y": [proy("Precio en el periodo ($/kg)", "Precio"), proy("Precio esperado ($/kg)", "Esperado"),
                  proy("Precio esperado, mínimo ($/kg)", "Mínimo esperado"), proy("Precio esperado, máximo ($/kg)", "Máximo esperado")]},
            {**series(("Precio en el periodo ($/kg)", VERDE, dict(w=2)), ("Precio esperado ($/kg)", AMBAR, dict(w=2)),
                   ("Precio esperado, mínimo ($/kg)", SUAVE, dict(w=1, t="dashed")), ("Precio esperado, máximo ($/kg)", SUAVE, dict(w=1, t="dashed"))), "valueAxis": [props(labelDisplayUnits=1.0)]},
            p._marco("Título del precio diario", "Precio diario del producto en el mercado elegido y pronóstico a diez días hábiles", "Detalle del precio diario"))
    p.poner("mercados", "clusteredBarChart", x2, Y_C, w2, h, {"Category": [proy("Mercado[Mercado]", activo=True)], "Y": [proy("Precio más reciente ($/kg)", "Precio ($/kg)")],
                                                             "Tooltips": [proy("Último día con precio", "Día"), proy("Cambio en 7 días", "En 7 días")]},
            {"labels": [props(show=True, fontSize=9, labelDisplayUnits=1.0)], "valueAxis": [props(show=False, start=0.0)], "legend": [props(show=False)], "categoryAxis": [props(maxMarginFactor=48)]},
            p._marco("Dónde se paga más", "Precio más reciente del producto en cada mercado", "Mercados con precio en los últimos siete días, de mayor a menor."),
            [f_mayor("Días sin precio", 8, 3), f_mayor("Mercados con precio diario")], ("Precio más reciente ($/kg)", "Descending"))
    tabla(p, "cambios", X, y2, w, h2,
          [("Producto[Producto]", "Producto"), ("Precio más reciente ($/kg)", "Precio ($/kg)"), ("Último día con precio", "Día"), ("Cambio desde el precio anterior", "Desde el anterior"),
           ("Cambio en 7 días", "En 7 días"), ("Cambio en 30 días", "En 30 días")],
          "Qué subió y qué bajó", "Tabla de productos del mercado elegido con el cambio de su precio", [f_mayor("Días sin precio", 8, 3), f_mayor("Mercados con precio diario")],
          ("Cambio en 7 días", "Descending"), "Productos del mercado elegido con precio en los últimos siete días. Pulsa un encabezado para ordenar.", [180, 90, 80, 90, 80, 80],
          vertical={"Producto": 128, "Precio ($/kg)": 62, "En 7 días": 56, "En 30 días": 58})
    tabla(p, "proximos", x2, y2, w2, h2,
          [("Calendario[Fecha]", "Día"), ("Precio esperado ($/kg)", "Esperado"), ("Rango esperado del precio", "Rango"), ("Método del pronóstico", "Método")],
          "Próximos diez días hábiles", "Tabla con el precio esperado de cada día y su rango", [f_mayor("Precio esperado ($/kg)")], ("Calendario[Fecha]", "Ascending"),
          "Detalle del rango de precios", [76, 70, 110, 90], vertical={"Día": 74, "Esperado": 64, "Rango": 98, "Método": 72})
    # Ninguna lista recorta a la otra: se puede buscar cualquier producto y cualquier mercado, y si no coinciden la página lo dice.
    p.no_filtra("producto", "cambios", "mercado")
    p.no_filtra("mercado", "mercados", "producto")
    p.no_filtra("periodo", "mercados", "cambios", "proximos")
    p.no_filtra("mercados", "precio", "cambios", "proximos", "k1", "k2", "k3", "k4", "k5", "k6")
    p.no_filtra("cambios", "precio", "mercados", "proximos", "k1", "k2", "k3", "k4", "k5", "k6")
    p.no_filtra("proximos", "precio", "mercados", "cambios", "k1", "k2", "k3", "k4", "k5", "k6")
    p.no_filtra("precio", "mercados", "cambios", "proximos", "k1", "k2", "k3", "k4", "k5", "k6")
    return p


def mercado():
    p = Pagina("Mercado", "Precios mayoristas y abastecimiento", "Precio de cada mes y toneladas que entran a los mercados.",
               "SIPSA (DANE). El precio mayorista no es el que recibe quien produce.")
    p.base()
    p.filtro("producto", "Producto[Producto]", X, Y_F, 380, "Producto (escribe para buscar)", "Maíz amarillo trillado", True, True, filtros=[f_mayor("Mercados con precio")])
    p.filtro("mercado", "Mercado[Mercado]", X + 392, Y_F, 380, "Mercado (escribe para buscar)", filtros=[f_mayor("Mercados con precio")])
    p.filtro("anio", "Calendario[Año]", X + 784, Y_F, 160, "Año", buscar=False, filtros=[f_mayor("Mercados con precio")], descendente=True)
    cifras(p, ("k1", "Precio del último mes ($/kg)", "Precio promedio ($/kg)"), ("k2", "Precio frente a hace un año con aviso", "Frente a hace un año", dict(tono=GRIS)),
           ("k3", "Último mes con precio", "Último mes con dato", dict(tono=GRIS)), ("k4", "Mercados en el último mes", "Mercados en ese mes", dict(tono=GRIS)),
           ("k5", "Toneladas con su mes", "Toneladas del último mes", dict(tono=AZUL, tamano=13.0)))
    (xa, wa), (xb, wb) = columnas(2, X, ANCHO)
    h = (Y_FIN - Y_C - GAP) / 2
    p.poner("precio", "lineChart", xa, Y_C, wa, h, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)],
                                                    "Y": [proy("Precio mayorista ($/kg)", "Promedio"), proy("Precio máximo ($/kg)", "Máximo"), proy("Precio mínimo ($/kg)", "Mínimo")]},
            {**series(("Precio mayorista ($/kg)", VERDE, dict(w=3)), ("Precio máximo ($/kg)", SUAVE, dict(w=1)), ("Precio mínimo ($/kg)", SUAVE, dict(w=1, t="dashed"))), "valueAxis": [props(labelDisplayUnits=1.0)]},
            p._marco("Título del precio", "Precio mayorista mensual del producto elegido", "Detalle del precio mensual"))  # sin filtro propio: si no hay filas, Power BI lo juntaría con el del año y el texto perdería el año
    p.poner("mercados", "clusteredBarChart", xb, Y_C, wb, h, {"Category": [proy("Mercado[Mercado]", activo=True)], "Y": [proy("Precio del último mes ($/kg)", "Precio ($/kg)")],
                                                              "Tooltips": [proy("Último mes con precio", "Mes"), proy("Precio frente a hace un año", "En un año")]},
            {"labels": [props(show=True, fontSize=9, labelDisplayUnits=1.0)], "valueAxis": [props(show=False, start=0.0)], "legend": [props(show=False)], "categoryAxis": [props(maxMarginFactor=48)]},
            p._marco("Precio en cada mercado", "Precio más reciente en cada mercado", "Mercados con precio en los últimos tres meses, de mayor a menor."),
            [f_mayor("Meses sin precio", 3, 3), f_mayor("Mercados con precio")], ("Precio del último mes ($/kg)", "Descending"))
    p.poner("abasto", "clusteredColumnChart", xa, Y_C + h + GAP, wa, h, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)], "Y": [proy("Abastecimiento del cultivo (t)", "Toneladas")]},
            {"dataPoint": [props(defaultColor=AZUL), props(de_medida("Abastecimiento del cultivo (t)"), fill=AZUL)], "valueAxis": [props(labelDisplayUnits=1.0)], "legend": [props(show=False)]},
            p._marco("Título del abastecimiento", "Toneladas mensuales del cultivo elegido", "Suma todas sus variedades. El DANE no publica 2021 ni algunos meses de 2022 a 2025."),
            [f_mayor("Abastecimiento del cultivo (t)")])
    tabla(p, "cambios", xb, Y_C + h + GAP, wb, h,
          [("Producto[Producto]", "Producto"), ("Precio del último mes ($/kg)", "Precio ($/kg)"), ("Último mes con precio", "Mes"), ("Precio frente a hace un año", "En un año"),
           ("Mercados en el último mes", "Mercados")],
          "Qué subió y qué bajó en un año", "Tabla de productos con el cambio de su precio en un año", [f_mayor("Meses sin precio", 3, 3), f_mayor("Mercados con precio")],
          ("Precio frente a hace un año", "Descending"), "Productos con precio reciente, en los mismos mercados de hace un año. Pulsa un encabezado para ordenar.", [196, 86, 74, 74, 70],
          vertical={"Producto": 128, "Precio ($/kg)": 62, "Mes": 58, "En un año": 58})
    p.no_filtra("producto", "cambios", "mercado", "anio")  # igual que en Precios diarios: ninguna lista recorta a la otra
    p.no_filtra("mercado", "mercados", "producto", "anio")
    p.no_filtra("mercados", "precio", "abasto", "cambios", "k1", "k2", "k3", "k4", "k5")
    p.no_filtra("cambios", "precio", "mercados", "abasto", "k1", "k2", "k3", "k4", "k5")
    p.no_filtra("precio", "mercados", "abasto", "cambios", "k1", "k2", "k3", "k4", "k5")
    p.no_filtra("abasto", "precio", "mercados", "cambios", "k1", "k2", "k3", "k4", "k5")
    return p


INDICES_INICIO = ["Fertilizantes (todos)", "Fungicidas (todos)", "Herbicidas (todos)", "Insecticidas (todos)"]


def insumos():
    p = Pagina("Insumos", "Cuánto cuesta producir", "Precio de fertilizantes, plaguicidas, jornales, arriendos y otros insumos, por departamento.",
               "SIPSA, componente de insumos (DANE), e índice de precios de insumos de la UPRA.")
    p.base()
    p.filtro("insumo", "Insumo[Insumo]", X, Y_F, 400, "Insumo (escribe para buscar)", "Urea 46% (50 kilogramos)", True, True, filtros=[f_mayor("Precios de insumos")])
    p.filtro("depto", "Precio de insumo[Departamento]", X + 412, Y_F, 214, "Departamento")
    p.filtro("tipo", "Insumo[Tipo]", X + 638, Y_F, 219, "Tipo (solo la tabla)", "Fertilizante", buscar=False)
    p.filtro("indice", "Índice de insumos[Insumo]", X + 869, Y_F, 219, "Índices de la última gráfica", INDICES_INICIO)
    cifras(p, ("k1", "Precio más reciente del insumo ($)", "Precio promedio ($)"), ("k2", "Insumo frente a hace un año", "Frente a hace un año", dict(tono=GRIS)),
           ("k3", "Último mes del insumo", "Último mes con dato", dict(tono=GRIS)), ("k4", "Departamentos con precio reciente", "Departamentos con dato", dict(tono=GRIS)),
           ("k5", "Todos los insumos en un año", "Todos los insumos, en un año", dict(tono=AZUL)))
    (xa, wa), (xb, wb) = columnas(2, X, ANCHO)
    h = (Y_FIN - Y_C - GAP) / 2
    p.poner("precio", "lineChart", xa, Y_C, wa, h, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)],
                                                    "Y": [proy("Precio del insumo ($)", "Promedio"), proy("Precio máximo del insumo ($)", "Máximo"), proy("Precio mínimo del insumo ($)", "Mínimo")]},
            {**series(("Precio del insumo ($)", VERDE, dict(w=3)), ("Precio máximo del insumo ($)", SUAVE, dict(w=1)), ("Precio mínimo del insumo ($)", SUAVE, dict(w=1, t="dashed"))), "valueAxis": [props(labelDisplayUnits=1.0)]},
            p._marco("Título del insumo", "Precio mensual del insumo elegido", "Pesos por la presentación completa. Máximo y mínimo entre departamentos."), [f_mayor("Precios de insumos")])
    p.poner("deptos", "clusteredBarChart", xb, Y_C, wb, h, {"Category": [proy("Precio de insumo[Departamento]", activo=True)], "Y": [proy("Precio más reciente del insumo ($)", "Precio ($)")],
                                                            "Tooltips": [proy("Último mes del insumo", "Mes"), proy("Insumo frente a hace un año", "En un año")]},
            {"labels": [props(show=True, fontSize=9, labelDisplayUnits=1.0)], "valueAxis": [props(show=False, start=0.0)], "legend": [props(show=False)], "categoryAxis": [props(maxMarginFactor=48)]},
            p._marco("Dónde cuesta menos", "Precio más reciente del insumo en cada departamento", "Departamentos con precio en los últimos cuatro meses, de menor a mayor."),
            [f_mayor("Meses sin precio del insumo", 4, 3), f_mayor("Precios de insumos")], ("Precio más reciente del insumo ($)", "Ascending"))
    tabla(p, "cambios", xa, Y_C + h + GAP, wa, h,
          [("Insumo[Insumo]", "Insumo"), ("Precio más reciente del insumo ($)", "Precio ($)"), ("Último mes del insumo", "Mes"), ("Insumo frente a hace un año", "En un año")],
          "Qué subió y qué bajó en un año", "Tabla de insumos del tipo elegido con el cambio de su precio", [f_mayor("Meses sin precio del insumo", 4, 3), f_mayor("Departamentos que lo publican", 2)],
          ("Insumo frente a hace un año", "Descending"), "Insumos con precio reciente en al menos tres departamentos.", [270, 84, 72, 76],
          vertical={"Insumo": 162, "Precio ($)": 78, "En un año": 62})
    p.poner("indices", "lineChart", xb, Y_C + h + GAP, wb, h, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)], "Y": [proy("Índice del insumo", "Índice")],
                                                               "Series": [proy("Índice de insumos[Insumo]")]},
            None, p._marco("Cómo ha cambiado cada grupo", "Índice de precios de los grupos elegidos", "Índice de la UPRA, enero de 2021 = 100."), [f_mayor("Índice del insumo")])
    p.no_filtra("insumo", "cambios", "indices", "tipo", "k5")
    p.no_filtra("depto", "deptos", "indices", "k5")
    p.no_filtra("tipo", "insumo", "depto", "precio", "deptos", "indices", "k1", "k2", "k3", "k4", "k5")
    p.no_filtra("indice", "precio", "deptos", "cambios", "k1", "k2", "k3", "k4", "k5")
    for origen in ("precio", "deptos", "cambios", "indices"):
        p.no_filtra(origen, *(d for d in ("precio", "deptos", "cambios", "indices", "k1", "k2", "k3", "k4", "k5") if d != origen))
    return p


def suelo():
    p = Pagina("Suelo y censo", "Qué suelo sirve para cada cultivo", "Aptitud según los mapas de la UPRA y uso del suelo rural en 2014.",
               "UPRA (aptitud de 20 cultivos) y Censo Nacional Agropecuario 2014 (DANE). El mapa de arroz es de secano, no de riego.")
    p.base()
    p.filtro("cultivo", "Cultivo[Cultivo]", X, Y_F, 270, "Cultivo", CULTI, True, True, filtros=[f_mayor("Municipios evaluados")])
    p.filtro("depto", "Municipio[Departamento]", X + 282, Y_F, 270, "Departamento", grupo="Departamento")
    p.filtro("lugar", "Municipio[Lugar]", X + 564, Y_F, 310, "Municipio (escribe para buscar)", grupo="Municipio")
    cifras(p, ("k3", "Variedad evaluada", "Lo que evaluó la UPRA", dict(tono=GRIS, tamano=12.0)), ("k2", "Municipios evaluados", "Municipios evaluados", dict(tono=GRIS)),
           ("k1", "Municipios con más de la mitad apta", "Más de la mitad apta"), ("k4", "Área de cultivos en el censo (ha)", "Hectáreas en cultivos"),
           ("k5", "Área rural censada (ha)", "Hectáreas censadas", dict(tono=GRIS)), primera=1.6)
    mapa(p, "mapa", X, Y_C, 452, Y_FIN - Y_C, "Título del mapa de suelo", "Color del suelo apto",
         [("Lugar elegido", "Municipio"), ("Suelo apto (%)", "Suelo apto (%)"), ("Aptitud alta (%)", "Aptitud alta (%)"), ("Exclusión legal (%)", "Exclusión legal (%)")],
         [("#a9b0bb", "sin dato"), ("#e3e5e9", "< 5 %"), ("#c5e0cf", "5 a 25"), ("#7db894", "25 a 50"), ("#3b8f60", "50 a 75"), ("#12502f", "más de 75")],
         "Parte del municipio con aptitud alta o media.", "Mapa de municipios según el porcentaje de suelo apto")
    x2, w2 = X + 464, DER - X - 464
    tabla(p, "tabla", x2, Y_C, w2, 240,
          [("Municipio[Lugar]", "Municipio"), ("Suelo apto (%)", "Apto (%)"), ("Aptitud alta (%)", "Alta (%)"), ("Aptitud media (%)", "Media (%)"),
           ("Aptitud baja (%)", "Baja (%)"), ("No apta (%)", "No apta (%)"), ("Exclusión legal (%)", "Exclusión legal (%)")],
          "Municipios con más suelo apto", "Tabla de municipios con el porcentaje de suelo de cada aptitud", [f_mayor("Suelo apto (%)", -1.0)], ("Suelo apto (%)", "Descending"),
          "Exclusión legal: parques, resguardos y otras zonas donde no se puede sembrar.", [180, 62, 60, 66, 60, 78, 104],
          vertical={"Municipio": 126, "Apto (%)": 56, "Alta (%)": 56, "No apta (%)": 62})
    p.poner("uso", "clusteredBarChart", x2, Y_C + 252, w2, Y_FIN - Y_C - 252, {"Category": [proy("Censo[Uso del suelo]", activo=True)], "Y": [proy("Uso del suelo (ha)")]},
            {"labels": [props(show=True, fontSize=9)], "valueAxis": [props(show=False)], "legend": [props(show=False)], "dataPoint": [props(de_medida("Uso del suelo (ha)"), fill=VERDE)],
             "categoryAxis": [props(maxMarginFactor=48)]},
            p._marco("Uso del suelo rural", "Hectáreas por uso del suelo en el censo de 2014", "Hectáreas en 2014. No depende del cultivo elegido."), None, ("Uso del suelo (ha)", "Descending"))
    p.no_filtra("lugar", "cultivo")
    p.no_filtra("depto", "cultivo")
    p.solo_se_resalta("uso", "tabla")
    return p


def calidad():
    p = Pagina("Calidad del modelo", "Qué tan bien acierta Alpa", "Pronósticos hechos sin conocer el año, comparados con lo que ocurrió.",
               "Validación de Alpa sobre las EVA de 2023, 2024 y 2025. «Con las descartadas» suma las cifras que la limpieza había quitado por dudosas.")
    p.base()
    p.filtro("cultivo", "Cultivo[Cultivo]", X, Y_F, 270, "Cultivo", unico=True, filtros=[f_mayor("Casos evaluados")])
    p.filtro("depto", "Municipio[Departamento]", X + 282, Y_F, 270, "Departamento", filtros=[f_mayor("Casos evaluados")])
    p.filtro("anio", "Calendario[Año]", X + 564, Y_F, 150, "Año", buscar=False, filtros=[f_mayor("Casos evaluados")])
    cifras(p, ("k1", "Casos evaluados", "Pronósticos comprobados"), ("k2", "Error medio (t/ha)", "Error medio (t/ha)", dict(tono=GRIS)),
           ("k3", "Dentro del rango", "Dentro del rango (meta: 90 %)"))
    (xa, wa), (xb, wb) = columnas(2)
    for clave, medida, titulo, sub, x, w in (
            ("mae", "MAE (t/ha)", "Error medio (MAE)", f"t/ha en {ULTIMO}. Todo el país: no cambia con los filtros. Menos es mejor. Repetir la última cifra gana por poco cuando casi nada cambia.", xa, wa),
            ("rmse", "RMSE (t/ha)", "Error que castiga los fallos grandes (RMSE)", f"t/ha en {ULTIMO}. Todo el país: no cambia con los filtros. Menos es mejor. Pesa más los errores grandes: aquí Alpa gana en los tres grupos.", xb, wb)):
        p.poner(clave, "clusteredColumnChart", x, Y_C, w, 228, {"Category": [proy("Error del modelo[Casos evaluados]", activo=True)], "Y": [proy(medida)],
                                                              "Series": [proy("Error del modelo[Método]")]},
                {"labels": [props(show=True, fontSize=9, labelPrecision=2)], "valueAxis": [props(show=False, start=0.0)]},
                p._marco(titulo, titulo + " de Alpa y de dos métodos sencillos", sub), [f_valores("Error del modelo[Años de anticipación]", [1])])
    y2, h2 = Y_C + 240, Y_FIN - Y_C - 240
    p.poner("cobertura", "clusteredColumnChart", xa, y2, wa, h2, {"Category": [proy("Cobertura del modelo[Año]", activo=True)],
                                                                  "Y": [proy("Cobertura, todas las cifras", "Todas las cifras"), proy("Cobertura, solo las que cambiaron", "Solo las que cambiaron")]},
            {"labels": [props(show=True, fontSize=9, labelPrecision=0, labelPosition="InsideBase")], "valueAxis": [props(start=0.0, end=1.0)], "categoryAxis": [props(axisType="Categorical")],
             "dataPoint": [props(de_medida("Cobertura, todas las cifras"), fill=VERDE), props(de_medida("Cobertura, solo las que cambiaron"), fill=AMBAR)],
             "y1AxisReferenceLine": [props("1", show=True, value=0.9, lineColor=TINTA, style="dashed", transparency=0.0, displayName="Meta 90 %", dataLabelShow=True,
                                           dataLabelText="Name", dataLabelHorizontalPosition="right", dataLabelColor=TINTA)]},
            p._marco("Cuántas veces el valor real cayó en el rango", "Cobertura del rango por año frente a la meta del 90 %",
                     "Pronósticos a un año en todo el país: no cambia con los filtros. Más de la mitad de las cifras de la EVA repite la del año anterior."), [f_valores("Cobertura del modelo[Años de anticipación]", [1])])
    p.poner("puntos", "scatterChart", xb, y2, wb, h2, {"Category": [proy("Municipio[Lugar]", "Municipio", True)], "X": [proy("Real de un cultivo (t/ha)", "Real (t/ha)")],
                                                       "Y": [proy("Pronosticado de un cultivo (t/ha)", "Pronosticado (t/ha)")]},
            {"categoryAxis": [props(showAxisTitle=True)], "valueAxis": [props(showAxisTitle=True)], "legend": [props(show=False)]},
            p._marco("Título de los puntos", "Rendimiento real frente al pronosticado por municipio",
                     "Promedio de t/ha. Muestra el cultivo elegido arriba; si no hay uno, maíz."))
    return p


def ficha():
    p = Pagina("Ficha del municipio", "Todo sobre un municipio", "Clima, producción, pronóstico y suelo en una sola página.",
               "EVA, UPRA, CHIRPS, NASA POWER, IDEAM y Censo Nacional Agropecuario 2014 (DANE).")
    p.base()
    p.filtro("lugar", "Municipio[Lugar]", X, Y_F, 380, "Municipio (escribe para buscar)", MUNI, True, True, grupo="Municipio elegido")
    cifras(p, ("k1", "Clase de lluvia del mes", "Lluvia de los últimos tres meses", dict(tono=AMBAR, tamano=15.0)), ("k2", "SPI-3", "Índice SPI-3", dict(tono=AMBAR)),
           ("k3", "Producción del último año (t)", f"Toneladas en {ULTIMO}"), ("k4", "Casos por revisar con aviso", "Pronósticos por revisar"),
           ("k5", "Área rural censada (ha)", "Hectáreas rurales (2014)", dict(tono=GRIS)), primera=1.5)
    (xa, wa), (xb, wb) = columnas(2)
    h = (Y_FIN - Y_C - GAP) / 2
    p.poner("lluvia", "lineClusteredColumnComboChart", xa, Y_C, wa, h, {"Category": [proy("Calendario[Inicio de mes]", "Mes", True)],
                                                                        "Y": [proy("Lluvia (mm)", "Lluvia estimada")], "Y2": [proy("Lluvia normal (mm)", "Normal 1991 a 2020")]},
            {"dataPoint": [props(defaultColor=AZUL), props(de_medida("Lluvia (mm)"), fill=AZUL), props(de_medida("Lluvia normal (mm)"), fill=TINTA)], "valueAxis": [props(start=0.0, secShow=False, alignZeros=True)]},
            p._marco("Lluvia mes a mes", "Lluvia estimada y normal del municipio en los últimos dos años", "Milímetros. Últimos 24 meses con dato."),
            [f_mayor("Municipios con clima"), f_mayor("Meses desde el último clima", 24, 3)])
    p.poner("cultivos", "clusteredBarChart", xb, Y_C, wb, h, {"Category": [proy("Cultivo[Cultivo]", activo=True)], "Y": [proy("Producción del último año (t)", "Producción (t)")]},
            {"labels": [props(show=True, fontSize=9, labelDisplayUnits=1.0)], "valueAxis": [props(show=False)], "legend": [props(show=False)], "categoryAxis": [props(maxMarginFactor=48)]},
            p._marco("Qué se produce", "Cultivos con más producción en el municipio", f"Toneladas de {ULTIMO}, los siete primeros."),
            [f_top("Cultivo[Cultivo]", "Producción del último año (t)", 7), f_mayor("Producción del último año (t)")], ("Producción del último año (t)", "Descending"))
    tabla(p, "pronosticos", xa, Y_C + h + GAP, wa, h,
          [("Cultivo[Cultivo]", "Cultivo"), ("Último rendimiento (t/ha)", "Último (t/ha)"), ("Esperado en el primer año (t/ha)", f"Esperado {PRIMERO}"), ("Rango en el primer año", "Rango"),
           ("Cambio en el primer año", "Cambio"), ("Qué hacer", "Qué hacer")],
          "Pronóstico de sus cultivos", "Rendimiento esperado de cada cultivo del municipio", [f_mayor("Pronósticos")], ("Cultivo[Cultivo]", "Ascending"),
          "Con clima neutral. «Revisar en…» dice el año en que todo el rango queda por debajo del último.", [118, 70, 74, 88, 58, 108],
          vertical={"Cultivo": 88, f"Esperado {PRIMERO}": 64, "Rango": 78, "Qué hacer": 86})
    tabla(p, "suelo", xb, Y_C + h + GAP, wb, h,
          [("Cultivo[Cultivo]", "Cultivo"), ("Aptitud del suelo[Alcance]", "Lo que evaluó la UPRA"), ("Suelo apto (%)", "Apto (%)"), ("Aptitud alta (%)", "Alta (%)"), ("Exclusión legal (%)", "Exclusión legal (%)")],
          "Para qué sirve el suelo", "Porcentaje de suelo apto por cultivo", [f_mayor("Suelo apto (%)", -1.0)], ("Suelo apto (%)", "Descending"),
          "Parte del municipio con aptitud alta o media.", [116, 178, 64, 60, 92],
          vertical={"Cultivo": 104, "Apto (%)": 58, "Alta (%)": 58, "Exclusión legal (%)": 78})
    p.solo_se_resalta("lluvia", "cultivos", "pronosticos", "suelo")
    return p


def fuentes():
    p = Pagina("Fuentes", "De dónde sale cada dato", "Entidad, periodo, licencia y fecha de cada fuente. Todas son públicas.",
               "registro de descargas de Alpa. La consulta es el día en que se descargó cada fuente por última vez.")
    p.base()
    tabla(p, "tabla", X, Y_F, ANCHO, Y_FIN - Y_F,
          [("Fuente[Fuente]", "Fuente"), ("Fuente[Entidad]", "Entidad"), ("Fuente[Periodo]", "Periodo"), ("Fuente[Unidad]", "Unidad"), ("Fuente[Fecha de consulta]", "Consulta"),
           ("Fuente[Filas de origen]", "Filas"), ("Fuente[Licencia]", "Licencia"), ("Fuente[Enlace]", "Enlace")],
          "Fuentes de los datos", "Tabla de las fuentes de datos del informe", None, ("Fuente[Fuente]", "Ascending"),
          "Los mapas usan los límites municipales del DANE publicados por OCHA (CC BY-IGO), con San Andrés y Providencia acercadas al continente.",
          [232, 160, 126, 118, 82, 66, 196, 50],
          {"values": [props(wordWrap=True, urlIcon=True)], "grid": [props(rowPadding=5)]},
          vertical={"Fuente": 118, "Entidad": 76, "Consulta": 74, "Enlace": 44})
    return p


PAGINAS = [resumen, pronostico, produccion, clima, precios, mercado, insumos, suelo, calidad, ficha, fuentes]


def menu_vertical():
    """Página del informe para teléfono con la lista de las demás. Va oculta: se llega con el botón y no sale en la lista."""
    p = Pagina("Teléfono|Menú", "Páginas del informe", "Toca una para abrirla.", "")
    p.etiqueta, p.oculta = "Menú", True
    alto, y = 50 * len(PAGINAS), p.barra(None, 54)
    p.navegador("menu", BORDE, y, ANCHO_VERTICAL - 2 * BORDE, alto, dict(fillColor=BLANCO, fontColor=TINTA, fontSize=12.0, leftMargin=14), 6)
    p.lienzo = (ANCHO_VERTICAL, y + alto + BORDE, "FitToWidth")
    return p


def paginas_verticales():
    menu = menu_vertical()
    return [f().vertical(menu.id) for f in PAGINAS] + [menu]


def escribir(destino: Path, servidor: str):
    """El modelo y los dos informes que lo usan: Alpa, para pantallas anchas, y AlpaTelefono, con las mismas páginas en vertical."""
    modelo.escribir(destino / "Alpa.SemanticModel", servidor)
    paginas = [f() for f in PAGINAS]
    escribir_informe(destino, "Alpa", paginas)
    for p in paginas:
        for nombre, estado in p.telefono().items():
            escribir_json(destino / "Alpa.Report" / "definition" / "pages" / p.id / "visuals" / nombre / "mobile.json", estado)
    verticales = paginas_verticales()
    escribir_informe(destino, "AlpaTelefono", verticales)
    return paginas + verticales


def escribir_informe(destino: Path, nombre: str, paginas: list[Pagina]):
    inf = destino / f"{nombre}.Report"
    if (inf / "definition").exists():
        shutil.rmtree(inf / "definition")
    escribir_json(destino / f"{nombre}.pbip", {"$schema": "https://developer.microsoft.com/json-schemas/fabric/pbip/pbipProperties/1.0.0/schema.json", "version": "1.0",
                                               "artifacts": [{"report": {"path": f"{nombre}.Report"}}], "settings": {"enableAutoRecovery": True}})
    escribir_json(inf / "definition.pbir", {"$schema": "https://developer.microsoft.com/json-schemas/fabric/item/report/definitionProperties/2.0.0/schema.json",
                                            "version": "4.0", "datasetReference": {"byPath": {"path": "../Alpa.SemanticModel"}}})
    d = inf / "definition"
    escribir_json(d / "version.json", {"$schema": f"{ESQ}/versionMetadata/1.0.0/schema.json", "version": "2.0.0"})
    version = {"visual": "2.8.0", "report": "3.2.0", "page": "2.3.1"}
    escribir_json(d / "report.json", {
        "$schema": f"{ESQ}/report/3.3.0/schema.json",
        "themeCollection": {"baseTheme": {"name": "CY26SU04", "reportVersionAtImport": version, "type": "SharedResources"},
                            "customTheme": {"name": "Alpa.json", "reportVersionAtImport": version, "type": "RegisteredResources"}},
        "objects": {"outspacePane": [props(visible=False, expanded=False)]},
        "resourcePackages": [
            {"name": "SharedResources", "type": "SharedResources", "items": [{"name": "CY26SU04", "path": "BaseThemes/CY26SU04.json", "type": "BaseTheme"}]},
            {"name": "RegisteredResources", "type": "RegisteredResources", "items": [
                {"name": "Alpa.json", "path": "Alpa.json", "type": "CustomTheme"},
                {"name": "municipios_colombia.json", "path": "municipios_colombia.json", "type": "ShapeMap"}]}],
        "settings": {"useStylableVisualContainerHeader": True, "defaultDrillFilterOtherVisuals": True, "allowChangeFilterTypes": True, "useEnhancedTooltips": True,
                     "useDefaultAggregateDisplayName": True, "exportDataMode": "AllowSummarized",
                     "locale": "es-CO"}})  # Sin esto, los números siguen el idioma del navegador de quien mira: 1,102 en vez de 1.102.
    escribir_json(d / "pages" / "pages.json", {"$schema": f"{ESQ}/pagesMetadata/1.0.0/schema.json", "pageOrder": [p.id for p in paginas], "activePageName": paginas[0].id})
    for p in paginas:
        escribir_json(d / "pages" / p.id / "page.json", p.json())
        for v in p.visuales:
            escribir_json(d / "pages" / p.id / "visuals" / v["name"] / "visual.json", v)
    r = inf / "StaticResources"
    escribir_json(r / "RegisteredResources" / "Alpa.json", tema())
    for origen, a in ((AQUI / "recursos" / "municipios_colombia.json", r / "RegisteredResources"), (AQUI / "recursos" / "CY26SU04.json", r / "SharedResources" / "BaseThemes")):
        a.mkdir(parents=True, exist_ok=True)
        shutil.copy(origen, a / origen.name)


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--servidor", default=modelo.SERVIDOR)
    a.add_argument("--destino", type=Path, default=AQUI)
    a = a.parse_args()
    for p in escribir(a.destino, a.servidor):
        print(f"{p.nombre:30} {len(p.visuales)} objetos")
