"""Pronóstico e informe de los precios diarios, sobre series inventadas. Sin red ni base de datos."""
import re
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

import models.train_precio_forecast as tf
from load.db import ErrorCarga
from models.informe_precios import ANTERIOR, LISTAS, SEMANA, calcular_informe


def _historia(dias=320, series=((1, 10), (2, 10), (1, 20)), huecos=0.0):
    azar = np.random.default_rng(0)
    fechas = pd.bdate_range("2024-01-01", periods=dias)
    partes = [pd.DataFrame({"id_central": c, "id_producto": p, "fecha": fechas,
                            "precio_prom_kg": 2000 * (1 + i) * np.exp(np.cumsum(azar.normal(0, 0.02, dias)))})
              for i, (c, p) in enumerate(series)]
    df = pd.concat(partes, ignore_index=True)
    return df[azar.random(len(df)) >= huecos]


RANGOS = {"todos": {str(h): [-0.05, 0.05] for h in range(1, tf.H + 1)}}


@pytest.fixture(autouse=True)
def modelo_pequeno(monkeypatch):
    monkeypatch.setattr(tf, "PARAMS", {**tf.PARAMS, "n_estimators": 10, "max_depth": 3})


def test_el_panel_solo_tiene_dias_habiles_y_series_con_historia():
    df = _historia()
    corta = df[(df["id_central"] == 1) & (df["id_producto"] == 10)].head(50).assign(id_central=9)
    sabado = pd.DataFrame({"id_central": [1], "id_producto": [10], "fecha": [pd.Timestamp("2024-01-06")], "precio_prom_kg": [1.0]})
    panel = tf.construir_panel(pd.concat([df, corta, sabado]))
    assert list(panel.columns) == [(1, 10), (1, 20), (2, 10)] and (panel.index.day_of_week < 5).all()
    with pytest.raises(ErrorCarga, match="historial"):
        tf.construir_panel(corta)


def test_los_rasgos_no_ven_el_futuro():
    panel = tf.construir_panel(_historia())
    L = tf.completar(panel)
    origen = np.array([100])
    m = tf.construir_muestras(L, tf.calcular_rasgos(L), origen, panel)
    fila = m[(m["h"] == 3) & (m["id_central"] == 1) & (m["id_producto"] == 10)].iloc[0]
    assert fila["cambio"] == pytest.approx(L[(1, 10)].iloc[103] - L[(1, 10)].iloc[100])
    assert fila["cambio_1"] == pytest.approx(L[(1, 10)].iloc[100] - L[(1, 10)].iloc[99], abs=1e-6)

    otro = panel.copy()
    otro.iloc[101:] *= 5
    L2 = tf.completar(otro)
    m2 = tf.construir_muestras(L2, tf.calcular_rasgos(L2), origen, otro)
    pd.testing.assert_frame_equal(m.drop(columns="cambio"), m2.drop(columns="cambio"))


def test_solo_se_mide_contra_precios_publicados():
    """Un hueco completado con el último precio parecería un día en que el precio no cambió: favorece a la línea base."""
    panel = tf.construir_panel(_historia())
    panel.iloc[102, 0] = np.nan
    L = tf.completar(panel)
    assert np.isfinite(L.iloc[102, 0])
    m = tf.construir_muestras(L, tf.calcular_rasgos(L), np.array([100]), panel)
    assert m.groupby("h").size().tolist() == [3, 2, *[3] * 8]


def test_cada_corte_entrena_con_lo_que_ya_habia_ocurrido(monkeypatch):
    monkeypatch.setattr(tf, "MIN_CASOS", 10)
    panel = tf.construir_panel(_historia(huecos=0.05))
    L = tf.completar(panel)
    ajustar, ultimos = tf._ajustar, []
    monkeypatch.setattr(tf, "_ajustar", lambda m, L: ultimos.append((m["origen"] + m["h"]).max()) or ajustar(m, L))
    metricas = tf.validar(L, tf.calcular_rasgos(L), panel)
    T = len(L)
    assert all(u <= T - (tf.CORTES - k) * tf.VENTANA - 1 for k, u in enumerate(ultimos)) and len(ultimos) == tf.CORTES
    b = metricas["backtest"]
    assert b["n_test"] == sum(p["n"] for p in metricas["por_producto"].values()) > 0
    assert b["mejora_global"] == pytest.approx(1 - b["mae_log_modelo"] / b["mae_log_naive"])
    assert len(b["por_horizonte"]) == tf.H and 0 < metricas["publicado"]["cobertura_p10_p90"] <= 1
    assert set(metricas["por_producto"]) == {"10", "20"} and set(metricas["cuantiles_modelo"]) == {"todos", "10", "20"}


def test_lo_publicado_se_prueba_con_casos_que_no_sirvieron_para_decidir(monkeypatch):
    """En los primeros cortes el modelo acierta siempre y en el último falla: se habría publicado, y el error tiene que verse."""
    monkeypatch.setattr(tf, "MIN_CASOS", 1)
    monkeypatch.setattr(tf, "CORTES_PREVIOS", 1)
    casos = pd.DataFrame({"h": 1, "id_producto": 10, "origen": [0, 20, 40], "corte": [0, 1, 2], "cambio": 0.1, "error": [0.01, -0.01, 0.3]})
    prueba = tf.probar_lo_publicado(casos)
    dia, = prueba.pop("por_horizonte")
    assert prueba.pop("por_corte") == [{"corte": 1, "n": 1, "cobertura_p10_p90": 0.0}, {"corte": 2, "n": 1, "cobertura_p10_p90": 0.0}]
    assert dia.pop("h") == 1 and dia == pytest.approx({c: prueba[c] for c in dia}) and len(dia) == 4
    assert prueba == pytest.approx({"n": 2, "mae_log_publicado": 0.155, "mae_log_naive": 0.1, "mejora": -0.55, "parte_con_modelo": 1,
                                    "cobertura_p10_p90": 0.0})
    assert tf.probar_lo_publicado(casos.head(1)) is None


def test_el_rango_no_aprende_de_precios_que_aun_no_se_conocian(monkeypatch):
    """El último caso del primer corte se cumple dentro del segundo: su error enorme no puede ensanchar el rango."""
    monkeypatch.setattr(tf, "MIN_CASOS", 1)
    monkeypatch.setattr(tf, "CORTES_PREVIOS", 1)
    casos = pd.DataFrame({"h": 5, "id_producto": 10, "origen": [1, 2, 19, 20, 21], "corte": [0, 0, 0, 1, 1], "cambio": [0.1, -0.1, 9, 0.5, 0.05],
                          "error": [0.1, -0.1, 9, 0.5, 0.05]})
    assert tf.probar_lo_publicado(casos)["cobertura_p10_p90"] == 0.5


def test_el_rango_resiste_que_unos_meses_sean_mas_movidos(monkeypatch):
    """Los errores cambian de tamaño de un corte a otro, como en el mercado: en conjunto contiene cerca de 8 de cada 10."""
    monkeypatch.setattr(tf, "MIN_CASOS", 10)
    azar = np.random.default_rng(1)
    n = tf.CORTES * 600
    cambio = azar.standard_t(4, n) * 0.05 * np.repeat(np.tile([1.2, 0.8, 1.0], tf.CORTES // 3), 600)
    casos = pd.DataFrame({"h": np.arange(n) % 2 + 1, "id_producto": 10, "origen": np.arange(n), "corte": np.repeat(np.arange(tf.CORTES), 600), "cambio": cambio, "error": cambio * 1.1})
    prueba = tf.probar_lo_publicado(casos)
    assert len(prueba["por_corte"]) == tf.CORTES - tf.CORTES_PREVIOS and prueba["n"] == 600 * len(prueba["por_corte"])
    assert 0.76 <= prueba["cobertura_p10_p90"] <= 0.84


@pytest.mark.parametrize("mejoras, desde, confianza", [
    ([0.2] * 10, 1, "alta"),
    ([-0.1, 0.0, *[0.08] * 8], 2, "media"),              # el segundo día empata, pero en conjunto sí conviene
    ([0.3, 0.3, 0.3, -0.01, *[0.07] * 6], 5, "media"),   # no se salta el cuarto: el modelo entra cuando ya no vuelve a perder
    ([0.3] * 9 + [-0.01], None, "baja"),                 # al final pierde: no hay un día desde el que convenga
    ([0.04] * 10, None, "baja"),
])
def test_el_modelo_se_usa_desde_un_dia_en_adelante(mejoras, desde, confianza):
    """Un pronóstico que alterna entre el modelo y el último precio sube y baja por la selección, no por el mercado."""
    casos = pd.DataFrame({"h": range(1, 11), "id_producto": 10, "cambio": -0.1, "error": [0.1 * (1 - m) for m in mejoras]})
    producto = tf.desde_que_dia(casos)
    assert (producto["desde"], producto["confianza"]) == (desde, confianza)
    d = tf.decidir({"por_producto": {"10": producto}, "cuantiles_modelo": RANGOS, "cuantiles_naive": RANGOS}, casos)
    assert d["con_modelo"].tolist() == [desde is not None and h >= desde for h in casos["h"]]
    assert set(d.loc[~d["con_modelo"], "confianza"]) <= {"baja"} and set(d.loc[d["con_modelo"], "confianza"]) <= {confianza}


@pytest.mark.parametrize("ultimo, faltan, estan", [
    ("2026-12-29", ["2027-01-01"], ["2026-12-30", "2026-12-31", "2027-01-04", "2027-01-11"]),       # el 11 es festivo y hay mercado
    ("2026-03-30", ["2026-04-02", "2026-04-03"], ["2026-03-31", "2026-04-01", "2026-04-06"]),
    ("2026-12-18", ["2026-12-25", "2027-01-01"], ["2026-12-24", "2026-12-28"]),
])
def test_no_se_pronostican_los_dias_sin_mercado(ultimo, faltan, estan):
    dias = tf.dias_siguientes(pd.DataFrame(index=[pd.Timestamp(ultimo)])).strftime("%Y-%m-%d").tolist()
    assert len(dias) == tf.H and set(estan) <= set(dias) and not set(faltan) & set(dias)


def test_el_historial_tampoco_cuenta_los_dias_sin_mercado():
    """Si contaran, el cambio «a un día» del 24 al 26 de diciembre se mediría como de dos."""
    panel = tf.construir_panel(_historia())
    assert not {pd.Timestamp("2024-03-28"), pd.Timestamp("2024-03-29"), pd.Timestamp("2024-12-25")} & set(panel.index)
    assert {pd.Timestamp("2024-05-01"), pd.Timestamp("2024-07-01")} <= set(panel.index)


def test_donde_el_modelo_no_mejora_se_repite_el_ultimo_precio():
    panel = tf.construir_panel(_historia())
    panel.iloc[-1, 0] = np.nan                                  # (1, 10) no reportó el último día
    L = tf.completar(panel)
    p = tf.predecir(L, tf.calcular_rasgos(L), panel, {
        "por_producto": {"10": {"desde": None, "confianza": "baja"}, "20": {"desde": 2, "confianza": "alta"}},
        "cuantiles_modelo": RANGOS, "cuantiles_naive": RANGOS})
    assert len(p) == 3 * tf.H and p["fecha_objetivo"].min() > L.index[-1] and (p["fecha_objetivo"].dt.day_of_week < 5).all()

    sin_mejora = p[(p["id_producto"] == 10) & (p["id_central"] == 1)]
    assert set(sin_mejora["metodo"]) == {"naive"} and set(sin_mejora["confianza"]) == {"baja"}
    assert sin_mejora["precio_pred_kg"].tolist() == pytest.approx([panel[(1, 10)].iloc[-2]] * tf.H)
    assert set(sin_mejora["fecha_base"]) == {panel.index[-2]}
    con_mejora = p[p["id_producto"] == 20].sort_values("horizonte_dias")
    assert list(con_mejora["metodo"]) == ["naive"] + ["xgboost"] * 9 and list(con_mejora["confianza"]) == ["baja"] + ["alta"] * 9
    assert ((p["p10_kg"] < p["precio_pred_kg"]) & (p["precio_pred_kg"] < p["p90_kg"])).all()


# ── Informe del día ─────────────────────────────────────────────────────
HOY = date(2026, 9, 18)
MERCADOS = {1: ("Pasto, El Potrerillo", "NARIÑO"), 2: ("Bogotá, D.C., Corabastos", "BOGOTÁ, D.C."), 3: ("Cali, Cavasa", "VALLE DEL CAUCA")}


def _precios(*series):
    """Cada serie: mercado, producto y {días antes de hoy: precio}."""
    return pd.DataFrame([{"id_central": c, "mercado": MERCADOS[c][0], "departamento": MERCADOS[c][1], "id_producto": hash(p), "producto": p,
                          "fecha": pd.Timestamp(HOY - timedelta(days=dias)), "precio_prom_kg": precio}
                         for c, p, dias_y_precios in series for dias, precio in dias_y_precios.items()])


@pytest.fixture
def informe():
    return calcular_informe(_precios(
        (1, "Papa criolla", {0: 2200, 1: 2000, 7: 2750}), (2, "Papa criolla", {0: 3000, 1: 3000, 7: 3000}),
        (3, "Papa criolla", {0: 4000, 1: 4000, 7: 4000}), (1, "Tomate", {0: 1500, 1: 2000}),
        (2, "Lulo", {0: 5000, **{d: 1000 + d % 3 * 10 for d in range(1, 31)}}),
        (3, "Yuca", {3: 800, 4: 800}), (3, "Coco", {90: 3000})), HOY)       # Yuca no reportó hoy y Coco ya no se reporta


def test_informe_del_dia(informe):
    assert informe["cobertura"] == {"series_activas": 6, "series_con_dato": 5, "mercados_activos": 3, "mercados_con_dato": 3}
    assert [(f["producto"], f["var_pct"]) for f in informe["mayores_subidas_dia"]] == [("Lulo", 395.0), ("Papa criolla", 10.0)]
    assert [(f["producto"], f["var_pct"]) for f in informe["mayores_bajadas_dia"]] == [("Tomate", -25.0)]
    assert [(f["mercado"], f["var_pct"]) for f in informe["mayores_bajadas_7d"]] == [("Pasto, El Potrerillo", -20.0)]
    (brecha,) = informe["brecha_entre_mercados"]                             # los demás se venden en menos de tres mercados
    assert (brecha["mas_barato"]["precio"], brecha["mas_caro"]["precio"], brecha["brecha_pct"]) == (2200, 4000, 81.8)
    (atipico,) = informe["atipicos"]
    assert atipico["producto"] == "Lulo" and atipico["z"] > 3 and atipico["promedio_45d"] == 1010
    narino = next(d for d in informe["por_departamento"] if d["departamento"] == "NARIÑO")
    assert (narino["series"], narino["suben_dia"], narino["bajan_dia"]) == (2, 1, 1)


def test_sin_precios_ese_dia_el_informe_queda_vacio():
    informe = calcular_informe(_precios((1, "Papa criolla", {5: 2000})), HOY)
    assert informe["cobertura"]["series_con_dato"] == 0 and all(informe[lista] == [] for lista in LISTAS)


def test_un_precio_viejo_no_sirve_para_medir_el_cambio_del_dia():
    informe = calcular_informe(_precios((1, "Papa criolla", {0: 2000, 20: 1000})), HOY)
    assert informe["mayores_subidas_dia"] == informe["mayores_subidas_7d"] == []


def test_atipicos_salen_todos_y_se_comparan_con_los_45_dias_anteriores():
    previos = {50: 90_000} | {d: 1000 + 100 * (d % 2) for d in range(1, 46)}
    informe = calcular_informe(_precios(*[(1 + i % 3, f"Producto {i}", {0: 3000 + 100 * i} | previos) for i in range(12)]), HOY)
    assert [f["producto"] for f in informe["atipicos"]] == [f"Producto {i}" for i in range(11, -1, -1)]    # del más alejado al menos
    assert {f["promedio_45d"] for f in informe["atipicos"]} == {1051}                                      # ni el de hoy ni el de hace 50 días


def test_un_mercado_que_reporta_cada_semana_si_tiene_dato_anterior():
    informe = calcular_informe(_precios((1, "Papa criolla", {0: 2200, 7: 2000}), (2, "Papa criolla", {0: 2200, 8: 2000})), HOY)
    assert [(f["mercado"], f["var_pct"]) for f in informe["mayores_subidas_dia"]] == [("Pasto, El Potrerillo", 10.0)]
    assert sum(d["suben_dia"] for d in informe["por_departamento"]) == 1


def test_el_informe_y_la_lista_de_la_web_comparan_con_los_mismos_dias():
    lista = (Path(__file__).parents[1] / "web" / "lib" / "precios.js").read_text(encoding="utf-8")
    plazos = {nombre: (int(hasta), int(desde)) for nombre, desde, hasta in re.findall(r"(HACE_\w+) = antes\((\d+), (\d+)\)", lista)}
    assert (plazos["HACE_UN_DIA"], plazos["HACE_UNA_SEMANA"]) == (ANTERIOR, SEMANA)
