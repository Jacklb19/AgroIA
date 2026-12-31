"""El informe de Power BI se genera completo y solo usa campos que existen. No necesita base de datos ni Power BI."""
import json
import re
from pathlib import Path

import pandas as pd
import pytest

from powerbi import exportar_datos, informe, medir, modelo
from powerbi.piezas import ident

RAIZ = Path(__file__).parents[1]


@pytest.fixture(scope="module")
def proyecto(tmp_path_factory):
    d = tmp_path_factory.mktemp("pbi")
    informe.escribir(d, modelo.SERVIDOR)
    return d


def campos(nodo):
    """Todas las referencias a columnas y medidas dentro de un visual."""
    if isinstance(nodo, dict):
        for tipo in ("Column", "Measure"):
            c = nodo.get(tipo)
            if isinstance(c, dict) and "Property" in c:
                origen = c["Expression"]["SourceRef"]
                yield tipo, origen.get("Entity"), c["Property"]
        for v in nodo.values():
            yield from campos(v)
    elif isinstance(nodo, list):
        for v in nodo:
            yield from campos(v)


def test_cada_visual_usa_campos_que_existen(proyecto):
    columnas = {(t, c) for t, (_, _, cs) in modelo.TABLAS.items() for c, *_ in cs}
    nombres = {c for _, c in columnas}
    visuales = [f for carpeta in ("Alpa.Report", "AlpaTelefono.Report") for f in (proyecto / carpeta).rglob("visual.json")]
    assert len(visuales) > 200
    for f in visuales:
        for tipo, tabla, prop in campos(json.loads(f.read_text(encoding="utf-8"))):
            if tipo == "Measure":
                assert prop in modelo.MEDIDAS, f"{f}: medida {prop}"
            elif tabla:
                assert (tabla, prop) in columnas, f"{f}: columna {tabla}[{prop}]"
            else:
                assert prop in nombres, f"{f}: columna {prop}"


def test_las_medidas_solo_citan_medidas_y_columnas_que_existen():
    columnas = {c for _, _, cs in modelo.TABLAS.values() for c, *_ in cs}
    for nombre, (_, _, dax, _) in modelo.MEDIDAS.items():
        for cita in re.findall(r"\[([^\]]+)\]", dax):
            assert cita in modelo.MEDIDAS or cita in columnas, f"{nombre} cita [{cita}]"


def test_relaciones_apuntan_a_la_llave_de_una_dimension():
    llaves = {(t, c) for t, (_, _, cs) in modelo.TABLAS.items() for c, _, o in cs if o.get("clave")}
    columnas = {(t, c) for t, (_, _, cs) in modelo.TABLAS.items() for c, *_ in cs}
    for desde, col, hasta, llave in modelo.RELACIONES:
        assert (desde, col) in columnas and (hasta, llave) in llaves


def test_cada_tabla_tiene_consulta():
    archivos = {archivo for archivo, *_ in modelo.TABLAS.values()}
    assert archivos == set(exportar_datos.CONSULTAS) | {"calendario", "periodo", "insumo"}


def test_el_telefono_muestra_todo_sin_encimar(proyecto):
    """Cada página tiene su diseño: cada filtro, cifra y gráfico aparece una vez, cabe a lo ancho y no tapa a otro."""
    paginas = list((proyecto / "Alpa.Report" / "definition" / "pages").glob("*/page.json"))
    assert len(paginas) == len(informe.PAGINAS)
    for p in (f() for f in informe.PAGINAS):      # los textos que sí van: título, pie y la leyenda de cada mapa
        mapas = [v["name"] for v in p.visuales if v["visual"]["visualType"] == "shapeMap"]
        assert set(p.leyendas) == set(mapas)
        assert {ident(p.nombre, "titulo"), ident(p.nombre, "pie"), *p.leyendas.values()} <= set(p.telefono()), p.nombre
    for pagina in paginas:
        cajas = []
        for f in pagina.parent.rglob("visual.json"):
            tipo, movil = json.loads(f.read_text(encoding="utf-8"))["visual"]["visualType"], f.with_name("mobile.json")
            if tipo != "textbox":
                assert movil.exists() == (tipo not in ("shape", "pageNavigator")), f
            if movil.exists():
                p = json.loads(movil.read_text(encoding="utf-8"))["position"]
                assert p["x"] >= 0 and p["y"] >= 0 and p["x"] + p["width"] <= 324, f
                cajas.append((tipo, p["y"], p["x"], p["y"] + p["height"], p["x"] + p["width"]))
        orden = [{"slicer": 1, "cardVisual": 2}.get(t, 3) for t, *_ in sorted(cajas, key=lambda c: c[1:3]) if t != "textbox"]
        assert orden == sorted(orden), "primero los filtros, después las cifras y al final los gráficos"
        fijas = [c for c in cajas if c[0] != "textbox"]
        for i, a in enumerate(fijas):
            assert not any(a[1] < b[3] and b[1] < a[3] and a[2] < b[4] and b[2] < a[4] for b in fijas[i + 1:]), pagina


def test_paginas_sin_objetos_fuera_del_lienzo_ni_encimados(proyecto):
    decorado = {"textbox", "shape", "pageNavigator"}
    for pagina in (proyecto / "Alpa.Report" / "definition" / "pages").glob("*/page.json"):
        cajas = []
        for f in pagina.parent.rglob("visual.json"):
            v = json.loads(f.read_text(encoding="utf-8"))
            p = v["position"]
            assert p["x"] >= 0 and p["y"] >= 0 and p["x"] + p["width"] <= 1280.5 and p["y"] + p["height"] <= 720.5, f
            if v["visual"]["visualType"] not in decorado:
                cajas.append((p["x"], p["y"], p["x"] + p["width"], p["y"] + p["height"], f))
        for i, a in enumerate(cajas):
            for b in cajas[i + 1:]:
                assert a[2] <= b[0] + .5 or b[2] <= a[0] + .5 or a[3] <= b[1] + .5 or b[3] <= a[1] + .5, (a[4], b[4])


def test_el_informe_vertical_trae_lo_mismo_en_una_columna(proyecto):
    """El informe para teléfono tiene cada filtro, cifra y gráfico del otro, con los mismos datos, sin encimar y dentro del lienzo."""
    *verticales, menu = informe.paginas_verticales()
    assert menu.oculta and menu.json()["visibility"] == "HiddenInViewMode"
    assert [p.etiqueta for p in verticales] == [hacer().nombre for hacer in informe.PAGINAS]
    for ancha, p in zip((hacer() for hacer in informe.PAGINAS), verticales):
        datos = {v["name"]: v for v in ancha.visuales if "query" in v["visual"]}
        aqui = {v["name"]: v for v in p.visuales if "query" in v["visual"]}
        assert set(datos) == set(aqui) and p.sin_filtrar == ancha.sin_filtrar, p.nombre
        for n, v in aqui.items():
            assert v.get("filterConfig") == datos[n].get("filterConfig")
            for rol, lista in v["visual"]["query"]["queryState"].items():
                todas = datos[n]["visual"]["query"]["queryState"][rol]["projections"]
                quedan = lista["projections"]
                assert quedan == [c for c in todas if c in quedan] and (v["visual"]["visualType"] == "tableEx" or quedan == todas), (p.nombre, n)
                if v["visual"]["visualType"] == "tableEx":
                    anchos = [float(c["properties"]["value"]["expr"]["Literal"]["Value"][:-1]) for c in v["visual"]["objects"]["columnWidth"]]
                    assert len(anchos) == len(quedan) and sum(anchos) <= v["position"]["width"] - 40, (p.nombre, anchos)
        ancho, alto, ajuste = p.lienzo
        assert ajuste == "FitToWidth"
        boton = next(v for v in p.visuales if v["visual"]["visualType"] == "actionButton")
        assert boton["visual"]["visualContainerObjects"]["visualLink"][0]["properties"]["navigationSection"]["expr"]["Literal"]["Value"] == f"'{menu.id}'"
        cajas = []
        for v in p.visuales:
            q = v["position"]
            assert q["x"] >= 0 and q["y"] >= 0 and q["x"] + q["width"] <= ancho + .5 and q["y"] + q["height"] <= alto + .5, (p.nombre, v["name"])
            if "query" in v["visual"]:
                cajas.append((q["x"], q["y"], q["x"] + q["width"], q["y"] + q["height"]))
        for i, a in enumerate(cajas):
            assert all(a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1] for b in cajas[i + 1:]), p.nombre


def test_el_informe_versionado_es_el_que_escribe_el_codigo(proyecto):
    for carpeta in ("Alpa.Report", "AlpaTelefono.Report", "Alpa.SemanticModel"):
        nuevo = {f.relative_to(proyecto): f.read_text(encoding="utf-8") for f in (proyecto / carpeta / "definition").rglob("*") if f.is_file()}
        guardado = {f.relative_to(RAIZ / "powerbi"): f.read_text(encoding="utf-8") for f in (RAIZ / "powerbi" / carpeta / "definition").rglob("*") if f.is_file()}
        assert nuevo == guardado, "Ejecuta python -m powerbi.informe y guarda el resultado"


def test_el_mapa_tiene_los_1122_municipios_con_codigo_de_cinco_digitos():
    mapa = json.loads((RAIZ / "powerbi" / "recursos" / "municipios_colombia.json").read_text(encoding="utf-8"))
    codigos = [g["properties"]["codigo"] for g in mapa["objects"]["municipios"]["geometries"]]
    assert len(codigos) == len(set(codigos)) == 1122
    assert all(re.fullmatch(r"\d{5}", c) for c in codigos)


def test_nombres_como_en_la_pagina():
    assert exportar_datos.titulo("SAN JOSÉ DE CÚCUTA") == "San José de Cúcuta"
    assert exportar_datos.titulo("BOGOTÁ, D.C.") == "Bogotá, D.C."
    assert exportar_datos.nombre_insumo("_15_15_15") == "Fertilizante 15-15-15"
    assert exportar_datos.nombre_insumo("glifosato") == "Glifosato"
    with pytest.raises(SystemExit):
        exportar_datos.nombre_insumo("insumo_nuevo")


def test_medir_consulta_cada_objeto_con_los_filtros_de_su_pagina():
    paginas = [hacer() for hacer in informe.PAGINAS]
    consultas = {(p.nombre, v["name"]): medir.consulta(p, v) for p in paginas for v in p.visuales}
    con_datos = [q for q in consultas.values() if q]
    assert len(con_datos) > 100
    for q in con_datos:
        assert q.startswith("EVALUATE ROW ( \"n\", COUNTROWS (") and q.count("(") == q.count(")"), q
        usadas = set(re.findall(r"'([^']+)'\[([^\]]+)\]", q))
        assert usadas <= {(t, c) for t, (_, _, cs) in modelo.TABLAS.items() for c, *_ in cs}, q
        assert set(re.findall(r"(?<!')\[([^\]]+)\]", q)) - {c for _, c in usadas} <= set(modelo.MEDIDAS) | {f"m{i}" for i in range(20)}, q
    for nombre, elegidos, origen, clic, vacios in medir.COMBINACIONES:
        p = next(p for p in paginas if p.nombre == nombre)
        claves = {v["name"] for v in p.visuales}
        assert {ident(nombre, c) for c in {*vacios, *([origen] if origen else [])}} <= claves, nombre
        for v in p.visuales:
            q = medir.consulta(p, v, elegidos, origen, clic) or ""
            assert q.count("(") == q.count(")"), q
    precio = next(q for q in con_datos if "[Precio en el periodo ($/kg)]" in q)
    assert '"Chócolo mazorca"' in precio and "Corabastos" in precio


def caracteres_que_caben(ancho):
    """Rótulo de 9 puntos con los márgenes de la tarjeta, ajustado con lo que se vio en Power BI Desktop."""
    return (ancho - 26) / 6.7


def test_los_rotulos_de_tarjetas_y_filtros_caben():
    # Estos tres se vieron cortados en pantalla: si la cuenta los da por buenos, la prueba no sirve.
    assert len("Con suelo apto en su mayoría") > caracteres_que_caben(186)
    assert len("Desde el precio anterior") > caracteres_que_caben(171)
    assert len("Año (vacío: el último)") > caracteres_que_caben(146)
    for p in [*(hacer() for hacer in informe.PAGINAS), *informe.paginas_verticales()]:
        for v in p.visuales:
            if v["visual"]["visualType"] == "cardVisual":
                rotulo, ancho = v["visual"]["query"]["queryState"]["Data"]["projections"][0]["displayName"], v["position"]["width"]
                lineas = 2 if "label" in v["visual"]["objects"] else 1
                assert len(rotulo) <= caracteres_que_caben(ancho) * lineas, (p.nombre, rotulo, ancho)
            elif v["visual"]["visualType"] == "slicer":
                rotulo, ancho = v["visual"]["objects"]["header"][0]["properties"]["text"]["expr"]["Literal"]["Value"].strip("'"), v["position"]["width"]
                assert len(rotulo) <= caracteres_que_caben(ancho), (p.nombre, rotulo, ancho)


def test_la_pagina_anuncia_las_mismas_paginas_del_informe():
    web = (RAIZ / "web/app/components/tableros.js").read_text(encoding="utf-8")
    assert re.findall(r'nombre: "([^"]+)"', web) == [hacer().nombre for hacer in informe.PAGINAS]


def test_un_clic_no_vacia_las_listas_de_los_filtros():
    for hacer in informe.PAGINAS:
        p = hacer()
        con_datos = [v for v in p.visuales if "query" in v["visual"]]
        listas = [v["name"] for v in con_datos if v["visual"]["visualType"] == "slicer"]
        assert len(p.sin_filtrar) == len(set(p.sin_filtrar)), p.nombre
        for v in con_datos:
            if v["name"] not in listas:
                assert {(v["name"], s) for s in listas} <= set(p.sin_filtrar), (p.nombre, v["name"])


def test_las_leyendas_de_los_mapas_caben():
    def ancho(partes):  # letra de 8 puntos; cada cuadro de color con su espacio ocupa como tres letras
        return sum(len(t) + 3 for t in partes) * 6.1
    assert ancho(["sin producción", "< 1.000 t", "< 10.000", "< 100.000", "< 1 millón", "más"]) > 396  # se vio cortada en pantalla
    vistas = 0
    for hacer in informe.PAGINAS:
        for v in hacer().visuales:
            if v["visual"]["visualType"] == "textbox":
                partes = [r["value"].strip() for q in v["visual"]["objects"]["general"][0]["properties"]["paragraphs"] for r in q["textRuns"]]
                if "■" in partes:
                    vistas += 1
                    assert ancho([t for t in partes if t != "■"]) <= v["position"]["width"], partes
    assert vistas == 4


def test_cada_presentacion_es_un_insumo_distinto():
    t = pd.DataFrame([
        ("fertilizante", "Urea 46%", "50 kilogramos", "TOLIMA", 160000), ("fertilizante", "Urea 46%", "1 kilogramo", "NORTE DE SANTANDER", 4000),
        ("fertilizante", "Azufre", "1 litro", "TOLIMA", 30000), ("fungicida", "Azufre", "1 litro", "TOLIMA", 31000),
        ("jornal", "Jornal con alimentación", "No aplica", "BOGOTÁ, D.C.", 70000), ("fertilizante", "Urea 46%", "50 kilogramos", "META", 150000),
    ], columns=["Tipo", "Nombre", "Presentación", "Departamento", "Precio"]).assign(Fecha="2026-11-01")
    insumos, precios = exportar_datos.separar_insumos(t)
    assert sorted(insumos["Insumo"]) == ["Azufre (1 litro), fertilizante", "Azufre (1 litro), fungicida", "Jornal con alimentación", "Urea 46% (1 kilogramo)", "Urea 46% (50 kilogramos)"]
    assert len(precios) == len(t) and precios["Clave"].notna().all()
    unido = precios.merge(insumos, on="Clave").set_index("Precio")
    assert unido.loc[4000, "Insumo"] == "Urea 46% (1 kilogramo)" and unido.loc[4000, "Departamento"] == "Norte de Santander"
    assert unido.loc[31000, "Tipo"] == "Fungicida" and unido.loc[70000, "Departamento"] == "Bogotá, D.C."
