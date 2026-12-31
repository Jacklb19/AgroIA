"""Consulta cada objeto del informe como lo hace Power BI: comprueba que traiga datos y cuánto tarda.

    python -m powerbi.medir                # con el informe abierto y actualizado en Power BI Desktop (Windows)
    python -m powerbi.medir --limite 5     # segundos que puede tardar un objeto; por defecto, 3
    python -m powerbi.medir --telefono     # lo mismo con las páginas verticales de AlpaTelefono
    python -m powerbi.medir --listas 30    # elige 30 valores de cada filtro y revisa que las demás listas no queden vacías

Usa los valores con los que abre cada página y, además, los filtros y clics de COMBINACIONES. Termina con código 1 si un objeto
falla, sale vacío o pasa del límite.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

from .informe import PAGINAS, paginas_verticales
from .piezas import ident

SIN_DATOS = {"textbox", "shape", "pageNavigator", "actionButton"}

# Lo que alguien haría en el informe: (página, filtros elegidos, objeto en el que se hace clic, qué queda filtrado con el clic,
# objetos que con razón quedan vacíos).
COMBINACIONES = [
    ("Resumen", {"Municipio[Departamento]": "Antioquia"}, None, {}, {"revisar"}),
    ("Resumen", {}, "revisar", {"Municipio[Lugar]": "Florencia, Cauca", "Cultivo[Cultivo]": "Maíz", "Calendario[Año]": 2027}, set()),
    ("Resumen", {}, "sequia", {"Calendario[Inicio de mes]": "DATE ( 2016, 1, 1 )"}, set()),
    ("Pronóstico", {"Municipio[Lugar]": "Florencia, Cauca"}, None, {}, set()),
    ("Producción", {"Calendario[Año]": 2019, "Cultivo[Cultivo]": "Papa"}, None, {}, {"k2"}),  # 2019 es el primer año: no hay con qué comparar
    ("Producción", {}, "historia", {"Calendario[Año]": 2020}, set()),
    ("Clima y sequía", {"Calendario[Año]": 2025, "Calendario[Mes]": "dic"}, None, {}, set()),
    ("Clima y sequía", {"Calendario[Mes]": "abr"}, None, {}, set()),
    ("Clima y sequía", {"Calendario[Año]": 2010, "Municipio[Lugar]": "Espinal, Tolima"}, "oni", {"Calendario[Inicio de mes]": "DATE ( 2020, 1, 1 )"}, set()),
    ("Precios diarios", {"Producto[Producto]": "Papa criolla", "Periodo[Periodo]": "Último año"}, None, {}, set()),
    ("Mercado", {"Calendario[Año]": 2023}, None, {}, set()),
    ("Mercado", {"Mercado[Mercado]": "Bogotá, D.C., Corabastos"}, None, {}, {"k1", "k3", "k4", "precio"}),  # no publica maíz amarillo: el texto lo dice
    ("Pronóstico", {}, "historia", {"Calendario[Año]": 2021}, set()),
    ("Insumos", {"Insumo[Insumo]": "Jornal agrícola, sin alimentación"}, None, {}, set()),
    ("Mercado", {"Calendario[Año]": 2025}, None, {}, set()),
    ("Insumos", {"Precio de insumo[Departamento]": "Tolima"}, None, {}, set()),
    ("Suelo y censo", {"Municipio[Departamento]": "Tolima"}, "uso", {"Censo[Uso del suelo]": "Bosques"}, set()),
    ("Calidad del modelo", {"Cultivo[Cultivo]": "Papa", "Calendario[Año]": 2023}, None, {}, set()),
    ("Ficha del municipio", {}, "lluvia", {"Calendario[Inicio de mes]": "DATE ( 2025, 3, 1 )"}, set()),
]


def valor(literal: str) -> str:
    """Literal del archivo del informe → DAX: 'texto', 2025L, 1.5D."""
    if literal.startswith("'"):
        return '"' + literal[1:-1].replace("''", "'").replace('"', '""') + '"'
    return literal.rstrip("LD")


def campo(e: dict, tablas: dict | None = None) -> tuple[str, str]:
    """('columna' o 'medida', referencia en DAX)."""
    tipo = "Measure" if "Measure" in e else "Column"
    origen = e[tipo]["Expression"]["SourceRef"]
    if tipo == "Measure":
        return "medida", f"[{e[tipo]['Property']}]"
    tabla = origen.get("Entity") or tablas[origen["Source"]]
    return "columna", f"'{tabla}'[{e[tipo]['Property']}]"


def filtros(f: dict, columnas: list[str]) -> tuple[list[str], list[str]]:
    """(filtros de columnas, condiciones sobre medidas) de un filtro del informe."""
    tablas = {x["Name"]: x.get("Entity") for x in f["From"]}
    antes, despues = [], []
    for w in f["Where"]:
        c = w["Condition"]
        if "Comparison" in c:
            op = {0: "=", 1: ">", 2: ">=", 3: "<", 4: "<="}[c["Comparison"]["ComparisonKind"]]
            tipo, ref = campo(c["Comparison"]["Left"], tablas)
            v = valor(c["Comparison"]["Right"]["Literal"]["Value"])
            if tipo == "medida":
                despues.append(f"{ref} {op} {v}")
            else:
                antes.append(f"FILTER ( ALL ( {ref} ), {ref} {op} {v} )")
        elif "Values" in c["In"]:
            _, ref = campo(c["In"]["Expressions"][0], tablas)
            antes.append("TREATAS ( { " + ", ".join(valor(v[0]["Literal"]["Value"]) for v in c["In"]["Values"]) + f" }}, {ref} )")
        else:      # los N primeros
            q = next(x for x in f["From"] if x.get("Type") == 2)["Expression"]["Subquery"]["Query"]
            _, ref = campo(c["In"]["Expressions"][0], tablas)
            _, orden = campo(q["OrderBy"][0]["Expression"])
            despues.append(("TOP", q["Top"], ref, orden))
    return antes, despues


def igual_a(col: str, valor_dax) -> str:
    tabla, c = col[:-1].split("[", 1)
    texto = f'"{valor_dax}"' if isinstance(valor_dax, str) and not valor_dax.startswith("DATE") else valor_dax
    return f"TREATAS ( {{ {texto} }}, '{tabla}'[{c}] )"


def consulta(pagina, visual: dict, elegidos: dict | None = None, origen: str | None = None, clic: dict | None = None) -> str | None:
    """Consulta en DAX que cuenta las filas del objeto. Sin `elegidos` ni `clic` usa los filtros que tiene la página al abrir."""
    elegidos = elegidos or {}
    v = visual["visual"]
    if v["visualType"] in SIN_DATOS:
        return None
    columnas, medidas = [], []
    for proyecciones in v["query"]["queryState"].values():
        for p in proyecciones["projections"]:
            tipo, ref = campo(p["field"])
            lista = medidas if tipo == "medida" else columnas
            if ref not in lista:
                lista.append(ref)
    antes, despues = [], []
    for otro in pagina.visuales:
        if otro is visual or otro["visual"]["visualType"] != "slicer" or (otro["name"], visual["name"]) in pagina.sin_filtrar:
            continue
        general = otro["visual"].get("objects", {}).get("general", [{}])[0].get("properties", {})
        col = otro["visual"]["query"]["queryState"]["Values"]["projections"][0]["queryRef"].replace(".", "[", 1) + "]"
        if col in elegidos:
            antes.append(igual_a(col, elegidos[col]))
        elif "filter" in general:
            antes += filtros(general["filter"]["filter"], columnas)[0]
    if clic and visual["name"] != ident(pagina.etiqueta, origen) and (ident(pagina.etiqueta, origen), visual["name"]) not in pagina.sin_filtrar:
        antes += [igual_a(c, x) for c, x in clic.items()]
    for f in visual.get("filterConfig", {}).get("filters", []):
        a, d = filtros(f["filter"], columnas)
        antes, despues = antes + a, despues + d
    extra = [c[: c.index("]") + 1] for c in despues if isinstance(c, str)]
    todas = medidas + [m for m in extra if m not in medidas]
    nombres = {m: f"m{i}" for i, m in enumerate(todas)}
    partes = [*columnas, *antes, *(f'"{n}", {m}' for m, n in nombres.items())]
    if not columnas:      # tarjetas: una fila con cada medida
        tabla = f"CALCULATETABLE ( ROW ( {', '.join(f'{chr(34)}{n}{chr(34)}, {m}' for m, n in nombres.items())} ){''.join(', ' + a for a in antes)} )"
        return f"EVALUATE ROW ( \"n\", COUNTROWS ( FILTER ( {tabla}, NOT ISBLANK ( [m0] ) ) ) )"
    origenes = {c.split("[")[0] for c in columnas}
    if todas or len(origenes) > 1:
        tabla = f"SUMMARIZECOLUMNS ( {', '.join(partes)} )"
    else:  # sin medidas, SUMMARIZECOLUMNS no aplica los filtros de otras tablas; Power BI sí
        tabla = f"CALCULATETABLE ( SUMMARIZE ( {', '.join([*origenes, *columnas])} ){''.join(', ' + a for a in antes)} )"
    for c in despues:
        if isinstance(c, str):
            m = c[: c.index("]") + 1]
            tabla = f"FILTER ( {tabla}, {c.replace(m, f'[{nombres[m]}]', 1)} )"
        else:
            tabla = f"TOPN ( {c[1]}, {tabla}, {f'[{nombres[c[3]]}]' if c[3] in nombres else c[3]}, DESC )"
    return f'EVALUATE ROW ( "n", COUNTROWS ( {tabla} ) )'


def ejecutar(consultas: list[str]) -> list[dict]:
    ps = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(Path(__file__).with_name("consultar.ps1")), "-Lote", "-Json"]
    r = subprocess.run(ps, input=json.dumps(consultas).encode(), capture_output=True)
    if r.returncode:
        raise SystemExit((r.stdout + r.stderr).decode("utf-8", "replace"))
    return json.loads(r.stdout.decode("utf-8-sig"))


def listas_vacias(por_lista: int) -> int:
    """Elige hasta `por_lista` valores de cada filtro y revisa que las demás listas de su página conserven algo que elegir."""
    def columna(v):
        return v["visual"]["query"]["queryState"]["Values"]["projections"][0]["queryRef"].replace(".", "[", 1) + "]"

    filtros_de = [(p, v) for p in (hacer() for hacer in PAGINAS) for v in p.visuales if v["visual"]["visualType"] == "slicer"]
    consultas = []
    for p, v in filtros_de:
        filas = consulta(p, v).removeprefix('EVALUATE ROW ( "n", COUNTROWS ( ').removesuffix(" ) )")
        col = "'" + columna(v).replace("[", "'[")
        consultas.append(f'EVALUATE ROW ( "n", CONCATENATEX ( {filas}, {col}, "|", {col} ) )')
    casos = []
    for (p, v), r in zip(filtros_de, ejecutar(consultas)):
        valores = [int(x) if x.isdigit() else x for x in str(r["n"]).split("|")]
        for x in valores[:: max(1, len(valores) // por_lista)]:
            casos += [(p.nombre, columna(v), x, columna(o), consulta(p, o, {columna(v): x})) for q, o in filtros_de if q is p and o is not v]
    malos = 0
    for (pagina, elegido, x, lista, _), r in zip(casos, ejecutar([c[-1] for c in casos])):
        if r["error"] or not r["n"]:
            malos += 1
            print(f"MAL  {pagina}: con {elegido} = {x}, {lista} queda vacía {r['error'] or ''}")
    print(f"{malos} listas vacías en {len(casos)} combinaciones")
    return malos


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limite", type=float, default=3, help="segundos que puede tardar un objeto")
    ap.add_argument("--listas", type=int, metavar="N", help="solo prueba N valores de cada filtro y avisa si otra lista de la página queda vacía")
    ap.add_argument("--telefono", action="store_true", help="mide las páginas del informe para teléfono")
    a = ap.parse_args()
    if a.listas:
        return 1 if listas_vacias(a.listas) else 0
    limite = a.limite
    lote, paginas = [], {p.etiqueta: p for p in (paginas_verticales() if a.telefono else [hacer() for hacer in PAGINAS])}
    for nombre, elegidos, origen, clic, vacios in [(n, {}, None, {}, set()) for n in paginas] + COMBINACIONES:
        p = paginas[nombre]
        caso = ", ".join([str(v) for v in elegidos.values()] + ([f"clic en {origen}"] if origen else []))
        for v in p.visuales:
            if (q := consulta(p, v, elegidos, origen, clic)) and v["name"] not in {ident(nombre, x) for x in vacios}:
                alt = v["visual"].get("visualContainerObjects", {}).get("general", [{"properties": {}}])[0]["properties"].get("altText", {})
                objeto = alt.get("expr", {}).get("Literal", {}).get("Value", v["visual"]["visualType"]).strip("'")
                lote.append({"pagina": nombre + (f" ({caso})" if caso else ""), "objeto": objeto, "consulta": q})
    malos = 0
    for x, y in sorted(zip(lote, ejecutar([x["consulta"] for x in lote])), key=lambda t: -t[1]["ms"]):
        problema = y["error"] or ("sin datos" if not y["n"] else "lento" if y["ms"] > limite * 1000 else "")
        malos += bool(problema)
        print(f"{'MAL ' if problema else 'bien'} {y['ms'] / 1000:6.2f} s {y['n'] or 0:>7} filas  {x['pagina']}: {x['objeto']}  {problema}")
    print(f"\n{malos} problemas en {len(lote)} objetos")
    return 1 if malos else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
