"""La carga de datos contra un PostgreSQL real: qué pasa cuando algo llega mal, y que los tableros salgan completos."""
from datetime import date

import pandas as pd
import pytest
from sqlalchemy import create_engine, text

import run_pipeline
from load import load_facts as fact
from load import semilla_prueba
from load.db import ErrorCarga, reemplazar
from load.fuentes import procedencia, registrar
from validate.auditar_nulos import LLAVES, auditar, meses_con_huecos, repetidas

pytestmark = pytest.mark.db


@pytest.fixture
def sembrada(bd):
    semilla_prueba.cargar(bd)
    return bd


def _uno(engine, consulta):
    with engine.connect() as conn:
        return conn.execute(text(consulta)).scalar()


def _produccion(anios, municipio="73268", cultivo="Maíz"):
    return pd.DataFrame([(municipio, cultivo, a, 10.0, 10.0, 50.0, 5.0) for a in anios], columns=[
        "id_municipio", "cultivo", "anio", "area_sembrada_ha", "area_cosechada_ha", "produccion_total_ton", "rendimiento_t_ha"])


def test_reemplazar_protege_de_una_descarga_incompleta(sembrada):
    antes = _uno(sembrada, "SELECT COUNT(*) FROM fact_produccion_agricola")
    with pytest.raises(ErrorCarga, match="no se reemplaza nada"):
        reemplazar(sembrada, "fact_produccion_agricola", pd.DataFrame({"id_municipio": ["73268"], "id_cultivo": [1], "id_tiempo": [1]}))
    assert _uno(sembrada, "SELECT COUNT(*) FROM fact_produccion_agricola") == antes


def test_reemplazar_solo_escribe_lo_que_cambia(sembrada):
    """Una fila que se borra y se vuelve a insertar ocupa el doble. Los vacíos iguales tampoco son un cambio."""
    carga = create_engine(sembrada.url, connect_args={"options": "-c role=alpa_carga"})      # el rol de la actualización automática
    columnas = ["id_central", "id_producto", "id_cultivo", "id_tiempo", "precio_min_cop_kg", "precio_max_cop_kg", "precio_promedio_cop_kg"]
    with sembrada.begin() as conn:
        conn.execute(text("UPDATE fact_precios_mayoristas SET precio_min_cop_kg = NULL"))
    consulta = f"SELECT xmin::text AS escrita, {', '.join(columnas)} FROM fact_precios_mayoristas ORDER BY id_producto"
    antes = pd.read_sql(consulta, sembrada)
    reemplazar(carga, "fact_precios_mayoristas", antes[columnas])
    pd.testing.assert_frame_equal(pd.read_sql(consulta, sembrada), antes)

    cambio = antes[columnas].copy()
    cambio.loc[0, "precio_promedio_cop_kg"] += 0.1
    cambio.loc[1, "id_tiempo"] -= 1
    reemplazar(carga, "fact_precios_mayoristas", cambio)
    carga.dispose()
    despues = pd.read_sql(consulta, sembrada)
    pd.testing.assert_frame_equal(despues[columnas], cambio)
    assert (despues["escrita"] != antes["escrita"]).all()


def test_ninguna_tabla_acepta_una_carga_a_medias_por_defecto(sembrada):
    """La aptitud, los insumos y la lluvia de estaciones aceptaban cualquier cantidad de filas."""
    insumos = pd.DataFrame({"anio": [2025], "mes": [1], "tipo_insumo": ["Fertilizantes"], "nombre_insumo": ["Urea"], "indice": [100.0]})
    antes = _uno(sembrada, "SELECT COUNT(*) FROM fact_precios_insumos")
    with pytest.raises(ErrorCarga, match="aceptar-menos"):
        fact.load_fact_precios_insumos(sembrada, insumos)
    assert _uno(sembrada, "SELECT COUNT(*) FROM fact_precios_insumos") == antes
    fact.load_fact_precios_insumos(sembrada, insumos, minimo=0)
    assert 0 < _uno(sembrada, "SELECT COUNT(*) FROM fact_precios_insumos") < antes


def test_la_produccion_reemplaza_solo_los_anios_que_trae(sembrada):
    total = "SELECT COUNT(*) FROM fact_produccion_agricola f JOIN dim_tiempo USING (id_tiempo) WHERE anio {}"
    otros = _uno(sembrada, total.format("<> 2025"))
    nuevos = _produccion([2025])
    nuevos = pd.concat([nuevos.assign(id_municipio=m) for m in ("73268", "73671", "73275", "73001", "63001", "05059")]
                       + [nuevos.assign(cultivo=c) for c in ("Arroz", "Papa", "Papaya", "Café")])
    fact.load_fact_produccion(sembrada, nuevos)
    assert _uno(sembrada, total.format("<> 2025")) == otros
    assert _uno(sembrada, total.format("= 2025")) == 10


def test_un_cultivo_desconocido_detiene_la_carga(sembrada):
    with pytest.raises(ErrorCarga, match="no tienen id_cultivo.*QUINUA"):
        fact.load_fact_produccion(sembrada, _produccion([2025], cultivo="Quinua"))


def test_el_manifiesto_guarda_procedencia_y_calidad(sembrada, monkeypatch):
    df = pd.DataFrame({"mes": [1, 1, 2], "valor": [1.0, None, 3.0]})
    registrar(sembrada, "ONI", df, "2026", ["mes"])
    with sembrada.connect() as conn:
        f = conn.execute(text("SELECT * FROM fuente_dato WHERE id_fuente = 'ONI'")).mappings().one()
    assert (f["filas_origen"], f["es_sintetico"], len(f["sha256"])) == (3, False, 64)
    assert f["calidad"] == {"completitud_pct": {"mes": 100.0, "valor": 66.67}, "duplicados": 1}
    fuente = procedencia(sembrada, ["ONI"])[0]
    assert (fuente["nombre"], fuente["fecha_es_consulta"]) == (f["nombre"], True)      # el ONI no declara versión
    registrar(sembrada, "ONI", df, "2026", ["mes"], version=date(2026, 1, 15))
    fuente = procedencia(sembrada, ["ONI"])[0]
    assert (fuente["fecha_disponible"], fuente["fecha_es_consulta"]) == ("2026-01-15", False)
    with pytest.raises(ValueError, match="relleno"):         # una fuente sintética no respalda un modelo
        procedencia(sembrada, ["ONI", "relleno"])


def test_un_paso_que_falla_no_detiene_a_los_demas(sembrada, monkeypatch):
    hechos = []

    def malo(_):
        """Paso que falla"""
        raise RuntimeError("fuente caída")

    def bueno(_):
        """Paso que funciona"""
        hechos.append("bueno")

    monkeypatch.setattr(run_pipeline, "PASOS", {"core": [malo, bueno]})
    assert run_pipeline.ejecutar("core", sembrada) is False
    assert hechos == ["bueno"]


def test_los_tableros_no_tienen_huecos_inesperados(sembrada):
    # Ibagué tiene pronóstico sin historia para probar "sin_evidencia"; el entrenador nunca publica eso.
    with sembrada.begin() as conn:
        conn.execute(text("DELETE FROM pred_pronostico WHERE id_municipio = '73001'"))
    r = auditar(sembrada)
    vistas = r[r["relacion"].str.startswith("v_")]
    assert vistas["filas"].min() > 0, f"Vistas vacías: {set(vistas.loc[vistas['filas'] == 0, 'relacion'])}"
    malos = r[r["inesperados"] > 0]
    assert malos.empty, malos[["relacion", "columna", "inesperados"]].to_string()
    assert set(LLAVES) == set(vistas["relacion"])
    assert repetidas(sembrada) == {}
    assert meses_con_huecos(sembrada).empty


def test_la_auditoria_detecta_un_hueco(sembrada):
    with sembrada.begin() as conn:
        conn.execute(text("UPDATE dim_estacion_ideam SET altitud_msnm = NULL WHERE id_estacion = 'SINT-01'"))
    r = auditar(sembrada).set_index(["relacion", "columna"])
    assert r.loc[("dim_estacion_ideam", "altitud_msnm"), "inesperados"] == 1


def test_la_auditoria_detecta_un_mes_que_falta_y_filas_repetidas(sembrada):
    """Contar nulos no basta: un mes sin filas se ve en un gráfico como un desplome, y una fila repetida se suma dos veces."""
    with sembrada.begin() as conn:
        conn.execute(text("DELETE FROM fact_clima_municipio WHERE id_tiempo = (SELECT id_tiempo FROM dim_tiempo WHERE anio = 2026 AND mes = 5)"))
        conn.execute(text("UPDATE dim_estacion_ideam SET nombre_estacion = 'La misma'"))
    huecos = meses_con_huecos(sembrada)
    assert set(zip(huecos["vista"], huecos["mes"], huecos["problema"])) == {
        ("v_clima_municipal", "2026-05", "sin datos"), ("v_alertas_climaticas", "2026-05", "sin datos")}
    assert repetidas(sembrada) == {"v_monitor_climatico": 11}
