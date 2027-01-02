"""El diccionario de datos describe exactamente las tablas, columnas y vistas que existen en la base."""
import re
from pathlib import Path

from sqlalchemy import text

DICCIONARIO = Path(__file__).parents[1] / "docs" / "diccionario_datos.md"
CONTROL = {"schema_migrations", "schema_repetibles"}        # el diccionario remite a docs/alpa/base-de-datos.md


def _documentado() -> dict[str, set[str]]:
    tablas = {}
    for seccion in re.split(r"^### ", DICCIONARIO.read_text(encoding="utf-8"), flags=re.M)[1:]:
        nombre = re.match(r"`(\w+)`", seccion)
        if nombre:
            columnas = re.search(r"^\| Columna \|.*\n\|[-| :]+\n((?:\|.*\n?)+)", seccion, flags=re.M)
            tablas[nombre[1]] = {c for fila in columnas[1].splitlines() for c in re.findall(r"`(\w+)`", fila.split("|")[1])}
    return tablas


def test_describe_todas_las_tablas_y_columnas(bd):
    with bd.connect() as conn:
        filas = conn.execute(text("""
            SELECT c.table_name, c.column_name FROM information_schema.columns c
            JOIN information_schema.tables t USING (table_schema, table_name)
            WHERE table_schema = 'public' AND t.table_type = 'BASE TABLE'""")).all()
    reales = {}
    for tabla, columna in filas:
        if tabla not in CONTROL:
            reales.setdefault(tabla, set()).add(columna)
    documentado = _documentado()
    assert documentado.keys() == reales.keys()
    assert documentado == reales


def test_describe_todas_las_vistas(bd):
    with bd.connect() as conn:
        reales = set(conn.execute(text("SELECT viewname FROM pg_views WHERE schemaname = 'public'")).scalars())
    vistas = DICCIONARIO.read_text(encoding="utf-8").split("## Vistas SQL")[1]
    assert set(re.findall(r"^\| `(v_\w+)`", vistas, flags=re.M)) == reales
