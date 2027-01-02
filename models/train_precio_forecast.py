"""
Pronóstico de los precios mayoristas de cada día, de 1 a 10 días hábiles.

- Un solo modelo XGBoost para todas las series (mercado y producto). Predice cuánto cambia el precio en h días hábiles,
  log(P[t+h] / P[t]), a partir de sus cambios recientes, su volatilidad, la distancia a sus promedios móviles, el movimiento
  del producto en los demás mercados y la época del año.
- Un día hábil es uno de mercado: de lunes a viernes, salvo los cuatro días del año en que el SIPSA no publica (SIN_MERCADO).
- La línea base es «el precio no cambia». En cada producto, el modelo se publica desde el día en que la supera en la
  validación y hasta el décimo; antes de ese día se publica la línea base, con confianza baja.
- La validación avanza en el tiempo: en cada corte el modelo entrena con lo que ya había ocurrido y se mide en los 20 días
  hábiles siguientes, solo contra precios que el DANE sí publicó.
- El rango p10–p90 sale de los errores de esa validación.

  python -m models.train_precio_forecast      repite la validación y publica el pronóstico
"""
import logging
import os

import numpy as np
import pandas as pd
from sqlalchemy import text

from config.precios import SIN_MERCADO
from load.db import ErrorCarga, get_engine, reemplazar
from load.fuentes import procedencia
from models.train_pronostico import commit_actual
from models.versiones import insertar

logger = logging.getLogger(__name__)

NOMBRE = "xgboost_precio_diario"
H = 10                      # días hábiles que se pronostican
DIA = pd.offsets.CustomBusinessDay(holidays=SIN_MERCADO)
CAMBIOS = (1, 2, 3, 5, 10, 20)
MIN_OBSERVACIONES = 180     # con menos precios no se pronostica la serie
HUECO_MAXIMO = 3            # días hábiles sin dato que se completan con el último precio
ORIGENES = 750              # unos tres años de historia para entrenar
PASO = 2                    # se entrena con un origen de cada dos: los días seguidos son casi iguales
CORTES = 12                 # un año escaso de mercado: con cuatro, el rango aprendía de muy pocos meses y se quedaba corto
CORTES_PREVIOS = 4          # lo publicado se prueba desde el corte que ya tiene estos detrás
VENTANA = 20                # días hábiles que se miden en cada corte
VIGENCIA = "7 days"         # cada cuánto se repite la validación; el modelo se reajusta en cada pronóstico
MIN_CASOS = 100             # casos por producto y horizonte para calcular su propio rango y no usar el de todos
MEJORA_ALTA, MEJORA_MEDIA = 0.10, 0.05      # reducción del error frente a la línea base

PARAMS = {
    "n_estimators": 250, "max_depth": 6, "learning_rate": 0.08, "subsample": 0.8, "colsample_bytree": 0.8, "min_child_weight": 20,
    "objective": "reg:absoluteerror", "tree_method": "hist", "enable_categorical": True, "random_state": 42,
}


# ── Datos y rasgos ──────────────────────────────────────────────────────
def construir_panel(precios: pd.DataFrame) -> pd.DataFrame:
    """Un día hábil por fila y una serie (id_central, id_producto) por columna, con vacíos donde no hubo precio."""
    df = precios.assign(fecha=pd.to_datetime(precios["fecha"]))
    panel = df[df["fecha"].dt.day_of_week < 5].pivot(index="fecha", columns=["id_central", "id_producto"], values="precio_prom_kg")
    panel = panel.loc[:, panel.count() >= MIN_OBSERVACIONES].sort_index(axis=1)
    if panel.empty:
        raise ErrorCarga(f"Ninguna serie llega a {MIN_OBSERVACIONES} precios diarios: carga antes el historial.")
    return panel.reindex(pd.date_range(panel.index.min(), panel.index.max(), freq=DIA))


def completar(panel: pd.DataFrame) -> pd.DataFrame:
    """Logaritmo del precio, con los huecos cortos completados con el último precio."""
    return np.log(panel.ffill(limit=HUECO_MAXIMO))


def dias_siguientes(L: pd.DataFrame) -> pd.DatetimeIndex:
    """Los H días de mercado que vienen después del último con precios."""
    return pd.date_range(L.index[-1] + DIA, periods=H, freq=DIA)


def calcular_rasgos(L: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """Cada rasgo es una tabla con la forma de L y solo usa el día de la fila y los anteriores."""
    diario = L.diff()
    rasgos = {f"cambio_{k}": L - L.shift(k) for k in CAMBIOS}
    rasgos |= {f"volatilidad_{n}": diario.rolling(n, min_periods=m).std() for n, m in ((5, 3), (20, 10))}
    rasgos |= {f"distancia_{n}": L - L.rolling(n, min_periods=m).mean() for n, m in ((20, 10), (90, 30))}
    return rasgos | {f"producto_{k}": rasgos[f"cambio_{k}"].T.groupby(level="id_producto").transform("mean").T for k in (5, 20)}


def construir_muestras(L: pd.DataFrame, rasgos: dict, origenes: np.ndarray, reales: pd.DataFrame | None = None) -> pd.DataFrame:
    """
    Una fila por día de origen, serie y horizonte. Con `reales` (el panel sin completar) trae el cambio que ocurrió y solo
    los casos en que el DANE publicó ese precio: un hueco completado haría parecer que el precio no cambió.
    """
    dias = L.index.append(dias_siguientes(L))
    centrales, productos = (L.columns.get_level_values(n).to_numpy() for n in ("id_central", "id_producto"))
    precio, tablas = L.to_numpy(), {k: v.to_numpy(dtype=np.float32) for k, v in rasgos.items()}
    futuro = None if reales is None else np.log(reales.to_numpy())

    partes = []
    for h in range(1, H + 1):
        o = origenes if futuro is None else origenes[origenes + h < len(L)]
        sirve = np.isfinite(precio[o])
        if futuro is not None:
            cambio = futuro[o + h] - precio[o]
            sirve &= np.isfinite(cambio)
        i, serie = np.nonzero(sirve)
        origen, objetivo = o[i], dias[o[i] + h]
        angulo = 2 * np.pi * objetivo.day_of_year.to_numpy() / 365.25
        parte = {"origen": origen, "h": h, "base": precio[origen, serie], "id_central": centrales[serie], "id_producto": productos[serie],
                 "dia_semana": objetivo.day_of_week.to_numpy(), "epoca_sen": np.sin(angulo), "epoca_cos": np.cos(angulo),
                 **{k: t[origen, serie] for k, t in tablas.items()}}
        if futuro is not None:
            parte["cambio"] = cambio[i, serie]
        partes.append(pd.DataFrame(parte))
    return pd.concat(partes, ignore_index=True)


def _x(muestras: pd.DataFrame, L: pd.DataFrame) -> pd.DataFrame:
    x = muestras.drop(columns=["origen", "base", "cambio"], errors="ignore")
    return x.assign(**{c: pd.Categorical(x[c], categories=L.columns.unique(c)) for c in ("id_central", "id_producto")})


def _ajustar(muestras: pd.DataFrame, L: pd.DataFrame):
    from xgboost import XGBRegressor

    return XGBRegressor(**PARAMS).fit(_x(muestras, L), muestras["cambio"])


def _origenes_de_entrenamiento(L: pd.DataFrame, hasta: int | None = None) -> np.ndarray:
    """Los últimos ORIGENES días conocidos en la fila `hasta`; si falta, en la última."""
    fin = len(L) - 1 if hasta is None else hasta
    return np.arange(max(max(CAMBIOS), fin + 1 - ORIGENES), fin, PASO)


# ── Validación ──────────────────────────────────────────────────────────
def _cuantiles(errores: pd.DataFrame, columna: str) -> dict:
    """{producto: {horizonte: [p10, p90]}}. "todos" es para los productos con pocos casos."""
    def por(claves):
        return errores.groupby(claves)[columna].quantile([0.1, 0.9]).unstack()

    total = {"todos": {str(h): [f[0.1], f[0.9]] for h, f in por("h").iterrows()}}
    casos = errores.groupby(["id_producto", "h"]).size()
    for (producto, h), f in por(["id_producto", "h"])[casos >= MIN_CASOS].iterrows():
        total.setdefault(str(producto), {})[str(h)] = [f[0.1], f[0.9]]
    return total


def _rango(cuantiles: dict, producto: int, h: int) -> list[float]:
    return cuantiles.get(str(producto), {}).get(str(h)) or cuantiles["todos"][str(h)]


def _errores(grupos) -> pd.DataFrame:
    """Error absoluto medio del modelo y de la línea base. Es sobre logaritmos: 0,05 es cerca del 5 % del precio."""
    t = grupos.agg(n=("error", "size"), mae_modelo=("error", lambda e: e.abs().mean()), mae_naive=("cambio", lambda e: e.abs().mean()))
    return t.assign(mejora=1 - t["mae_modelo"] / t["mae_naive"].where(t["mae_naive"] > 0))


def validar(L: pd.DataFrame, rasgos: dict, panel: pd.DataFrame) -> dict:
    """Métricas fuera de muestra, por producto y por horizonte, y los errores con que se calculan los rangos."""
    T = len(L)
    prueba = construir_muestras(L, rasgos, np.arange(T - CORTES * VENTANA, T - 1), panel)
    cortes = []
    for k in range(CORTES):
        corte = T - (CORTES - k) * VENTANA - 1                                                 # último día que se conoce
        conocido = construir_muestras(L, rasgos, _origenes_de_entrenamiento(L, corte), panel)
        conocido = conocido[conocido["origen"] + conocido["h"] <= corte]                       # el precio futuro ya había ocurrido
        medir = prueba[prueba["origen"].between(corte + 1, corte + VENTANA)]
        if conocido.empty or medir.empty:
            continue
        estimado = _ajustar(conocido, L).predict(_x(medir, L))
        cortes.append(medir[["origen", "h", "id_producto", "cambio"]].assign(error=medir["cambio"] - estimado, corte=k))
        logger.info("Validación %s de %s: entrena hasta %s con %s casos y mide %s", k + 1, CORTES, L.index[corte].date(), len(conocido), len(medir))
    if not cortes:
        raise ErrorCarga("No hay historia suficiente para validar el pronóstico de precios.")
    casos = pd.concat(cortes, ignore_index=True)
    total = _errores(casos.groupby(np.zeros(len(casos)))).iloc[0]
    return {
        "backtest": {
            "folds": CORTES, "ventana_bdays": VENTANA, "n_test": int(total["n"]), "mae_log_modelo": total["mae_modelo"],
            "mae_log_naive": total["mae_naive"], "mejora_global": total["mejora"],
            "por_horizonte": _errores(casos.groupby("h")).reset_index()[["h", "mae_modelo", "mae_naive"]].to_dict("records"),
        },
        "publicado": probar_lo_publicado(casos), **_aprender(casos),
        "horizonte_max": H, "unidad_horizonte": "dias_habiles", "entrenado_hasta": f"{L.index[-1]:%Y-%m-%d}",
    }


def _aprender(casos: pd.DataFrame) -> dict:
    """Lo que la validación deja para pronosticar: desde qué día sirve el modelo en cada producto y qué tan grandes son los errores."""
    grupos = casos.groupby("id_producto")
    return {
        "por_producto": {str(p): {**f.to_dict(), "n": int(f["n"]), **desde_que_dia(grupos.get_group(p))} for p, f in _errores(grupos).iterrows()},
        "cuantiles_modelo": _cuantiles(casos, "error"), "cuantiles_naive": _cuantiles(casos, "cambio"),
    }


def desde_que_dia(casos: pd.DataFrame) -> dict:
    """
    Primer día en que conviene el modelo para un producto: de ahí al décimo reduce el error al menos MEJORA_MEDIA y ningún día falla
    más que repetir el último precio. `desde` es None si no hay ninguno. Decidir cada día por separado daba precios en zigzag.
    """
    suma = casos[["error", "cambio"]].abs().groupby(casos["h"]).sum()
    for h in suma.index:
        tramo = suma.loc[h:]
        mejora = 1 - tramo["error"].sum() / tramo["cambio"].sum()
        if mejora >= MEJORA_MEDIA and (tramo["error"] <= tramo["cambio"]).all():
            return {"desde": int(h), "mejora_desde": float(mejora), "confianza": "alta" if mejora >= MEJORA_ALTA else "media"}
    return {"desde": None, "mejora_desde": None, "confianza": "baja"}


def probar_lo_publicado(casos: pd.DataFrame) -> dict | None:
    """
    Error y cobertura de lo que se habría publicado en cada corte, decidiendo solo con los anteriores: elegir dónde usar el modelo y
    medirlo con los mismos casos lo haría ver mejor de lo que es. Los primeros CORTES_PREVIOS solo sirven para aprender. La cobertura debería
    ser 0,8; `por_corte` deja ver cuánto cambia de un mes a otro.
    """
    partes = []
    for k in sorted(casos["corte"].unique())[CORTES_PREVIOS:]:
        corte = casos[casos["corte"] == k].reset_index(drop=True)
        antes = casos[casos["corte"] < k]
        antes = antes[antes["origen"] + antes["h"] < corte["origen"].min()]      # al empezar el corte, esos precios ya se conocían
        d = decidir(_aprender(antes), corte)
        error = corte["error"].where(d["con_modelo"], corte["cambio"])
        partes.append(pd.DataFrame({"h": corte["h"], "corte": k, "mae_log_publicado": error.abs(), "mae_log_naive": corte["cambio"].abs(),
                                    "cobertura_p10_p90": error.between(d["p10"], d["p90"]), "parte_con_modelo": d["con_modelo"]}))
    if not partes:
        return None
    t = pd.concat(partes)
    total = t.drop(columns=["h", "corte"]).mean().to_dict()
    return {"n": len(t), **total, "mejora": 1 - total["mae_log_publicado"] / total["mae_log_naive"],
            "por_horizonte": t.drop(columns="corte").groupby("h").mean().reset_index().to_dict("records"),
            "por_corte": t.groupby("corte")["cobertura_p10_p90"].agg(n="size", cobertura_p10_p90="mean").reset_index().to_dict("records")}


def decidir(aprendido: dict, casos: pd.DataFrame) -> pd.DataFrame:
    """Si se publica el modelo, con qué confianza y con qué rango, para cada caso y en el mismo orden."""
    filas = []
    for p, h in casos[["id_producto", "h"]].drop_duplicates().itertuples(index=False):
        del_producto = aprendido["por_producto"].get(str(p), {"desde": None})       # sin validación, no hay modelo
        con_modelo = del_producto["desde"] is not None and h >= del_producto["desde"]
        filas.append((p, h, con_modelo, del_producto["confianza"] if con_modelo else "baja",
                      *_rango(aprendido["cuantiles_modelo" if con_modelo else "cuantiles_naive"], p, h)))
    decisiones = pd.DataFrame(filas, columns=["id_producto", "h", "con_modelo", "confianza", "p10", "p90"])
    return casos[["id_producto", "h"]].merge(decisiones, on=["id_producto", "h"], how="left")


# ── Pronóstico ──────────────────────────────────────────────────────────
def predecir(L: pd.DataFrame, rasgos: dict, panel: pd.DataFrame, metricas: dict) -> pd.DataFrame:
    """Ajusta el modelo con toda la historia y pronostica desde el último día con precios."""
    modelo = _ajustar(construir_muestras(L, rasgos, _origenes_de_entrenamiento(L), panel), L)
    f = construir_muestras(L, rasgos, np.array([len(L) - 1]))
    d = decidir(metricas, f)
    cambio = np.where(d["con_modelo"], modelo.predict(_x(f, L)), 0.0)
    ultimo_dia = panel.apply(pd.Series.last_valid_index)
    precio = np.exp(f["base"])
    return pd.DataFrame({
        "id_central": f["id_central"], "id_producto": f["id_producto"], "fecha_objetivo": dias_siguientes(L)[f["h"].to_numpy() - 1], "horizonte_dias": f["h"],
        "fecha_base": ultimo_dia.loc[list(zip(f["id_central"], f["id_producto"], strict=True))].to_numpy(), "precio_base_kg": precio,
        # El rango siempre contiene el valor central, aunque los errores de la validación estuvieran cargados hacia un lado.
        "precio_pred_kg": precio * np.exp(cambio), "p10_kg": precio * np.exp(cambio + np.minimum(d["p10"], 0)),
        "p90_kg": precio * np.exp(cambio + np.maximum(d["p90"], 0)),
        "metodo": np.where(d["con_modelo"], "xgboost", "naive"), "confianza": d["confianza"],
    })


def _version_vigente(engine):
    """(id_version, métricas) si la última validación es reciente."""
    with engine.connect() as conn:
        return conn.execute(text("""
            SELECT id_version, metricas_json FROM model_version
            WHERE nombre_modelo = :n AND activo AND fecha_entrenamiento > NOW() - CAST(:v AS INTERVAL)"""),
            {"n": NOMBRE, "v": VIGENCIA}).first()


def pronosticar(engine, revalidar: bool = False) -> pd.DataFrame:
    """Publica en pred_precio el pronóstico de todas las series con precios recientes, en lugar del anterior."""
    panel = construir_panel(pd.read_sql("SELECT id_central, id_producto, fecha, precio_prom_kg FROM fact_precio_diario", engine))
    L = completar(panel)
    rasgos = calcular_rasgos(L)
    vigente = None if revalidar else _version_vigente(engine)
    if vigente:
        id_version, metricas = vigente
    else:
        metricas = validar(L, rasgos, panel)
        with engine.begin() as conn:
            id_version = insertar(conn, NOMBRE, {
                "metricas": metricas, "fecha_corte": L.index[-1].date(), "fuentes": procedencia(engine, ["SIPSA-DIARIO"]),
                "commit_codigo": commit_actual(), "ejecucion": os.getenv("EJECUCION") or None})
        b, p = metricas["backtest"], metricas["publicado"]
        logger.info("Error del modelo %.2f %%; si el precio no cambiara, %.2f %% (%s casos)",
                    100 * b["mae_log_modelo"], 100 * b["mae_log_naive"], b["n_test"])
        if p:
            logger.info("Error de lo que se publica %.2f %%; si el precio no cambiara, %.2f %% (%s casos, cobertura %.1f %%)",
                        100 * p["mae_log_publicado"], 100 * p["mae_log_naive"], p["n"], 100 * p["cobertura_p10_p90"])
    pronostico = predecir(L, rasgos, panel, metricas).assign(id_version=id_version, generado_at=pd.Timestamp.now(tz="UTC"))
    # Cuántas series hay cambia de un día a otro, según los mercados que reporten: no se exige un mínimo.
    reemplazar(engine, "pred_precio", pronostico, minimo=0)
    logger.info("Pronóstico desde %s: %s", L.index[-1].date(), pronostico.groupby(["metodo", "confianza"]).size().to_dict())
    return pronostico


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    pronosticar(get_engine(), revalidar=True)
