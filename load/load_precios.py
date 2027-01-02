"""
Carga de los precios diarios en fact_precio_diario, con los mercados de dim_central_abastos.

Aquí no se reemplaza la tabla, como en load_facts.py: son 700.000 filas y cada día cambian unas 400. Se insertan las nuevas,
se corrigen las que el DANE cambió y las demás no se tocan.
"""
import logging
from datetime import date

import pandas as pd
from psycopg2.extras import execute_values
from sqlalchemy import text

from clean.clean_precios import CIUDAD, cultivo_de
from utils.texto import clave

from .db import _filas, upsert
from .fuentes import anotar
from .load_dimensions import load_dim_central_abastos
from .load_facts import _unir

logger = logging.getLogger(__name__)

LOTE = 5000
# Lo del servicio web gana siempre: trae mínimo y máximo, y el boletín no.
INSERTAR = """
INSERT INTO fact_precio_diario AS f (id_central, id_producto, fecha, precio_min_kg, precio_max_kg, precio_prom_kg, fuente)
VALUES %s
ON CONFLICT (id_producto, id_central, fecha) DO UPDATE SET
    precio_min_kg = EXCLUDED.precio_min_kg, precio_max_kg = EXCLUDED.precio_max_kg, precio_prom_kg = EXCLUDED.precio_prom_kg,
    fuente = EXCLUDED.fuente, ingested_at = NOW()
WHERE (EXCLUDED.fuente = 'soap' OR f.fuente = 'excel')
  AND (f.precio_min_kg, f.precio_max_kg, f.precio_prom_kg, f.fuente)
      IS DISTINCT FROM (EXCLUDED.precio_min_kg, EXCLUDED.precio_max_kg, EXCLUDED.precio_prom_kg, EXCLUDED.fuente)
RETURNING 1
"""


# Lo que hay en la tabla, para el catálogo. La huella se calcula por días: así no hace falta traer ni juntar todas las filas.
RESUMEN = """
WITH dias AS (
    SELECT f.fecha, COUNT(*) AS filas, COUNT(p.grupo) AS grupo, COUNT(c.id_municipio) AS municipio, COUNT(f.precio_min_kg) AS minimo,
           COUNT(f.precio_max_kg) AS maximo, MAX(f.ingested_at) AS llegada,
           sha256(convert_to(string_agg(ROW(p.nombre_normalizado, c.nombre_central, f.precio_min_kg, f.precio_max_kg, f.precio_prom_kg)::text,
                                        E'\\n' ORDER BY p.nombre_normalizado COLLATE "C", c.nombre_central COLLATE "C"), 'UTF8')) AS huella
    FROM fact_precio_diario f JOIN dim_producto_precio p USING (id_producto) JOIN dim_central_abastos c USING (id_central)
    GROUP BY f.fecha)
SELECT SUM(filas)::int AS filas, MIN(fecha) AS desde, MAX(fecha) AS hasta, (MAX(llegada) AT TIME ZONE 'America/Bogota')::date AS llegada,
       SUM(grupo)::int AS grupo, SUM(municipio)::int AS id_municipio, SUM(minimo)::int AS precio_min, SUM(maximo)::int AS precio_max,
       encode(sha256(string_agg(huella, ''::bytea ORDER BY fecha)), 'hex') AS sha256
FROM dias
"""


def cargar_dimensiones(engine, precios: pd.DataFrame):
    """Mercados y productos del servicio web. Un producto que ya tiene precio mensual se llama igual en las dos tablas."""
    mercados = precios.drop_duplicates("mercado", keep="last")
    load_dim_central_abastos(engine, pd.DataFrame({
        "nombre_central": mercados["mercado"], "ciudad": [CIUDAD.match(m)["ciudad"] for m in mercados["mercado"]],
        "id_municipio": mercados["id_municipio"]}))

    mensuales = pd.read_sql("SELECT nombre_producto FROM dim_producto_mayorista", engine)["nombre_producto"]
    nombres = {clave(n): n for n in mensuales}
    cultivos = pd.read_sql("SELECT nombre_cultivo, id_cultivo FROM dim_cultivo", engine).set_index("nombre_cultivo")["id_cultivo"]
    df = precios[["producto", "grupo"]].drop_duplicates("producto", keep="last")
    normalizado = df["producto"].map(clave)
    upsert(engine, "dim_producto_precio", pd.DataFrame({
        "nombre": normalizado.map(nombres).fillna(df["producto"]), "nombre_normalizado": normalizado, "grupo": df["grupo"],
        "id_cultivo": df["producto"].map(cultivo_de).map(cultivos).astype("Int64")}), ["nombre_normalizado"])


def cargar_precios(engine, precios: pd.DataFrame, fuente: str) -> int:
    """
    `precios`: resultado de clean_precios_diarios. Devuelve cuántas filas son nuevas o cambiaron.

    El boletín ('excel') no dice en qué municipio queda cada mercado: lo que no se conozca se deja para el servicio web.
    """
    if fuente == "soap":
        cargar_dimensiones(engine, precios)
    productos = pd.read_sql("SELECT id_producto, nombre_normalizado FROM dim_producto_precio", engine)
    mercados = pd.read_sql("SELECT id_central, nombre_central AS mercado FROM dim_central_abastos", engine)
    df = precios.assign(nombre_normalizado=precios["producto"].map({p: clave(p) for p in precios["producto"].unique()}))
    if fuente == "excel":
        conocidos = df["nombre_normalizado"].isin(productos["nombre_normalizado"]) & df["mercado"].isin(mercados["mercado"])
        if not conocidos.all():
            nuevos = df.loc[~conocidos, ["mercado", "producto"]].drop_duplicates().to_dict("records")[:5]
            logger.warning("Boletín: %s precios de mercados o productos que no están en la base. Por ejemplo: %s",
                           int((~conocidos).sum()), nuevos)
        df = df[conocidos]
    df = _unir(_unir(df, mercados, ["mercado"], "id_central"), productos, ["nombre_normalizado"], "id_producto").assign(fuente=fuente)
    filas = _filas(df[["id_central", "id_producto", "fecha", "precio_min", "precio_max", "precio_promedio", "fuente"]])
    with engine.begin() as conn, conn.connection.driver_connection.cursor() as cur:
        cambiadas = len(execute_values(cur, INSERTAR, filas, page_size=LOTE, fetch=True))
    logger.info("fact_precio_diario (%s): %s filas leídas, %s nuevas o distintas", fuente, len(filas), cambiadas)
    return cambiadas


def actualizar_catalogo(engine):
    """
    Anota en fuente_dato lo que hay en fact_precio_diario. Los precios llegan por el boletín y por el servicio web: contar solo
    lo de una descarga dejaría el catálogo por detrás de los datos.
    """
    with engine.connect() as conn:
        r = conn.execute(text(RESUMEN)).mappings().one()
    if not r["filas"]:
        return
    completas = dict.fromkeys(("producto", "mercado", "fecha", "precio_promedio"), 100.0)
    parciales = {c: round(100 * r[c] / r["filas"], 2) for c in ("grupo", "id_municipio", "precio_min", "precio_max")}
    anotar(engine, "SIPSA-DIARIO", f"{r['desde']} a {r['hasta']}", r["filas"], r["sha256"],
           {"completitud_pct": completas | parciales, "duplicados": 0}, descarga=r["llegada"])
    logger.info("Catálogo: %s precios, del %s al %s", r["filas"], r["desde"], r["hasta"])


def ultima_fecha(engine, fuente: str | None = None) -> date | None:
    with engine.connect() as conn:
        return conn.execute(text("SELECT MAX(fecha) FROM fact_precio_diario WHERE fuente = COALESCE(:f, fuente)"), {"f": fuente}).scalar()
