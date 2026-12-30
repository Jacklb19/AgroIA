"""Precios diarios de punta a punta contra PostgreSQL: carga, bitácora, pronóstico, informe y vistas."""
from datetime import date

import numpy as np
import pandas as pd
import pytest

import models.train_precio_forecast as tf
import run_prices
from load import ingest_log, semilla_prueba
from load.load_precios import actualizar_catalogo, cargar_precios, ultima_fecha
from models.informe_precios import generar_informe
from tests.test_migraciones import crudo, sql

pytestmark = pytest.mark.db

MERCADO = "Ibagué, Plaza de prueba"
SIN_RANGO = (np.nan, np.nan)


@pytest.fixture
def base(bd):
    """La semilla, sin sus precios diarios: aquí se cargan otros."""
    semilla_prueba.cargar(bd)
    crudo(bd, "DELETE FROM pred_precio; DELETE FROM fact_precio_diario; DELETE FROM dim_producto_precio; DELETE FROM informe_precio_diario;"
              " DELETE FROM ingest_run; DELETE FROM model_version WHERE nombre_modelo = 'xgboost_precio_diario'")
    return bd


def _precios(promedio, fecha="2026-12-01", producto="Papa Parda", mercado=MERCADO, rango=(700.0, 1500.0)):
    return pd.DataFrame({"producto": [producto], "mercado": mercado, "fecha": pd.Timestamp(fecha), "grupo": "Tubérculos", "id_municipio": "73001",
                         "precio_min": rango[0], "precio_max": rango[1], "precio_promedio": promedio})


def test_el_servicio_web_manda_sobre_el_boletin(base):
    filas = "SELECT precio_min_kg, precio_prom_kg, fuente FROM fact_precio_diario ORDER BY fecha"
    assert cargar_precios(base, _precios(1000), "soap") == 1
    assert cargar_precios(base, _precios(1000), "soap") == 0                                    # repetir no cambia nada
    assert cargar_precios(base, _precios(1100, rango=SIN_RANGO), "excel") == 0                  # ya está el dato completo
    assert cargar_precios(base, _precios(1200, "2026-12-02", rango=SIN_RANGO), "excel") == 1
    assert sql(base, filas) == [(700, 1000, "soap"), (None, 1200, "excel")]
    assert (ultima_fecha(base), ultima_fecha(base, "soap")) == (date(2026, 12, 2), date(2026, 12, 1))
    assert cargar_precios(base, _precios(1200, "2026-12-02"), "soap") == 1                      # llega el completo
    assert cargar_precios(base, _precios(1050, rango=(np.nan, 1500)), "soap") == 1              # el DANE corrigió el dato
    assert sql(base, filas) == [(None, 1050, "soap"), (700, 1200, "soap")]


def test_un_mercado_y_un_producto_son_los_mismos_de_los_precios_mensuales(base):
    crudo(base, f"UPDATE dim_central_abastos SET nombre_central = '{MERCADO}', ciudad = 'Ibagué', nombre_departamento = NULL")
    cargar_precios(base, _precios(1000), "soap")
    assert sql(base, "SELECT nombre, p.nombre_normalizado, nombre_cultivo FROM dim_producto_precio p JOIN dim_cultivo USING (id_cultivo)") \
        == [("Papa parda", "PAPA PARDA", "Papa")]
    assert sql(base, "SELECT nombre_central, nombre_departamento FROM dim_central_abastos") == [(MERCADO, "TOLIMA")]


def test_el_boletin_no_crea_mercados_ni_productos(base):
    cargar_precios(base, _precios(1000), "soap")
    nuevos = pd.concat([_precios(1000, producto="Pitaya"), _precios(1000, mercado="Otra plaza")]).assign(fecha=pd.Timestamp("2026-12-02"))
    assert cargar_precios(base, nuevos, "excel") == 0
    assert sql(base, "SELECT COUNT(*) FROM dim_producto_precio") == [(1,)]


def test_el_catalogo_cuenta_lo_que_hay_en_la_tabla_venga_de_donde_venga(base):
    def catalogo():
        actualizar_catalogo(base)
        return tuple(sql(base, "SELECT periodo, filas_origen, calidad->'completitud_pct'->>'precio_min', sha256 FROM fuente_dato"
                               " WHERE id_fuente = 'SIPSA-DIARIO'")[0])

    crudo(base, "DELETE FROM fuente_dato WHERE id_fuente = 'SIPSA-DIARIO'")
    actualizar_catalogo(base)                                                                   # sin precios no hay nada que anotar
    assert sql(base, "SELECT COUNT(*) FROM fuente_dato WHERE id_fuente = 'SIPSA-DIARIO'") == [(0,)]
    cargar_precios(base, _precios(1000), "soap")
    assert catalogo()[:3] == ("2026-12-01 a 2026-12-01", 1, "100.0")
    cargar_precios(base, _precios(1200, "2026-12-02", rango=SIN_RANGO), "excel")
    con_boletin = catalogo()
    assert con_boletin[:3] == ("2026-12-01 a 2026-12-02", 2, "50.0") and catalogo() == con_boletin
    cargar_precios(base, _precios(1001), "soap")
    assert catalogo()[:3] == con_boletin[:3] and catalogo()[3] != con_boletin[3]                  # la huella cambia con un solo precio


def test_rehacer_los_informes_alcanza_a_los_que_ya_estaban(base):
    dias = [date(2026, 12, d) for d in (1, 2, 3)]
    cargar_precios(base, pd.concat([_precios(1000, d) for d in dias]), "soap")
    generar_informe(base, dias[0])
    crudo(base, "UPDATE informe_precio_diario SET payload = '{}'")
    run_prices.informar(base)
    guardados = "SELECT fecha, payload ? 'cobertura' FROM informe_precio_diario ORDER BY fecha"
    assert sql(base, guardados) == [(dias[0], False), (dias[2], True)]                           # cada día, solo el último
    run_prices.informar(base, rehacer=True)
    assert sql(base, guardados) == [(dias[0], True), (dias[2], True)]


def test_la_bitacora_guarda_el_error_y_la_vista_no_lo_muestra(base):
    with pytest.raises(ValueError), ingest_log.registrar_etapa(base, ingest_log.BOLETIN, "2026-12-01"):
        raise ValueError("detalle interno")
    assert sql(base, "SELECT status, error, finished_at IS NOT NULL FROM ingest_run") == [("error", "ValueError: detalle interno", True)]
    assert ingest_log.ultima_correcta(base, ingest_log.BOLETIN) is None
    vista = pd.read_sql("SELECT * FROM v_ingest_run", base)
    assert "error" not in vista.columns and vista["status"].tolist() == ["error"]


def test_se_pronostica_solo_si_entraron_precios(base):
    def etapa(fuente, filas):
        with ingest_log.registrar_etapa(base, fuente) as e:
            e.filas = filas

    assert ingest_log.pendiente(base, ingest_log.PRONOSTICO)
    etapa(ingest_log.BOLETIN, 5)
    etapa(ingest_log.PRONOSTICO, 10)
    assert not ingest_log.pendiente(base, ingest_log.PRONOSTICO)
    etapa(ingest_log.SERVICIO_WEB, 0)                            # se revisó y no había nada nuevo
    assert not ingest_log.pendiente(base, ingest_log.PRONOSTICO)
    etapa(ingest_log.SERVICIO_WEB, 3)
    assert ingest_log.pendiente(base, ingest_log.PRONOSTICO)


def test_de_los_precios_al_pronostico_y_al_informe(base, monkeypatch):
    monkeypatch.setattr(tf, "PARAMS", {**tf.PARAMS, "n_estimators": 10, "max_depth": 3})
    azar, fechas = np.random.default_rng(0), pd.bdate_range(end="2026-11-30", periods=320)
    precios = pd.concat([pd.DataFrame({"producto": p, "mercado": m, "fecha": fechas, "grupo": "Tubérculos", "id_municipio": "73001", "precio_min": 1.0,
                                       "precio_max": 9000.0, "precio_promedio": np.round(2000 * np.exp(np.cumsum(azar.normal(0, 0.01, 320))))})
        for p in ("Papa parda", "Yuca criolla") for m in (MERCADO, "Ibagué, Otra plaza")], ignore_index=True)
    cargar_precios(base, precios, "soap")
    actualizar_catalogo(base)

    assert len(tf.pronosticar(base)) == sql(base, "SELECT COUNT(*) FROM v_pronostico_precios")[0][0] == 4 * tf.H
    tf.pronosticar(base)                                        # la validación reciente se reutiliza
    tf.pronosticar(base, revalidar=True)
    # Cada modelo tiene su versión activa: la de precios no retira la del rendimiento.
    assert sql(base, "SELECT nombre_modelo, activo FROM model_version ORDER BY id_version") \
        == [("xgboost_pronostico", True), ("xgboost_precio_diario", False), ("xgboost_precio_diario", True)]
    assert sql(base, "SELECT COUNT(*), COUNT(DISTINCT id_version) FROM pred_precio") == [(4 * tf.H, 1)]
    assert sql(base, "SELECT nombre_producto FROM v_metricas_precios ORDER BY 1") == [("Papa parda",), ("Yuca criolla",)]

    dia = date(2026, 11, 30)
    informe = generar_informe(base, dia)
    assert informe["cobertura"]["series_con_dato"] == 4 and informe["por_departamento"][0]["departamento"] == "TOLIMA"
    generar_informe(base, dia)
    assert sql(base, "SELECT fecha, payload->'cobertura'->>'series_con_dato' FROM informe_precio_diario") == [(dia, "4")]


def test_ultimo_precio_y_sus_cambios(base):
    dias = {"2026-11-20": 800, "2026-11-23": 1000, "2026-11-27": 1000, "2026-11-30": 1100}
    cargar_precios(base, pd.concat([_precios(p, d) for d, p in dias.items()]), "soap")
    (fila,) = sql(base, "SELECT departamento, fecha, precio_prom_kg, precio_anterior, fecha_anterior, var_dia_pct, precio_7d, var_7d_pct FROM v_precio_actual")
    assert tuple(fila) == ("TOLIMA", date(2026, 11, 30), 1100, 1000, date(2026, 11, 27), pytest.approx(10), 1000, pytest.approx(10))
