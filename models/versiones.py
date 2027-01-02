"""
Versiones del pronóstico: revisarlas, publicarlas, ver cuál está activa y volver a una anterior.

  python -m models.versiones listar
  python -m models.versiones activar ID           vuelve a una versión anterior; no borra ninguna
  python -m models.versiones exportar CARPETA     datos de entrenamiento como archivos, para subirlos a OBS
  python -m models.versiones publicar CARPETA     carga y activa la versión que dejó train_pronostico --salida

La web lee solo la versión activa. Publicar es una transacción: si algo falla, sigue activa la que estaba.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from psycopg2.extras import execute_values
from sqlalchemy import text

from load.db import ErrorCarga, _filas, get_engine

NOMBRE = "xgboost_pronostico"
PAQUETE = ("version.json", "pronosticos.parquet")
LLAVE = ["nombre_normalizado", "id_municipio", "anio", "escenario"]
NUMEROS = ["rendimiento_predicho", "limite_inferior", "limite_superior"]
MAX_T_HA = 1000                 # por encima, lo más probable es que venga en otra unidad


# ── Revisión previa ─────────────────────────────────────────────────────
def revisar(version: dict) -> list[str]:
    """Problemas que impiden publicar la versión. Lista vacía: está bien."""
    f, problemas = version["filas"], []
    if f.empty:
        return ["no trae filas"]
    futuro = f["tipo"] == "pronostico"
    comprobaciones = {
        "tipos desconocidos": ~f["tipo"].isin(["backtest", "pronostico"]),
        "claves repetidas": f.duplicated(LLAVE),
        "valores vacíos o no finitos": ~np.isfinite(f[NUMEROS].astype(float)).all(axis=1),
        "rendimientos que no están en t/ha": (f[NUMEROS] <= 0).any(axis=1) | (f[NUMEROS] > MAX_T_HA).any(axis=1),
        "rangos que no contienen su pronóstico": ~f["rendimiento_predicho"].between(f["limite_inferior"], f["limite_superior"]),
        "años de validación sin valor real": ~futuro & f["rendimiento_real"].isna(),
        "pronósticos con valor real": futuro & f["rendimiento_real"].notna(),
        "pronósticos sin referencia anterior": futuro & ~(f["referencia_t_ha"].gt(0) & (f["referencia_anio"] < f["anio"])),
    }
    problemas += [f"{int(malas.sum())} filas con {que}" for que, malas in comprobaciones.items() if malas.any()]
    if not futuro.any() or "Neutral" not in set(f.loc[futuro, "escenario"]):
        problemas.append("no trae el pronóstico neutral, que es el valor central de la web")
    if not version["fuentes"]:
        problemas.append("no dice de qué fuentes sale")
    problemas += [f"la fuente {s['nombre']} es posterior a la fecha de corte" for s in version["fuentes"]
                  if s["fecha_disponible"] > version["fecha_corte"]]
    return problemas


# ── Base de datos ───────────────────────────────────────────────────────
def insertar(conn, nombre: str, version: dict) -> int:
    """Guarda la ficha de una versión y la deja activa en lugar de la anterior. Devuelve su número."""
    id_version = conn.execute(text("""
        INSERT INTO model_version (nombre_modelo, metricas_json, activo, fecha_corte, fuentes, commit_codigo, ejecucion)
        VALUES (:nombre, CAST(:metricas AS JSONB), FALSE, :corte, CAST(:fuentes AS JSONB), :commit, :ejecucion) RETURNING id_version
    """), {"nombre": nombre, "metricas": json.dumps(version["metricas"], ensure_ascii=False), "corte": version["fecha_corte"],
           "fuentes": json.dumps(version["fuentes"], ensure_ascii=False), "commit": version["commit_codigo"],
           "ejecucion": version["ejecucion"]}).scalar()
    _activar(conn, id_version)
    return id_version


def publicar(engine, version: dict) -> int:
    """Guarda la versión y la deja activa. Devuelve su número."""
    if problemas := revisar(version):
        raise ErrorCarga(f"La versión no se publica: {'; '.join(problemas)}.")
    cultivos = pd.read_sql("SELECT nombre_normalizado, id_cultivo FROM dim_cultivo", engine)
    filas = version["filas"].merge(cultivos, on="nombre_normalizado", how="left", validate="many_to_one")
    if (sin := filas["id_cultivo"].isna()).any():
        raise ErrorCarga(f"Cultivos que no están en la base: {sorted(filas.loc[sin, 'nombre_normalizado'].unique())[:5]}")
    filas = filas.drop(columns="nombre_normalizado").astype({"referencia_anio": "Int64", "id_cultivo": int})

    with engine.begin() as conn:
        id_version = insertar(conn, NOMBRE, version)
        filas.insert(0, "id_version", id_version)
        with conn.connection.driver_connection.cursor() as cur:
            execute_values(cur, f"INSERT INTO pred_pronostico ({', '.join(filas.columns)}) VALUES %s", _filas(filas), page_size=5000)
    return id_version


def _activar(conn, id_version: int):
    # Primero se desactiva la anterior: la base solo admite una versión activa por modelo.
    conn.execute(text("""UPDATE model_version SET activo = FALSE WHERE activo
        AND nombre_modelo = (SELECT nombre_modelo FROM model_version WHERE id_version = :v)"""), {"v": id_version})
    conn.execute(text("UPDATE model_version SET activo = TRUE WHERE id_version = :v"), {"v": id_version})


def activar(engine, id_version: int):
    with engine.begin() as conn:
        filas = conn.execute(text("""SELECT COUNT(*) FROM pred_pronostico p JOIN model_version v USING (id_version)
            WHERE id_version = :v AND nombre_modelo = :n AND tipo = 'pronostico'"""), {"v": id_version, "n": NOMBRE}).scalar()
        if not filas:
            raise ErrorCarga(f"La versión {id_version} no existe o no tiene pronósticos.")
        _activar(conn, id_version)


def listar(engine) -> pd.DataFrame:
    return pd.read_sql(text("""
        SELECT v.id_version, v.activo, v.fecha_entrenamiento::date AS entrenada, v.fecha_corte, LEFT(v.commit_codigo, 7) AS codigo,
               v.ejecucion, ROUND((v.metricas_json #>> '{modelo,mae}')::numeric, 3) AS mae, COUNT(p.id) AS filas
        FROM model_version v LEFT JOIN pred_pronostico p USING (id_version)
        WHERE v.nombre_modelo = :n GROUP BY v.id_version ORDER BY v.id_version DESC"""), engine, params={"n": NOMBRE})


# ── Archivos ────────────────────────────────────────────────────────────
def exportar_datos(engine, carpeta: str):
    from models.train_pronostico import CONSULTAS, cargar_datos

    destino = Path(carpeta)
    destino.mkdir(parents=True, exist_ok=True)
    datos = cargar_datos(engine)
    for nombre in CONSULTAS:
        datos[nombre].to_parquet(destino / f"{nombre}.parquet", index=False)
    (destino / "procedencia.json").write_text(
        json.dumps({k: datos[k] for k in ("fuentes", "fecha_corte")}, ensure_ascii=False, indent=2), encoding="utf-8")


def leer_datos(carpeta: str) -> dict:
    from models.train_pronostico import CONSULTAS

    origen = Path(carpeta)
    return {**{n: pd.read_parquet(origen / f"{n}.parquet") for n in CONSULTAS},
            **json.loads((origen / "procedencia.json").read_text(encoding="utf-8"))}


def guardar_paquete(version: dict, carpeta: str):
    destino = Path(carpeta)
    destino.mkdir(parents=True, exist_ok=True)
    version["filas"].to_parquet(destino / PAQUETE[1], index=False)
    ficha = {k: version[k] for k in ("metricas", "fecha_corte", "fuentes", "commit_codigo", "ejecucion")}
    (destino / PAQUETE[0]).write_text(json.dumps(ficha, ensure_ascii=False, indent=2), encoding="utf-8")


def leer_paquete(carpeta: str) -> dict:
    origen = Path(carpeta)
    return {**json.loads((origen / PAQUETE[0]).read_text(encoding="utf-8")), "filas": pd.read_parquet(origen / PAQUETE[1])}


def main() -> int:
    ap = argparse.ArgumentParser(description="Versiones del pronóstico")
    orden = ap.add_subparsers(dest="orden", required=True)
    orden.add_parser("listar")
    orden.add_parser("activar").add_argument("id_version", type=int)
    orden.add_parser("exportar").add_argument("carpeta")
    orden.add_parser("publicar").add_argument("carpeta")
    args = ap.parse_args()
    engine = get_engine()
    try:
        if args.orden == "exportar":
            exportar_datos(engine, args.carpeta)
            print(f"Datos de entrenamiento en {args.carpeta}")
            return 0
        if args.orden == "publicar":
            publicar(engine, leer_paquete(args.carpeta))
        elif args.orden == "activar":
            activar(engine, args.id_version)
    except ErrorCarga as exc:
        print(exc, file=sys.stderr)
        return 1
    print(listar(engine).to_string(index=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
