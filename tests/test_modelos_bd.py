"""Las consultas de los modelos funcionan contra el esquema versionado."""
import pandas as pd
import pytest
from psycopg2 import IntegrityError

from load import semilla_prueba
from load.db import ErrorCarga
from models import build_features, train_alerta_climatica, train_pronostico, versiones
from tests.test_migraciones import DATOS, crudo, sql

pytestmark = pytest.mark.db


@pytest.fixture
def con_datos(bd):
    crudo(bd, DATOS)
    crudo(bd, "UPDATE dim_tiempo SET es_cierre_anual = TRUE; UPDATE fact_produccion_agricola SET area_sembrada_ha = 120")
    return bd


def test_consultas_de_los_modelos(con_datos):

    for consulta in [build_features._QUERY, train_alerta_climatica.CLIMA_MENSUAL_SQL, train_alerta_climatica.RENDIMIENTO_SQL]:
        assert not pd.read_sql(consulta, con_datos).empty
    prod = pd.read_sql(train_pronostico.CONSULTAS["prod"], con_datos)
    # Lo que no se cosechó no tiene rendimiento, y el resto sale de producción entre área.
    assert prod.sort_values(["id_municipio", "anio"])["rendimiento"].fillna(-1).tolist() == [-1, 5.13, 4.68]
    for consulta in train_pronostico.CONSULTAS.values():
        pd.read_sql(consulta, con_datos)


def test_el_oni_se_carga_con_su_nombre(con_datos):
    from load.load_facts import load_fact_alerta_enso

    load_fact_alerta_enso(con_datos, pd.DataFrame({
        "anio": [2024], "mes": [12], "fase_enso": ["La Niña"], "indice_oni": [-0.6]}))
    assert sql(con_datos, "SELECT fase_enso, indice_oni, es_sintetico FROM fact_alerta_enso") == [("La Niña", -0.6, False)]


def _version(valor):
    base = {"nombre_normalizado": "MAIZ", "id_municipio": "73268", "rendimiento_predicho": valor, "limite_inferior": 3.0, "limite_superior": 7.0}
    filas = pd.DataFrame([
        {**base, "anio": 2024, "tipo": "backtest", "escenario": "Real", "rendimiento_real": 4.68},
        {**base, "anio": 2025, "tipo": "pronostico", "escenario": "Neutral", "shap_top": '[{"feature": "historia", "shap": 0.1}]',
         "referencia_t_ha": 4.68, "referencia_anio": 2024}])
    fuentes = [{"nombre": "EVA", "referencia": "https://www.datos.gov.co/d/uejq-wxrr", "fecha_disponible": "2025-08-28"}]
    return {"metricas": {"modelo": {"mae": 1.0}}, "fecha_corte": "2025-12-30", "fuentes": fuentes, "commit_codigo": "a" * 40,
            "ejecucion": None, "filas": filas}


def test_publicar_reemplaza_la_version_activa_y_se_puede_volver(con_datos):
    primera, segunda = versiones.publicar(con_datos, _version(4.8)), versiones.publicar(con_datos, _version(5.1))
    activa = "SELECT id_version FROM model_version WHERE activo"
    assert sql(con_datos, activa) == [(segunda,)]
    assert sql(con_datos, "SELECT anio, tipo, rendimiento_real, rendimiento_predicho FROM v_predicciones_modelo ORDER BY anio") \
        == [(2024, "backtest", 4.68, 5.1), (2025, "pronostico", None, 5.1)]
    assert sql(con_datos, "SELECT referencia_t_ha, referencia_anio, prioridad_revision, fecha_corte::text FROM v_pronosticos") \
        == [(4.68, 2024, "Monitorear", "2025-12-30")]

    versiones.activar(con_datos, primera)
    assert sql(con_datos, activa) == [(primera,)]
    assert list(versiones.listar(con_datos)["filas"]) == [2, 2]
    with pytest.raises(ErrorCarga, match="no existe"):
        versiones.activar(con_datos, 999)
    assert sql(con_datos, activa) == [(primera,)]


def test_publicar_guarda_el_trabajo_que_entreno_la_version(con_datos, tmp_path, monkeypatch, capsys):
    """Lo escribe el propio entrenamiento. No se puede poner a mano al publicar: una versión local pasaría por una de ModelArts."""
    versiones.guardar_paquete({**_version(4.8), "ejecucion": "trabajo-123"}, tmp_path)
    monkeypatch.setattr(versiones, "get_engine", lambda: con_datos)
    monkeypatch.setattr("sys.argv", ["versiones", "publicar", str(tmp_path)])
    assert versiones.main() == 0
    assert sql(con_datos, "SELECT ejecucion, commit_codigo FROM model_version WHERE activo") == [("trabajo-123", "a" * 40)]
    assert "trabajo-123" in capsys.readouterr().out


def test_si_publicar_falla_sigue_la_version_anterior(con_datos):
    buena = versiones.publicar(con_datos, _version(4.8))
    mala = _version(5.0)
    mala["filas"]["id_municipio"] = "99999"          # no existe: la clave foránea lo rechaza a mitad de la transacción
    with pytest.raises(IntegrityError):
        versiones.publicar(con_datos, mala)
    with pytest.raises(ErrorCarga, match="QUINUA"):
        versiones.publicar(con_datos, {**_version(5.0), "filas": _version(5.0)["filas"].assign(nombre_normalizado="QUINUA")})
    assert sql(con_datos, "SELECT id_version, activo FROM model_version") == [(buena, True)]


def test_no_se_entrena_con_datos_sinteticos(bd):
    """La semilla trae producción inventada: sirve para probar la web, no para publicar un modelo."""
    semilla_prueba.cargar(bd)
    with pytest.raises(ValueError, match="Faltan en fuente_dato"):
        train_pronostico.cargar_datos(bd)


def test_las_alertas_usan_etiquetas_reales_y_no_el_indice(con_datos):
    """La versión anterior leía el ONI como si fuera SPI y llamaba "exceso de lluvias" a El Niño."""

    assert not hasattr(train_alerta_climatica, "_clasificar_tipo_evento")
    areas = pd.DataFrame({"area_cosechada_ha": [40, 70, 100], "area_sembrada_ha": [100, 100, 100]})
    assert list(train_alerta_climatica._etiquetar_por_ratio_perdida(areas)) == ["ALTO", "MEDIO", "BAJO"]
