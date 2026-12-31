"""Piezas para escribir un informe de Power BI en formato PBIR."""
import json
import uuid

from .modelo import MEDIDAS, NS, TABLAS

ESQ = "https://developer.microsoft.com/json-schemas/fabric/item/report/definition"
VERDE, AMBAR, AZUL, VIOLETA = "#1a7a4a", "#d97706", "#1d6fb8", "#a83279"
TINTA, GRIS, LINEA, PAPEL, BLANCO, OSCURO = "#111827", "#6b7280", "#e5e7eb", "#fbfaf7", "#ffffff", "#12452c"
CLARO, SUAVE = "#c9ced6", "#8a93a1"  # SUAVE: líneas secundarias, con contraste suficiente sobre blanco
AMBAR_TEXTO = "#b45309"
SEMI = "'Segoe UI Semibold', wf_segoe-ui_semibold, helvetica, arial, sans-serif"

# Marco de todas las páginas
X, ANCHO, GAP = 176, 1088, 12
DER = X + ANCHO
ANCHO_TELEFONO, BORDE = 324, 8      # el lienzo del teléfono en Power BI mide 324 de ancho y crece hacia abajo


def ident(*partes):
    return uuid.uuid5(NS, "|".join(map(str, partes))).hex[:20]


def lit(v):
    if isinstance(v, bool):
        s = "true" if v else "false"
    elif isinstance(v, int):
        s = f"{v}L"
    elif isinstance(v, float):
        s = f"{v}D"
    else:
        s = "'" + str(v).replace("'", "''") + "'"
    return {"expr": {"Literal": {"Value": s}}}


def color(c):
    return {"solid": {"color": lit(c)}}


def _valor(k, v):
    if isinstance(v, dict):
        return v
    if isinstance(v, str) and v.startswith("#") and len(v) == 7:
        return color(v)
    return lit(v)


def props(sel=None, **p):
    o = {"properties": {k: _valor(k, v) for k, v in p.items()}}
    if sel is not None:
        o["selector"] = {"id": sel} if isinstance(sel, str) else sel
    return o


def de_medida(nombre):
    return {"metadata": f"Medidas.{nombre}"}


def campo(c):
    """«Tabla[Columna]» o el nombre de una medida."""
    if c in MEDIDAS:
        return {"Measure": {"Expression": {"SourceRef": {"Entity": "Medidas"}}, "Property": c}}
    tabla, col = c[:-1].split("[", 1)
    assert col in [x[0] for x in TABLAS[tabla][2]], c
    return {"Column": {"Expression": {"SourceRef": {"Entity": tabla}}, "Property": col}}


def ref(c):
    if c in MEDIDAS:
        return f"Medidas.{c}"
    tabla, col = c[:-1].split("[", 1)
    return f"{tabla}.{col}"


def proy(c, nombre=None, activo=False):
    p = {"field": campo(c), "queryRef": ref(c), "nativeQueryRef": c if c in MEDIDAS else c[:-1].split("[", 1)[1]}
    if nombre:
        p["displayName"] = nombre
    if activo:
        p["active"] = True
    return p


def _origen(c):
    if c in MEDIDAS:
        return "m", "Medidas", {"Measure": {"Expression": {"SourceRef": {"Source": "m"}}, "Property": c}}
    tabla, col = c[:-1].split("[", 1)
    return "t", tabla, {"Column": {"Expression": {"SourceRef": {"Source": "t"}}, "Property": col}}


def en(c, valores):
    a, tabla, e = _origen(c)
    return {"Version": 2, "From": [{"Name": a, "Entity": tabla, "Type": 0}],
            "Where": [{"Condition": {"In": {"Expressions": [e], "Values": [[{"Literal": {"Value": lit(v)["expr"]["Literal"]["Value"]}}] for v in valores]}}}]}


def f_valores(c, valores):
    return {"name": ident("f", c, valores), "field": campo(c), "type": "Categorical", "filter": en(c, valores), "howCreated": "User"}


def f_mayor(c, n=0, tipo=1):
    """La medida o columna debe ser mayor (1), mayor o igual (2) o menor (3) que n."""
    a, tabla, e = _origen(c)
    valor = n if isinstance(n, str) else lit(n)["expr"]["Literal"]["Value"]
    return {"name": ident("f", c, n, tipo), "field": campo(c), "type": "Advanced", "howCreated": "User", "filter": {
        "Version": 2, "From": [{"Name": a, "Entity": tabla, "Type": 0}],
        "Where": [{"Condition": {"Comparison": {"ComparisonKind": tipo, "Left": e, "Right": {"Literal": {"Value": valor}}}}}]}}


def f_top(c, medida, n):
    tabla, col = c[:-1].split("[", 1)
    c_t = {"Column": {"Expression": {"SourceRef": {"Source": "t"}}, "Property": col}}
    return {"name": ident("top", c, medida, n), "field": campo(c), "type": "TopN", "howCreated": "User", "filter": {
        "Version": 2,
        "From": [{"Name": "s", "Type": 2, "Expression": {"Subquery": {"Query": {
            "Version": 2, "From": [{"Name": "t", "Entity": tabla, "Type": 0}, {"Name": "m", "Entity": "Medidas", "Type": 0}],
            "Select": [{**c_t, "Name": "field"}],
            "OrderBy": [{"Direction": 2, "Expression": {"Measure": {"Expression": {"SourceRef": {"Source": "m"}}, "Property": medida}}}],
            "Top": n}}}}, {"Name": "t", "Entity": tabla, "Type": 0}],
        "Where": [{"Condition": {"In": {"Expressions": [c_t], "Table": {"SourceRef": {"Source": "s"}}}}}]}}


class Pagina:
    def __init__(self, nombre, titulo, detalle, fuente):
        self.nombre, self.titulo, self.detalle, self.fuente = nombre, titulo, detalle, fuente
        self.id = ident("pagina", nombre)
        self.visuales, self.sin_filtrar = [], []
        self.leyendas = {}      # {mapa: texto con su leyenda}, para que vayan juntos en el teléfono

    def poner(self, clave, tipo, x, y, w, h, roles=None, objetos=None, marco=None, filtros=None, orden=None, extra=None):
        vid = ident(self.nombre, clave)
        v = {"visualType": tipo}
        if roles:
            v["query"] = {"queryState": {r: {"projections": ps} for r, ps in roles.items()}}
            if orden:
                v["query"]["sortDefinition"] = {"sort": [{"field": campo(orden[0]), "direction": orden[1]}], "isDefaultSort": False}
        if objetos:
            v["objects"] = objetos
        if marco:
            v["visualContainerObjects"] = marco
        v["drillFilterOtherVisuals"] = True
        v.update(extra or {})
        n = len(self.visuales)
        d = {"$schema": f"{ESQ}/visualContainer/2.0.0/schema.json", "name": vid,
             "position": {"x": x, "y": y, "z": n * 100, "height": h, "width": w, "tabOrder": n * 100}, "visual": v}
        if filtros:
            d["filterConfig"] = {"filters": filtros}
        # Un clic en una gráfica o tabla nunca recorta las listas de los filtros: quedarían vacías mientras dura la selección.
        lista = tipo == "slicer"
        for otro in self.visuales if roles else ():
            if (otro["visual"]["visualType"] == "slicer") != lista and "query" in otro["visual"]:
                self.sin_filtrar.append((otro["name"], vid) if lista else (vid, otro["name"]))
        self.visuales.append(d)
        return vid

    # ---- piezas con el estilo de Alpa -------------------------------------------------------------------------------
    def _marco(self, titulo=None, alt=None, sub=None, **titulo_props):
        m = {}
        if titulo:
            t = {"expr": campo(titulo)} if titulo in MEDIDAS else titulo
            m["title"] = [props(show=True, text=t, **titulo_props)]
        if sub:
            m["subTitle"] = [props(show=True, text={"expr": campo(sub)} if sub in MEDIDAS else sub)]
        if alt:
            m["general"] = [props(altText=alt)]
        return m

    def texto(self, clave, x, y, w, h, parrafos, alineado="left"):
        ps = [{"textRuns": [{"value": t, "textStyle": {k: v for k, v in e.items()}} for t, e in p], "horizontalTextAlignment": alineado} for p in parrafos]
        return self.poner(clave, "textbox", x, y, w, h, objetos={"general": [{"properties": {"paragraphs": ps}}]},
                          marco={"background": [props(show=False)], "border": [props(show=False)], "visualHeader": [props(show=False)],
                                 "padding": [props(top=0, bottom=0, left=0, right=0)]})

    def base(self):
        """Riel de navegación, título y pie: iguales en todas las páginas."""
        sin = {"background": [props(show=False)], "border": [props(show=False)], "visualHeader": [props(show=False)]}
        self.poner("riel", "shape", 0, 0, 160, 720, objetos={
            "shape": [props(tileShape="rectangle")], "fill": [props(show=True), props("default", fillColor=OSCURO, transparency=0.0)],
            "outline": [props(show=False)]}, marco=sin)
        self.texto("marca", 16, 16, 136, 52, [[("Alpa", {"fontSize": "20pt", "fontWeight": "bold", "color": BLANCO, "fontFamily": "Segoe UI Semibold"})],
                                              [("AgroIA Colombia", {"fontSize": "9pt", "color": "#cfe3d7"})]])
        self.poner("menu", "pageNavigator", 8, 80, 144, 572, objetos={
            "shape": [props(tileShape="rectangleRounded", roundEdge=8)],
            "layout": [props(orientation=1, cellPadding=4)],
            "fill": [props(show=True), props("default", fillColor=OSCURO, transparency=0.0), props("hover", fillColor="#1f5f3f", transparency=0.0),
                     props("selected", fillColor=BLANCO, transparency=0.0)],
            "text": [props(show=True), *[props(s, fontColor=c, fontSize=10.0, horizontalAlignment="left", leftMargin=10, bold=s == "selected")
                                         for s, c in (("default", "#e8f2ec"), ("hover", BLANCO), ("press", BLANCO), ("selected", OSCURO))]],
            "outline": [props(show=False)], "accentBar": [props(show=False)]}, marco={**sin, "general": [props(altText="Páginas del informe")]})
        self.texto("web", 16, 672, 136, 36, [[("alpa-colombia.vercel.app", {"fontSize": "8pt", "color": "#cfe3d7"})]])
        self.texto("titulo", X, 4, 760, 55, [[(self.titulo, {"fontSize": "17pt", "fontWeight": "bold", "color": TINTA, "fontFamily": "Segoe UI Semibold"})],
                                              [(self.detalle, {"fontSize": "10pt", "color": GRIS})]])
        self.texto("pie", X, 698, ANCHO, 18, [[("Fuente: " + self.fuente, {"fontSize": "8pt", "color": GRIS})]])

    def filtro(self, clave, col, x, y, w, etiqueta, defecto=None, unico=False, obligatorio=False, buscar=True, grupo=None, filtros=None,
               descendente=False):
        g = {}
        if buscar:
            g["selfFilterEnabled"] = lit(True)
        if defecto is not None:
            g["filter"] = {"filter": en(col, defecto if isinstance(defecto, list) else [defecto])}
        o = {"data": [props(mode="Dropdown")], "header": [props(show=True, text=etiqueta)],
             "selection": [props(singleSelect=unico, strictSingleSelect=obligatorio, selectAllCheckboxEnabled=not unico)]}
        if g:
            o["general"] = [{"properties": g}]
        extra = {"syncGroup": {"groupName": grupo, "fieldChanges": True, "filterChanges": True}} if grupo else None
        return self.poner(clave, "slicer", x, y, w, 60, {"Values": [proy(col, activo=True)]}, o,
                          {"general": [props(altText=f"Filtro: {etiqueta}")]}, filtros,
                          orden=(col, "Descending") if descendente else None, extra=extra)

    def cifra(self, clave, medida, x, y, w, etiqueta, h=74, tono=VERDE, tamano=20.0, unidades=1.0, decimales=None):
        v = dict(fontSize=tamano, labelDisplayUnits=unidades)
        if decimales is not None:
            v["labelPrecision"] = decimales
        return self.poner(clave, "cardVisual", x, y, w, h, {"Data": [proy(medida, etiqueta)]}, {
            "value": [props("default", **v)],
            "accentBar": [props("default", show=True, color=tono, width=3)],
            **({"label": [props("default", textWrap=True)]} if len(etiqueta) > 26 else {})},
            {"general": [props(altText=etiqueta)]})

    def no_filtra(self, origen, *destinos):
        pares = [(ident(self.nombre, origen), ident(self.nombre, d)) for d in destinos]
        self.sin_filtrar += [p for p in pares if p not in self.sin_filtrar]

    def solo_se_resalta(self, *origenes, salvo=()):
        """Un clic en estos objetos no cambia los demás: evita filtros cruzados que dejan la página vacía. Se llama al final de la página."""
        exentos = {ident(self.nombre, s) for s in salvo}
        for o in origenes:
            a = ident(self.nombre, o)
            assert any(v["name"] == a for v in self.visuales), o
            self.sin_filtrar += [(a, v["name"]) for v in self.visuales if v["visual"]["visualType"] not in ("textbox", "shape", "pageNavigator")
                                 and v["name"] != a and v["name"] not in exentos and (a, v["name"]) not in self.sin_filtrar]

    def telefono(self):
        """
        Posición de cada objeto en el diseño para teléfono: título, filtros, cifras de a dos y un gráfico por fila. El riel y el menú
        no van: la aplicación de Power BI trae su propio menú de páginas.
        """
        ancho, medio = ANCHO_TELEFONO - 2 * BORDE, (ANCHO_TELEFONO - 3 * BORDE) / 2
        de_tipo = {v["name"]: v["visual"]["visualType"] for v in self.visuales}
        filtros = [n for n, t in de_tipo.items() if t == "slicer"]
        tarjetas = [n for n, t in de_tipo.items() if t == "cardVisual"]
        graficos = [n for n, t in de_tipo.items() if t not in ("slicer", "cardVisual", "textbox", "shape", "pageNavigator")]
        lugar, y = {ident(self.nombre, "titulo"): (BORDE, BORDE, ancho, 92)}, 92 + 2 * BORDE

        def de_a_dos(nombres, alto):
            nonlocal y
            for i, n in enumerate(nombres):
                solo = i == len(nombres) - 1 and i % 2 == 0      # el último, si queda sin pareja, ocupa todo el ancho
                lugar[n] = (BORDE + (i % 2) * (medio + BORDE), y, ancho if solo else medio, alto)
                if i % 2 or solo:
                    y += alto + BORDE

        de_a_dos(filtros, 60)
        de_a_dos(tarjetas, 84)
        for n in graficos:
            alto = 340 if de_tipo[n] in ("shapeMap", "tableEx") else 270
            lugar[n] = (BORDE, y, ancho, alto)
            if leyenda := self.leyendas.get(n):
                lugar[leyenda] = (BORDE + 10, y + alto - 36, ancho - 20, 34)
            y += alto + BORDE
        lugar[ident(self.nombre, "pie")] = (BORDE, y, ancho, 44)
        return {n: {"$schema": f"{ESQ}/visualContainerMobileState/2.0.0/schema.json",
                    "position": {"x": round(x, 1), "y": round(arriba, 1), "z": i * 100, "height": alto, "width": round(w, 1), "tabOrder": i * 100}}
                for i, (n, (x, arriba, w, alto)) in enumerate(lugar.items())}

    def json(self):
        d = {"$schema": f"{ESQ}/page/2.0.0/schema.json", "name": self.id, "displayName": self.nombre, "displayOption": "FitToPage",
             "height": 720, "width": 1280,
             "objects": {"background": [props(color=PAPEL, transparency=0.0)], "outspace": [props(color=PAPEL, transparency=0.0)]}}
        if self.sin_filtrar:
            d["visualInteractions"] = [{"source": a, "target": b, "type": "NoFilter"} for a, b in self.sin_filtrar]
        return d


def tema():
    """Todo el formato repetido vive aquí y no en cada visual."""
    def c(h):
        return {"solid": {"color": h}}
    eje = dict(fontSize=9, fontFamily="Segoe UI", labelColor=c(GRIS), showAxisTitle=False)
    leyenda = [dict(show=True, position="Top", fontSize=9, labelColor=c(TINTA), showTitle=False)]
    ejes = {"categoryAxis": [dict(eje, gridlineShow=False)], "valueAxis": [dict(eje, gridlineShow=True, gridlineColor=c(LINEA), gridlineStyle="solid", gridlineThickness=1)],
            "legend": leyenda}
    linea = {**ejes, "lineStyles": [dict(strokeWidth=2, showMarker=False)]}
    sin_marco = {"background": [dict(show=False)], "border": [dict(show=False)], "visualHeader": [dict(show=False)], "dropShadow": [dict(show=False)]}
    return {
        "name": "Alpa", "dataColors": [VERDE, AMBAR, AZUL, VIOLETA, "#5b9b77", "#e8a95b", "#7aa9d4", "#c583ab"],
        "foreground": TINTA, "foregroundNeutralSecondary": GRIS, "foregroundNeutralTertiary": CLARO, "background": BLANCO, "backgroundLight": "#f3f4f6",
        "backgroundNeutral": LINEA, "tableAccent": VERDE, "good": VERDE, "neutral": AMBAR, "bad": "#b42318", "maximum": VERDE, "center": "#e5e7eb",
        "minimum": AMBAR, "null": "#d9dce1", "hyperlink": "#1e4d7b",
        "textClasses": {"callout": dict(fontSize=20, fontFace="Segoe UI Semibold", color=TINTA), "title": dict(fontSize=11, fontFace="Segoe UI Semibold", color=TINTA),
                        "header": dict(fontSize=10, fontFace="Segoe UI Semibold", color=TINTA), "label": dict(fontSize=9, fontFace="Segoe UI", color=TINTA)},
        "visualStyles": {
            "*": {"*": {
                "background": [dict(show=True, color=c(BLANCO), transparency=0)],
                "border": [dict(show=True, color=c(LINEA), radius=8, width=1)],
                "dropShadow": [dict(show=False)],
                "padding": [dict(top=8, bottom=8, left=10, right=10)],
                "title": [dict(show=False, fontSize=11, fontFamily=SEMI, fontColor=c(TINTA), titleWrap=True, alignment="left")],
                "subTitle": [dict(fontSize=9, fontColor=c(GRIS), titleWrap=True)],
                "visualHeader": [dict(show=True, background=c(BLANCO), foreground=c(GRIS), border=c(BLANCO), showVisualInformationButton=True, showPinButton=False,
                                      showSmartNarrativeButton=False, showFilterRestatementButton=False)],
                "visualTooltip": [dict(show=True, titleFontColor=c(GRIS), valueFontColor=c(TINTA), background=c(BLANCO), fontSize=10)]}},
            "page": {"*": {"background": [dict(color=c(PAPEL), transparency=0)], "outspace": [dict(color=c(PAPEL), transparency=0)]}},
            "textbox": {"*": sin_marco}, "shape": {"*": sin_marco}, "pageNavigator": {"*": sin_marco}, "actionButton": {"*": sin_marco},
            "slicer": {"*": {
                "header": [dict(show=True, fontColor=c(GRIS), textSize=9, background=c(BLANCO), outline="None")],
                "items": [dict(fontColor=c(TINTA), textSize=10, background=c(BLANCO), outline="None", padding=4)],
                "padding": [dict(top=4, bottom=2, left=8, right=8)], "visualHeader": [dict(show=False)]}},
            "cardVisual": {"*": {
                "layout": [{"$id": "default", "backgroundShow": False, "paddingUniform": 4, "paddingIndividual": False}],
                "outline": [{"$id": "default", "show": False}],
                "value": [{"$id": "default", "fontFamily": SEMI, "fontColor": c(TINTA), "horizontalAlignment": "left"}],
                "label": [{"$id": "default", "position": "aboveValue", "fontColor": c(GRIS), "fontSize": 9, "horizontalAlignment": "left"}],
                "padding": [dict(top=4, bottom=4, left=6, right=6)], "visualHeader": [dict(show=False)]}},
            "lineChart": {"*": linea}, "areaChart": {"*": linea}, "clusteredColumnChart": {"*": ejes}, "clusteredBarChart": {"*": ejes},
            "barChart": {"*": ejes}, "columnChart": {"*": ejes}, "lineClusteredColumnComboChart": {"*": linea}, "hundredPercentStackedBarChart": {"*": ejes},
            "scatterChart": {"*": {**ejes, "bubbles": [dict(bubbleSize=-20)]}},
            "tableEx": {"*": {
                "grid": [dict(gridVertical=False, gridHorizontal=True, gridHorizontalColor=c(LINEA), gridHorizontalWeight=1, rowPadding=3, outlineColor=c(LINEA), outlineWeight=1)],
                "columnHeaders": [dict(fontFamily=SEMI, fontSize=9, fontColor=c(GRIS), backColor=c(BLANCO), wordWrap=True, outline="BottomOnly")],
                "values": [dict(fontSize=9, fontColorPrimary=c(TINTA), fontColorSecondary=c(TINTA), backColorPrimary=c(BLANCO), backColorSecondary=c(BLANCO), wordWrap=False)],
                "total": [dict(totals=False)]}},
            "shapeMap": {"*": {"legend": [dict(show=False)]}},
        },
    }


def escribir_json(ruta, d):
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
