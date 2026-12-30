"""Pruebas del modelo de pronóstico, sin base de datos."""
import json

import numpy as np
import pandas as pd
import pytest

from load.db import ErrorCarga
from models import train_pronostico as tp
from models import versiones

ANIOS = range(2015, 2026)


@pytest.fixture(scope="module")
def ctx():
    """Dos cultivos en 60 municipios. Una de cada tres cifras repite la del año anterior, como pasa en la EVA."""
    azar = np.random.default_rng(7)
    municipios = [f"{d:02d}{m:03d}" for d in (5, 25, 73) for m in range(1, 21)]
    filas = []
    for m in municipios:
        for cultivo, nivel in ((1, 4.0), (2, 20.0)):
            y = nivel
            for anio in ANIOS:
                if anio == ANIOS[0] or azar.random() > 1 / 3:
                    y = nivel * np.exp(0.6 * np.log(y / nivel) + azar.normal(0, 0.15))
                filas.append((m, cultivo, anio, 100.0, y))
    return {
        "prod": pd.DataFrame(filas, columns=["id_municipio", "id_cultivo", "anio", "area_cosechada_ha", "rendimiento"]),
        "muni": pd.DataFrame({"id_municipio": municipios, "dept_code": [int(m[:2]) for m in municipios],
                              "lat": 4.0, "lon": -75.0, "altitud": 500.0}),
        "cult": pd.DataFrame({"id_cultivo": [1, 2], "nombre_normalizado": ["MAIZ", "PAPA"], "permanente": 0}),
        "suelo": pd.DataFrame({"id_municipio": municipios, "id_cultivo": 1, "pct_alta": 50.0, "pct_no_apta": 10.0}),
        "clima": pd.DataFrame({"id_municipio": municipios, "lluvia_normal": 1400.0, "temperatura_normal": 26.0}),
        "oni": pd.DataFrame({"anio": ANIOS, "oni": np.sin(ANIOS)}),
        "fuentes": [{"nombre": "EVA", "referencia": "https://www.datos.gov.co/d/uejq-wxrr", "fecha_disponible": "2026-08-28"}],
        "fecha_corte": "2026-12-30",
    }


@pytest.fixture(scope="module")
def version(ctx):
    antes = tp.PARAMS.copy()
    tp.PARAMS.update(n_estimators=40, learning_rate=0.1)
    try:
        return tp.entrenar(ctx)
    finally:
        tp.PARAMS.update(antes)


# ── Nada del futuro ─────────────────────────────────────────────────────
@pytest.mark.parametrize("horizonte", tp.HORIZONTES)
def test_las_variables_no_cambian_si_cambia_el_futuro(ctx, horizonte):
    corte = 2023 - horizonte
    otro = ctx["prod"].copy()
    otro.loc[otro["anio"] > corte, "rendimiento"] *= 9
    pares = [tp.construir_features(tp.limpiar_objetivo(p, corte), ctx, 2023, horizonte) for p in (ctx["prod"], otro)]
    pd.testing.assert_frame_equal(*pares)


def test_las_variables_comparan_con_el_ultimo_rendimiento(ctx):
    prod = pd.DataFrame({"id_municipio": "73001", "id_cultivo": 1, "anio": [2020, 2021, 2022, 2023],
                         "area_cosechada_ha": 100.0, "rendimiento": [2.0, 4.0, 5.0, 99.0]})
    f = tp.construir_features(prod, ctx, anio=2023, horizonte=1).iloc[0]
    assert (f["ultimo"], f["anio_ultimo"], f["antiguedad"], f["anios_con_dato"]) == (5.0, 2022, 0, 3)
    assert f["vs_hace_1"] == pytest.approx(np.log(4 / 5))
    assert f["vs_hace_2"] == pytest.approx(np.log(2 / 5))
    assert f["vs_mediana"] == pytest.approx(np.log(4 / 5))


def test_no_se_pronostica_lo_que_ya_no_se_cosecha(ctx):
    prod = pd.DataFrame({"id_municipio": ["73001", "73002"], "id_cultivo": 1, "anio": [2023, 2024],
                         "area_cosechada_ha": 100.0, "rendimiento": 5.0})
    assert list(tp.construir_features(prod, ctx, anio=2026, horizonte=1)["id_municipio"]) == ["73002"]


# ── Limpieza ────────────────────────────────────────────────────────────
def test_limpiar_objetivo_descarta_imposibles():
    p = pd.DataFrame({"id_municipio": "a", "id_cultivo": 1, "anio": range(2010, 2022), "area_cosechada_ha": 10.0,
                      "rendimiento": [*np.linspace(4.5, 5.5, 11), 900.0]})
    limpio = tp.limpiar_objetivo(p, 2021)["rendimiento"]
    assert np.isnan(limpio.iloc[-1]) and limpio.iloc[:-1].notna().all()


def test_limpiar_objetivo_detecta_area_desplomada():
    """Área que cae a una fracción y rendimiento que se dispara: error de reporte (caso Puerto Concordia)."""
    p = pd.DataFrame({"id_municipio": "50450", "id_cultivo": 19, "anio": range(2019, 2025),
                      "area_cosechada_ha": [766, 606, 611, 70, 164.5, 100], "rendimiento": [5.1, 6.4, 7.0, 37.1, 21.6, 31.9]})
    limpio = tp.limpiar_objetivo(p, 2024)["rendimiento"]
    assert limpio.iloc[:3].notna().all() and limpio.iloc[3:].isna().all()


# ── Rango ───────────────────────────────────────────────────────────────
def test_el_rango_se_calibra_con_las_cifras_que_cambiaron():
    cambiaron = pd.DataFrame({"cambio": np.linspace(-1, 1, 1000), "c_inf": -0.5, "c_sup": 0.5, "repetida": False})
    repetidas = pd.DataFrame({"cambio": 0.0, "c_inf": -0.5, "c_sup": 0.5, "repetida": True}, index=range(5000))
    ajuste = tp.ajuste_del_rango(pd.concat([cambiaron, repetidas]))
    assert ajuste == pytest.approx(0.4, abs=0.01)
    assert cambiaron["cambio"].between(-0.5 - ajuste, 0.5 + ajuste).mean() == pytest.approx(0.9, abs=0.01)


def test_el_valor_central_siempre_deja_margen_en_el_rango(ctx, monkeypatch):
    panel = tp.limpiar_objetivo(ctx["prod"], 2025)
    tr = tp.ejemplos(panel, ctx, 1, 2025)
    modelo = tp.Modelo(tr)
    # Los cuantiles se predicen aparte: aquí quedan todos por debajo del valor central.
    monkeypatch.setattr(modelo, "rango", type("Rango", (), {"predict": lambda self, x: np.tile([-9.0, -8.0], (len(x), 1))})())
    p = modelo.predecir(tr)
    assert (p["c_sup"] == p["c"]).all() and (p["c_inf"] == -9).all()
    t = tp.a_toneladas(p, 0.1)
    np.testing.assert_allclose(t["lim_sup"] / t["yhat"], np.exp(0.1), rtol=1e-6)


# ── Versión completa ────────────────────────────────────────────────────
def test_la_version_se_puede_publicar(version):
    f = version["filas"]
    assert versiones.revisar(version) == []
    futuro = f[f["tipo"] == "pronostico"]
    assert sorted(futuro["anio"].unique()) == [2026, 2027]
    assert set(futuro["escenario"]) == set(tp.ESCENARIOS)
    assert (futuro["referencia_anio"] == 2025).all()
    # 2022 solo calibra el rango de los años siguientes.
    assert sorted(f.loc[f["tipo"] == "backtest", "anio"].unique()) == [2023, 2024, 2025]
    factores = json.loads(futuro["shap_top"].iloc[0])
    assert len(factores) == 3 and {x["feature"] for x in factores} <= {*tp.GRUPOS, "oni"}


def test_los_escenarios_parten_del_mismo_valor_central(version):
    f = version["filas"].query("tipo == 'pronostico'")
    y = f.pivot(index=["nombre_normalizado", "id_municipio", "anio"], columns="escenario", values="rendimiento_predicho")
    efecto = np.log(y.div(y["Neutral"], axis=0))
    assert efecto["El Niño"].abs().max() > 0
    # El efecto no depende del horizonte: con menos años, el modelo a dos años lo confundía con el año.
    np.testing.assert_allclose(efecto.xs(2026, level="anio"), efecto.xs(2027, level="anio"), atol=1e-6)
    # El rango se mueve con su valor central.
    superior = f.pivot(index=["nombre_normalizado", "id_municipio", "anio"], columns="escenario", values="limite_superior")
    np.testing.assert_allclose(np.log(superior.div(superior["Neutral"], axis=0)), efecto, atol=1e-6)
    neutral = f[f["escenario"] == "Neutral"]["shap_top"].map(json.loads)
    assert not any(x["feature"] == "oni" for factores in neutral for x in factores)


def test_las_metricas_son_del_ultimo_anio_y_en_los_mismos_casos(version):
    m = version["metricas"]
    assert m["validacion"].startswith("Año 2025")
    assert m["ajuste"]["anios"] == [2022, 2023, 2024]
    assert {r["n"] for r in m["referencias"].values()} == {m["modelo"]["n"]}
    assert 0.2 < m["cifras_repetidas"] < 0.5
    assert m["actualizadas"]["modelo"]["n"] == round(m["modelo"]["n"] * (1 - m["cifras_repetidas"]))
    assert m["actualizadas"]["cobertura_rango_90"] > 0.75
    assert m["con_descartadas"]["modelo"]["n"] >= m["modelo"]["n"]
    # A un año se calibra desde 2022. A dos, el primer año con qué calibrar es 2024: entonces se conocía el error de 2022.
    assert [(c["horizonte"], c["anio"]) for c in m["cobertura_por_anio"]] == [(1, 2023), (1, 2024), (1, 2025), (2, 2024), (2, 2025)]
    assert sum(x["peso"] for x in m["importancia"]) == pytest.approx(1, abs=0.01)


def test_la_version_viaja_como_archivos(version, tmp_path):
    versiones.guardar_paquete(version, tmp_path / "v")
    vuelta = versiones.leer_paquete(tmp_path / "v")
    pd.testing.assert_frame_equal(vuelta.pop("filas"), version["filas"])
    assert vuelta["metricas"] == json.loads(json.dumps(version["metricas"])) and vuelta["fuentes"] == version["fuentes"]


def _filas(cambiar):
    return lambda v: {**v, "filas": cambiar(v["filas"].copy())}


DANOS = {
    "no contienen su pronóstico": _filas(lambda f: f.assign(limite_superior=f["rendimiento_predicho"] * 0.5)),
    "3 filas con claves repetidas": _filas(lambda f: pd.concat([f, f.head(3)])),
    "no están en t/ha": _filas(lambda f: f.assign(rendimiento_predicho=f["rendimiento_predicho"] * 1000)),
    "1 filas con valores vacíos": _filas(lambda f: f.assign(limite_inferior=f["limite_inferior"].where(f.index > 0))),
    "sin referencia anterior": _filas(lambda f: f.assign(referencia_anio=f["anio"])),
    "pronóstico neutral": _filas(lambda f: f[f["escenario"] != "Neutral"]),
    "posterior a la fecha de corte": lambda v: {**v, "fecha_corte": "2026-01-01"},
    "no dice de qué fuentes sale": lambda v: {**v, "fuentes": []},
}


@pytest.mark.parametrize("problema", DANOS)
def test_una_version_danada_no_se_publica(version, problema):
    with pytest.raises(ErrorCarga, match=problema):
        versiones.publicar(None, DANOS[problema](version))
