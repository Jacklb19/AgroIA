"""
Pronóstico del rendimiento (t/ha) de cada cultivo en cada municipio para los dos años siguientes a la última EVA.

Solo usa lo que se conocía al emitir el pronóstico. Cada horizonte (1 y 2 años) tiene su propio modelo, y ningún
pronóstico alimenta a otro. El modelo aprende el cambio, en logaritmo, frente al último rendimiento observado.

Cerca de la mitad de los rendimientos de la EVA son idénticos al anterior. Por eso:
  - el valor central se ajusta con todas las cifras (pérdida absoluta: estima la mediana), y
  - el rango del 90 % se ajusta y calibra solo con las que cambiaron. Con todas, la repetición se confunde con certeza y
    el rango sale demasiado estrecho donde la cifra sí se actualiza.

El Niño y La Niña son escenarios: suman al valor central el efecto que tuvo el ONI en los años de la EVA. Son pocos años y
el efecto medido es casi nulo; por eso no entra en el valor central y es el mismo para los dos horizontes.

La validación entrena con lo anterior a cada año y pronostica ese año. Los parámetros se eligieron con 2022-2024; las
métricas que se publican son del último año. Detalle en docs/modelo_pronostico.md.

  python -m models.train_pronostico                                    entrena y evalúa, no escribe
  python -m models.train_pronostico --write                            además publica la versión en la base
  python -m models.train_pronostico --datos CARPETA --salida CARPETA   sin base de datos, por ejemplo en ModelArts
"""
import argparse
import json
import logging
import os
import subprocess
from datetime import date

import numpy as np
import pandas as pd

from load.db import get_engine

logger = logging.getLogger(__name__)

RANDOM_SEED = 42
HORIZONTES = (1, 2)
ESCENARIOS = {"Neutral": 0.0, "El Niño": 1.0, "La Niña": -1.0}      # ONI promedio del año pronosticado
FUENTES = ["uejq-wxrr", "gdxc-w37w", "GLO-90", "SIPRA", "CHIRPS", "NASA-POWER", "nsz2-kzcq", "ONI"]
LLAVE = ["id_municipio", "id_cultivo"]
# Solo se pronostica lo que se cosechó en alguno de los dos últimos años de la EVA.
MAX_ANTIGUEDAD = 1

# Las variables se explican por grupos: sus aportes se suman. Las que empiezan por vs_ comparan con el último rendimiento.
GRUPOS = {
    "historia":     ["vs_promedio", "vs_mediana", "vs_hace_1", "vs_hace_2", "variacion", "anios_con_dato", "antiguedad"],
    "pais":         ["vs_pais", "vs_pais_ultimo", "permanente", "id_cultivo"],
    "departamento": ["vs_departamento", "vs_departamento_ultimo", "dept_code"],
    "ubicacion":    ["lat", "lon", "altitud"],
    "area":         ["area_log"],
    "clima":        ["lluvia_normal", "temperatura_normal"],
    "suelo":        ["pct_alta", "pct_no_apta"],
}
FEATURES = [v for variables in GRUPOS.values() for v in variables]

PARAMS = dict(n_estimators=600, max_depth=6, learning_rate=0.03, subsample=0.8, colsample_bytree=0.7, min_child_weight=20)
ALPHA = 0.7                     # parte del cambio estimado que se aplica
COBERTURA = 0.90
IGUAL = 1e-3                    # diferencia en logaritmo por debajo de la cual una cifra se considera repetida


# ── Datos ───────────────────────────────────────────────────────────────
CONSULTAS = {
    # Varias filas del mismo año se juntan como producción total entre área total.
    "prod": """
        SELECT f.id_municipio, f.id_cultivo, t.anio, SUM(f.area_cosechada_ha) AS area_cosechada_ha,
               SUM(f.produccion_total_ton) / NULLIF(SUM(f.area_cosechada_ha), 0) AS rendimiento
        FROM fact_produccion_agricola f JOIN dim_tiempo t USING (id_tiempo) GROUP BY 1, 2, 3""",
    "muni": """
        SELECT id_municipio, id_departamento::int AS dept_code, latitud_centroide AS lat, longitud_centroide AS lon,
               altitud_msnm AS altitud FROM dim_municipio""",
    "cult": "SELECT id_cultivo, nombre_normalizado, (tipo_ciclo = 'permanente')::int AS permanente FROM dim_cultivo",
    "suelo": "SELECT id_municipio, id_cultivo, pct_alta, pct_no_apta FROM fact_aptitud_suelo",
    # Lo habitual del municipio en 1991-2020: la temperatura de cada mes menos su anomalía.
    "clima": """
        SELECT id_municipio, AVG(precipitacion_normal_mm) * 12 AS lluvia_normal,
               AVG(temperatura_media_c - anomalia_temperatura_c) AS temperatura_normal
        FROM fact_clima_municipio GROUP BY 1""",
    "oni": """
        SELECT t.anio, AVG(e.indice_oni) AS oni FROM fact_alerta_enso e JOIN dim_tiempo t USING (id_tiempo)
        WHERE NOT e.es_sintetico GROUP BY 1""",
}


def cargar_datos(engine) -> dict:
    """Tablas que usa el modelo, sus fuentes y la fecha de corte."""
    from load.fuentes import procedencia

    datos = {nombre: pd.read_sql(consulta, engine) for nombre, consulta in CONSULTAS.items()}
    return {**datos, "fuentes": procedencia(engine, FUENTES), "fecha_corte": date.today().isoformat()}


def limpiar_objetivo(prod: pd.DataFrame, hasta: int) -> pd.DataFrame:
    """
    Descarta los rendimientos que parecen errores de reporte. Los umbrales salen solo de los años <= `hasta`, para que una
    validación no conozca el futuro.
    """
    p = prod.copy()
    p["rendimiento"] = p["rendimiento"].where(p["rendimiento"] > 0)
    log_y = np.log(p["rendimiento"])
    conocido = p["anio"] <= hasta

    # Imposible para el cultivo: a más de 3,5 desviaciones robustas (MAD) de su mediana.
    mediana = log_y[conocido].groupby(p["id_cultivo"]).median()
    distancia = (log_y - p["id_cultivo"].map(mediana)).abs()
    mad = 1.4826 * distancia[conocido].groupby(p["id_cultivo"]).median()
    p.loc[(distancia > 3.5 * p["id_cultivo"].map(mad.clip(lower=0.05))) | (p["rendimiento"] > 500), "rendimiento"] = np.nan

    # El área cosechada se desploma, la producción se mantiene y el rendimiento se dispara (arroz en Puerto Concordia).
    area_max = p["area_cosechada_ha"].where(conocido).groupby([p[c] for c in LLAVE]).transform("max")
    normal = conocido & (p["area_cosechada_ha"] >= 0.5 * area_max)
    referencia = p["rendimiento"].where(normal).groupby([p[c] for c in LLAVE]).transform("median")
    p.loc[(p["area_cosechada_ha"] < 0.4 * area_max) & (p["rendimiento"] > 2.5 * referencia), "rendimiento"] = np.nan
    return p


# ── Variables ───────────────────────────────────────────────────────────
def construir_features(panel: pd.DataFrame, ctx: dict, anio: int, horizonte: int) -> pd.DataFrame:
    """Una fila por combinación para pronosticar `anio`, con lo que se conocía `horizonte` años antes."""
    corte = anio - horizonte
    previo = panel[(panel["anio"] <= corte) & panel["rendimiento"].notna()].sort_values("anio")
    por_serie = previo.groupby(LLAVE)
    f = por_serie["rendimiento"].agg(promedio="mean", mediana="median", desviacion="std", anios_con_dato="count").reset_index()
    ultimo = por_serie.tail(1).rename(columns={"anio": "anio_ultimo", "rendimiento": "ultimo", "area_cosechada_ha": "area"})
    f = f.merge(ultimo[[*LLAVE, "anio_ultimo", "ultimo", "area"]], on=LLAVE)
    f["antiguedad"] = corte - f["anio_ultimo"]
    f = f[f["antiguedad"] <= MAX_ANTIGUEDAD]
    f = f.merge(ctx["muni"], on="id_municipio").merge(ctx["cult"], on="id_cultivo")

    def comparar(nombre, serie, por):
        nonlocal f
        f = f.merge(serie.rename("_otro").reset_index(), on=por, how="left")
        f[nombre] = np.log(f.pop("_otro") / f["ultimo"])

    f["vs_promedio"], f["vs_mediana"] = np.log(f["promedio"] / f["ultimo"]), np.log(f["mediana"] / f["ultimo"])
    f["variacion"] = f["desviacion"] / f["promedio"]
    f["area_log"] = np.log1p(f["area"])
    con_depto = previo.merge(ctx["muni"][["id_municipio", "dept_code"]], on="id_municipio")
    del_corte = con_depto[con_depto["anio"] == corte]
    for k in (1, 2):
        comparar(f"vs_hace_{k}", previo[previo["anio"] == corte - k].set_index(LLAVE)["rendimiento"], LLAVE)
    for nombre, por in (("pais", ["id_cultivo"]), ("departamento", ["dept_code", "id_cultivo"])):
        comparar(f"vs_{nombre}", con_depto.groupby(por)["rendimiento"].median(), por)
        comparar(f"vs_{nombre}_ultimo", del_corte.groupby(por)["rendimiento"].median(), por)

    f = f.merge(ctx["suelo"], on=LLAVE, how="left").merge(ctx["clima"], on="id_municipio", how="left")
    f["anio"], f["horizonte"] = anio, horizonte
    f["oni"] = ctx["oni"].set_index("anio")["oni"].get(anio, np.nan)
    return f.reset_index(drop=True)


def con_real(f: pd.DataFrame, panel: pd.DataFrame) -> pd.DataFrame:
    """Agrega el rendimiento observado ese año (`rendimiento`) y el cambio frente al último conocido (`cambio`)."""
    f = f.merge(panel[[*LLAVE, "anio", "rendimiento"]], on=[*LLAVE, "anio"]).dropna(subset=["rendimiento"]).reset_index(drop=True)
    f["cambio"] = np.log(f["rendimiento"] / f["ultimo"])
    f["repetida"] = f["cambio"].abs() <= IGUAL
    return f


def ejemplos(panel: pd.DataFrame, ctx: dict, horizonte: int, hasta: int) -> pd.DataFrame:
    """Filas de entrenamiento: todos los años con respuesta conocida en `hasta`."""
    desde = int(panel["anio"].min()) + horizonte
    return pd.concat([con_real(construir_features(panel, ctx, a, horizonte), panel) for a in range(desde, hasta + 1)], ignore_index=True)


# ── Modelo ──────────────────────────────────────────────────────────────
def _x(df: pd.DataFrame, columnas: list[str]) -> pd.DataFrame:
    return df[columnas].apply(pd.to_numeric, errors="coerce").astype(float)


def _ajustar(tr: pd.DataFrame, columnas: list[str], **objetivo):
    from xgboost import XGBRegressor
    return XGBRegressor(base_score=0.0, tree_method="hist", random_state=RANDOM_SEED, **objetivo, **PARAMS).fit(_x(tr, columnas), tr["cambio"])


class Modelo:
    """Valor central y rango para un horizonte."""

    def __init__(self, tr: pd.DataFrame):
        cola = (1 - COBERTURA) / 2
        self.central = _ajustar(tr, FEATURES, objective="reg:absoluteerror")
        self.rango = _ajustar(tr[~tr["repetida"]], FEATURES, objective="reg:quantileerror", quantile_alpha=np.array([cola, 1 - cola]))

    def predecir(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Copia de `df` con el cambio esperado (`c`) y los límites sin calibrar (`c_inf`, `c_sup`). Son dos modelos y a veces
        el valor central cae por fuera del rango: entonces el rango se extiende hasta él, antes de calibrarlo.
        """
        c, limites = ALPHA * self.central.predict(_x(df, FEATURES)), self.rango.predict(_x(df, FEATURES))
        return df.assign(c=c, c_inf=np.minimum(limites.min(axis=1), c), c_sup=np.maximum(limites.max(axis=1), c))

    def aportes(self, df: pd.DataFrame) -> pd.DataFrame:
        """Aporte de cada grupo de variables al cambio (SHAP), en logaritmo."""
        from xgboost import DMatrix
        shap = self.central.get_booster().predict(DMatrix(_x(df, FEATURES)), pred_contribs=True)[:, :-1]
        return (ALPHA * pd.DataFrame(shap, columns=FEATURES, index=df.index)).T.groupby(
            {v: g for g, variables in GRUPOS.items() for v in variables}).sum().T[list(GRUPOS)]


def efecto_del_oni(panel: pd.DataFrame, ctx: dict, base: pd.DataFrame) -> dict[str, np.ndarray]:
    """Cambio que suma cada escenario a las filas de `base`, según lo ocurrido en todos los años con respuesta conocida."""
    columnas = [*FEATURES, "oni"]
    modelo = _ajustar(ejemplos(panel, ctx, 1, int(panel["anio"].max())), columnas, objective="reg:absoluteerror")
    c = {escenario: ALPHA * modelo.predict(_x(base.assign(oni=oni), columnas)) for escenario, oni in ESCENARIOS.items()}
    return {escenario: valor - c["Neutral"] for escenario, valor in c.items()}


def ajuste_del_rango(calibracion: pd.DataFrame) -> float:
    """Cuánto ensanchar cada lado para que el rango cubra el 90 % de las cifras que cambiaron (predicción conforme)."""
    d = calibracion[~calibracion["repetida"]]
    fuera = np.maximum(d["c_inf"] - d["cambio"], d["cambio"] - d["c_sup"])
    return float(np.quantile(fuera, min(1.0, np.ceil((len(d) + 1) * COBERTURA) / len(d))))


def a_toneladas(df: pd.DataFrame, ajuste: float) -> pd.DataFrame:
    """Pasa el cambio y sus límites a t/ha. El rango siempre contiene al valor central."""
    return df.assign(yhat=df["ultimo"] * np.exp(df["c"]),
                     lim_inf=df["ultimo"] * np.exp(np.minimum(df["c_inf"] - ajuste, df["c"])),
                     lim_sup=df["ultimo"] * np.exp(np.maximum(df["c_sup"] + ajuste, df["c"])))


# ── Validación y pronóstico ─────────────────────────────────────────────
def validar(prod: pd.DataFrame, ctx: dict, horizonte: int) -> pd.DataFrame:
    """
    Pronostica hasta cuatro años pasados sin conocerlos. El rango se calibra con los años que ya se sabían al emitir cada
    pronóstico; mientras no haya ninguno, sale sin límites. `descartada` marca las cifras reales que la limpieza toma por
    errores de reporte: no calibran, y las métricas se dan con y sin ellas.
    """
    fin, inicio = int(prod["anio"].max()), int(prod["anio"].min())
    partes = []
    for anio in range(max(fin - 3, inicio + 2 * horizonte), fin + 1):
        panel = limpiar_objetivo(prod, anio - horizonte)
        modelo = Modelo(ejemplos(panel, ctx, horizonte, anio - horizonte))
        prueba = modelo.predecir(con_real(construir_features(panel, ctx, anio, horizonte), prod[prod["rendimiento"] > 0]))
        limpias = pd.MultiIndex.from_frame(panel.loc[panel["rendimiento"].notna(), [*LLAVE, "anio"]])
        prueba["descartada"] = ~pd.MultiIndex.from_frame(prueba[[*LLAVE, "anio"]]).isin(limpias)
        sabidas = [p[~p["descartada"]] for p in partes if p["anio"].iat[0] <= anio - horizonte]
        if sabidas:
            prueba = a_toneladas(prueba, ajuste_del_rango(pd.concat(sabidas)))
        else:
            prueba["yhat"] = prueba["ultimo"] * np.exp(prueba["c"])
        partes.append(prueba)
        logger.info("Validación %s, a %s año(s): %s casos", anio, horizonte, len(prueba))
    return pd.concat(partes, ignore_index=True)


def pronosticar(prod: pd.DataFrame, ctx: dict, horizonte: int, validacion: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    """Entrena con toda la historia. Devuelve los pronósticos por escenario y el peso medio de cada grupo de variables."""
    fin = int(prod["anio"].max())
    panel = limpiar_objetivo(prod, fin)
    modelo = Modelo(ejemplos(panel, ctx, horizonte, fin))
    base = construir_features(panel, ctx, fin + horizonte, horizonte)
    central, aportes, ajuste = modelo.predecir(base), modelo.aportes(base), ajuste_del_rango(validacion)
    salida = []
    for escenario, efecto in efecto_del_oni(panel, ctx, base).items():
        f = a_toneladas(central.assign(**{v: central[v] + efecto for v in ("c", "c_inf", "c_sup")}), ajuste).assign(escenario=escenario)
        f["shap_top"] = _explicar(aportes.assign(oni=efecto), f["yhat"])
        salida.append(f)
    peso = aportes.abs().mean()
    return pd.concat(salida, ignore_index=True), peso / peso.sum()


def _explicar(aportes: pd.DataFrame, yhat: pd.Series) -> list[str]:
    """Los tres grupos que más mueven cada pronóstico frente al último rendimiento, en t/ha aproximadas."""
    toneladas = (yhat.to_numpy()[:, None] * (1 - np.exp(-aportes.to_numpy()))).round(4)
    orden = np.argsort(-np.abs(toneladas), axis=1)[:, :3]
    return [json.dumps([{"feature": aportes.columns[j], "shap": float(t[j])} for j in o]) for t, o in zip(toneladas, orden)]


# ── Métricas ────────────────────────────────────────────────────────────
def _error(y: pd.Series, yhat: pd.Series) -> dict:
    e = (y - yhat).abs()
    return {
        "n": len(y),
        "mae": float(e.mean()),
        "rmse": float(np.sqrt((e ** 2).mean())),
        "r2": float(1 - (e ** 2).sum() / ((y - y.mean()) ** 2).sum()),
        "error_relativo_mediano": float((e / y).median()),
    }


def _comparar(v: pd.DataFrame) -> dict:
    """El modelo frente a dos reglas sencillas, en los mismos casos."""
    r = {"modelo": _error(v["rendimiento"], v["yhat"]), "anio_anterior": _error(v["rendimiento"], v["ultimo"]),
         "mediana_historica": _error(v["rendimiento"], v["mediana"])}
    if v["lim_sup"].notna().all():
        r["cobertura_rango_90"] = float(v["rendimiento"].between(v["lim_inf"], v["lim_sup"]).mean())
    return r


def _cobertura(validaciones: dict[int, pd.DataFrame]) -> list[dict]:
    """Cuántas veces el valor real cayó dentro del rango, por horizonte y año."""
    salida = []
    for horizonte, v in validaciones.items():
        for anio, d in v.dropna(subset=["lim_sup"]).groupby("anio"):
            dentro = d["rendimiento"].between(d["lim_inf"], d["lim_sup"])
            salida.append({"horizonte": horizonte, "anio": int(anio), "n": len(d), "cobertura": float(dentro.mean()),
                           "cobertura_actualizadas": float(dentro[~d["repetida"]].mean())})
    return salida


def resumir(completas: dict[int, pd.DataFrame], anios_datos: tuple[int, int]) -> dict:
    """
    Métricas del último año. `actualizadas` deja solo las cifras que no repiten la anterior, y `con_descartadas` agrega las
    que la limpieza toma por errores de reporte.
    """
    fin = anios_datos[1]
    validaciones = {h: v[~v["descartada"]] for h, v in completas.items()}
    v = validaciones[1]
    final, previas = v[v["anio"] == fin], v[v["anio"] < fin]
    general = _comparar(final)
    return {
        "tipo": "pronostico_directo",
        "validacion": f"Año {fin}, pronosticado sin conocerlo",
        "modelo": general["modelo"],
        "referencias": {
            "modelo_mismas_filas": general["modelo"], "anio_anterior": general["anio_anterior"],
            "promedio_historico": _error(final["rendimiento"], final["promedio"]),
            "mediana_historica": general["mediana_historica"],
        },
        "cobertura_rango_90": general["cobertura_rango_90"],
        "cifras_repetidas": float(final["repetida"].mean()),
        "actualizadas": _comparar(final[~final["repetida"]]),
        "con_descartadas": _comparar(completas[1][completas[1]["anio"] == fin]),
        "cobertura_por_anio": _cobertura(validaciones),
        "ajuste": {"anios": sorted(int(a) for a in previas["anio"].unique()), **_comparar(previas)},
        "a_dos_anios": _comparar(validaciones[2][validaciones[2]["anio"] == fin]),
        "params": PARAMS, "alpha": ALPHA, "features": FEATURES, "escenarios_oni": ESCENARIOS, "anios_datos": list(anios_datos),
    }


# ── Entrenamiento completo ──────────────────────────────────────────────
def commit_actual() -> str | None:
    """Commit con el que se entrena. Si hay cambios sin guardar no se declara ninguno: no sería reproducible."""
    if os.getenv("COMMIT_CODIGO"):
        return os.environ["COMMIT_CODIGO"]
    try:
        def git(*args):
            return subprocess.run(["git", *args], capture_output=True, text=True, check=True, cwd=os.path.dirname(__file__)).stdout.strip()
        return None if git("status", "--porcelain", "--untracked-files=no") else git("rev-parse", "HEAD")
    except (OSError, subprocess.CalledProcessError):
        return None


def entrenar(ctx: dict) -> dict:
    """Valida, pronostica y arma una versión lista para publicar con models.versiones."""
    prod = ctx["prod"]
    validaciones = {h: validar(prod, ctx, h) for h in HORIZONTES}
    metricas = resumir(validaciones, (int(prod["anio"].min()), int(prod["anio"].max())))
    validaciones = {h: v[~v["descartada"]] for h, v in validaciones.items()}
    partes = [pronosticar(prod, ctx, h, validaciones[h]) for h in HORIZONTES]
    pronostico = pd.concat([p for p, _ in partes], ignore_index=True)
    metricas["anios_pronostico"] = sorted(int(a) for a in pronostico["anio"].unique())
    metricas["importancia"] = [{"feature": g, "peso": round(float(p), 4)} for g, p in partes[0][1].sort_values(ascending=False).items()]
    metricas["combinaciones_pronosticadas"] = len(pronostico[LLAVE].drop_duplicates())

    historia = validaciones[1].dropna(subset=["lim_sup"])
    filas = pd.concat([
        historia.assign(tipo="backtest", escenario="Real", rendimiento_real=historia["rendimiento"]),
        pronostico.assign(tipo="pronostico", referencia_t_ha=pronostico["ultimo"], referencia_anio=pronostico["anio_ultimo"]),
    ], ignore_index=True).rename(columns={"yhat": "rendimiento_predicho", "lim_inf": "limite_inferior", "lim_sup": "limite_superior"})
    return {
        "metricas": metricas, "fecha_corte": ctx["fecha_corte"], "fuentes": ctx["fuentes"],
        "commit_codigo": commit_actual(), "ejecucion": os.getenv("EJECUCION") or None,
        "filas": filas[["nombre_normalizado", "id_municipio", "anio", "tipo", "escenario", "rendimiento_predicho", "limite_inferior",
                        "limite_superior", "rendimiento_real", "shap_top", "referencia_t_ha", "referencia_anio"]],
    }


def train_and_forecast(engine=None, write: bool = False) -> dict:
    from models.versiones import publicar

    engine = engine or get_engine()
    version = entrenar(cargar_datos(engine))
    version["id_version"] = publicar(engine, version) if write else None
    return version


def main():
    from models.versiones import guardar_paquete, leer_datos

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description="Entrena el pronóstico de rendimiento")
    ap.add_argument("--write", action="store_true", help="publica la versión en la base de datos")
    ap.add_argument("--datos", help="carpeta creada con `python -m models.versiones exportar`, para entrenar sin base de datos")
    ap.add_argument("--salida", help="carpeta donde dejar la versión como archivos")
    args = ap.parse_args()
    if args.datos and args.write:
        ap.error("--datos entrena sin base de datos. Publica después con `python -m models.versiones publicar CARPETA`.")
    version = entrenar(leer_datos(args.datos)) if args.datos else train_and_forecast(write=args.write)
    if args.salida:
        guardar_paquete(version, args.salida)
    print(json.dumps({k: v for k, v in version["metricas"].items() if k not in ("features", "params")}, ensure_ascii=False, indent=2))
    if version.get("id_version"):
        print("Versión publicada:", version["id_version"])


if __name__ == "__main__":
    main()
