"""Consulta cada objeto del informe como lo hace Power BI: comprueba que traiga datos y cuánto tarda.

    python -m powerbi.medir                # con el informe abierto y actualizado en Power BI Desktop (Windows)
    python -m powerbi.medir --limite 5     # segundos que puede tardar un objeto; por defecto, 3

Usa los valores con los que abre cada página. Termina con código 1 si un objeto falla, sale vacío o pasa del límite.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

from .informe import PAGINAS

SIN_DATOS = {"textbox", "shape", "pageNavigator", "actionButton"}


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


def consulta(pagina, visual: dict) -> str | None:
    """Consulta en DAX que cuenta las filas del objeto, con los filtros que tiene la página al abrir."""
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
        general = otro["visual"].get("objects", {}).get("general", [{}])[0].get("properties", {})
        if otro is not visual and otro["visual"]["visualType"] == "slicer" and "filter" in general and (otro["name"], visual["name"]) not in pagina.sin_filtrar:
            antes += filtros(general["filter"]["filter"], columnas)[0]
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
    tabla = f"SUMMARIZECOLUMNS ( {', '.join(partes)} )"
    for c in despues:
        if isinstance(c, str):
            m = c[: c.index("]") + 1]
            tabla = f"FILTER ( {tabla}, {c.replace(m, f'[{nombres[m]}]', 1)} )"
        else:
            tabla = f"TOPN ( {c[1]}, {tabla}, {f'[{nombres[c[3]]}]' if c[3] in nombres else c[3]}, DESC )"
    return f'EVALUATE ROW ( "n", COUNTROWS ( {tabla} ) )'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limite", type=float, default=3, help="segundos que puede tardar un objeto")
    limite = ap.parse_args().limite
    lote = []
    for hacer in PAGINAS:
        p = hacer()
        for v in p.visuales:
            if q := consulta(p, v):
                alt = v["visual"].get("visualContainerObjects", {}).get("general", [{"properties": {}}])[0]["properties"].get("altText", {})
                nombre = alt.get("expr", {}).get("Literal", {}).get("Value", v["visual"]["visualType"]).strip("'")
                lote.append({"pagina": p.nombre, "objeto": nombre, "consulta": q})
    ps = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(Path(__file__).with_name("consultar.ps1")), "-Lote", "-Json"]
    r = subprocess.run(ps, input=json.dumps([x["consulta"] for x in lote]).encode(), capture_output=True)
    if r.returncode:
        raise SystemExit((r.stdout + r.stderr).decode("utf-8", "replace"))
    malos = 0
    for x, y in sorted(zip(lote, json.loads(r.stdout.decode("utf-8-sig"))), key=lambda t: -t[1]["ms"]):
        problema = y["error"] or ("sin datos" if not y["n"] else "lento" if y["ms"] > limite * 1000 else "")
        malos += bool(problema)
        print(f"{'MAL ' if problema else 'bien'} {y['ms'] / 1000:6.2f} s {y['n'] or 0:>7} filas  {x['pagina']}: {x['objeto']}  {problema}")
    print(f"\n{malos} problemas en {len(lote)} objetos")
    return 1 if malos else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
