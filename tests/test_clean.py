"""Reglas de limpieza de cada fuente, con casos pequeños tomados de errores reales. No usan red ni base de datos."""
from datetime import date

import numpy as np
import pandas as pd
import pytest

from clean import clima_municipal as cm
from clean.clean_clima import limpiar_lluvia
from clean.clean_municipios import Municipios, asignar_estaciones
from clean.clean_precios import (
    cultivo_de, municipio_de, normalizar_sipsa, resumir_abastecimiento, sin_clasificar, unir_precios)
from clean.clean_produccion import agregar_produccion, catalogo_cultivos
from extract.extract_noaa_enso import leer_oni

DIVIPOLA = pd.DataFrame(
    [("73268", "Espinal", "Tolima", 4.15, -74.88), ("11001", "Bogotá, D.C.", "Bogotá, D.C.", 4.65, -74.10),
     ("63001", "Armenia", "Quindío", 4.53, -75.69), ("05059", "Armenia", "Antioquia", 6.16, -75.79),
     ("50313", "Granada", "Meta", 3.55, -73.71), ("05313", "Granada", "Antioquia", 6.14, -75.18),
     ("88564", "Providencia", "Archipiélago de San Andrés, Providencia y Santa Catalina", 13.35, -81.37)],
    columns=["id_municipio", "nombre_municipio", "nombre_departamento", "lat", "lon"])


# ── Municipios ──────────────────────────────────────────────────────────

@pytest.mark.parametrize("nombre, departamento, codigo", [
    ("ESPINAL", None, "73268"),
    ("Armenia", "Quindio", "63001"),
    ("Armenia", "ANTIOQUIA", "05059"),
    ("Granada", None, None),                 # homónimo sin departamento: no se adivina
    ("Bogota", "Bogota", "11001"),
    ("Espinal", "Quindío", None),            # el departamento manda sobre el nombre
    ("Bogotá, D.C", "Bogotá", "11001"),      # el IDEAM lo escribe sin el punto final
    ("Espinal (El Guamo)", "Tolima", "73268"),
    ("Buga", "Valle Del Cauca", "76111"),    # nombre corto, solo con su departamento
    ("Buga", None, None),
])
def test_buscar_municipio(nombre, departamento, codigo):
    assert Municipios(DIVIPOLA).buscar(nombre, departamento) == codigo


def test_una_estacion_sin_municipio_reconocible_toma_la_cabecera_mas_cercana():
    estaciones = pd.DataFrame({"municipio": ["Espinal", "Nombre raro"], "departamento": ["Tolima", "Quindío"],
                               "lat": [4.2, 4.5], "lon": [-74.9, -75.7]})
    assert list(asignar_estaciones(estaciones, DIVIPOLA)) == ["73268", "63001"]


# ── Producción ──────────────────────────────────────────────────────────

def _eva(*filas):
    return pd.DataFrame(filas, columns=["id_municipio", "cultivo", "anio", "area_sembrada_ha", "area_cosechada_ha", "produccion_total_ton"])


def test_el_rendimiento_es_produccion_entre_area_no_la_suma_de_rendimientos():
    r = agregar_produccion(_eva(("73268", "Maíz", 2024, 100, 100, 700), ("73268", "Maíz", 2024, 100, 100, 800))).iloc[0]
    assert (r.produccion_total_ton, r.rendimiento_t_ha) == (1500, 7.5)


def test_no_se_recorta_el_area_cosechada_a_la_sembrada():
    """Recortarla duplicaba el rendimiento de Flandes en 2023: 10,28 en lugar de 5,00 t/ha."""
    r = agregar_produccion(_eva(("73275", "Maíz", 2023, 100, 200, 1000))).iloc[0]
    assert (r.area_cosechada_ha, r.rendimiento_t_ha) == (200, 5.0)


def test_sin_cosecha_no_hay_rendimiento():
    assert np.isnan(agregar_produccion(_eva(("73268", "Maíz", 2024, 50, 0, 0))).iloc[0].rendimiento_t_ha)


def test_estevia_y_stevia_son_un_solo_cultivo():
    df = _eva(("73268", "Estevia", 2019, 1, 1, 2), ("73268", "Stevia", 2020, 1, 1, 2)).assign(ciclo="PERMANENTE", grupo="Otros")
    assert list(catalogo_cultivos(df)["nombre_cultivo"]) == ["Stevia"]
    assert set(agregar_produccion(df)["cultivo"]) == {"Stevia"}


# ── Precios ─────────────────────────────────────────────────────────────

@pytest.mark.parametrize("producto, cultivo", [
    ("Maíz amarillo cáscara", "Maíz"), ("Chócolo mazorca", "Maíz"), ("Papas negras*", "Papa"),
    ("Tomate de árbol", "Tomate de árbol"), ("Tomate chonto", "Tomate"), ("Cebolla junca Aquitania", "Cebolla de rama"),
    ("Arveja verde seca importada", None), ("Arveja enlatada", None), ("Manzana roja importada", None), ("Aceite de palma", None),
])
def test_cultivo_de_un_producto(producto, cultivo):
    assert cultivo_de(producto) == cultivo


def test_mercado_sin_municipio_conocido_es_un_error():
    municipios = Municipios(DIVIPOLA)
    assert municipio_de("Armenia (Quindío), Mercar", municipios) == "63001"
    assert municipio_de("Bogotá, D.C., Corabastos", municipios) == "11001"
    with pytest.raises(ValueError, match="No se reconoce"):
        municipio_de("Ciudad Inventada, Plaza Mayor", municipios)


def _precios(*filas):
    df = pd.DataFrame(filas, columns=["producto", "mercado", "fecha", "precio_min", "precio_max", "precio_promedio"])
    return df.assign(fecha=pd.to_datetime(df["fecha"]))


def test_precios_por_mes():
    diarios = _precios(("Limón Común", "Bogotá", "2026-11-03", 900, 1100, 1000), ("Limón común", "Bogotá", "2026-11-20", 1000, 1400, 1200),
                       ("Limón común", "Bogotá", "2026-12-03", 1, 1, 1))              # mes en curso: incompleto
    mensuales = _precios(("Limón común", "Bogotá", "2026-11-01", 5, 5, 5),            # ya está en la diaria
                         ("Yuca criolla", "Bogotá", "2026-11-01", 800, 900, 850), ("Yuca criolla", "Bogotá", "2026-11-01", 800, 900, 850),
                         ("Yuca criolla", "Bogotá", "2024-12-01", 1, 2, 1.5), ("Yuca criolla", "Bogotá", "2024-12-01", 7, 9, 8))
    precios = unir_precios(*normalizar_sipsa(diarios, mensuales, antes_de=date(2026, 12, 1)))
    assert precios[["cultivo", "anio", "mes", "precio_min", "precio_max", "precio_promedio"]].values.tolist() == [
        ["Limón", 2026, 11, 900, 1400, 1100], ["Yuca", 2026, 11, 800, 900, 850]]      # diciembre de 2024 se contradice: se omite


def test_un_minimo_que_no_sirve_queda_vacio():
    """En 2021 el DANE entregó mínimos en cero. Sin ese día, el menor de los demás puede superar el promedio del mes."""
    diarios = _precios(("Yuca criolla", "Bogotá", "2021-05-03", 0, 700, 500), ("Yuca criolla", "Bogotá", "2021-05-04", 1400, 1600, 1500),
                       ("Papa parda", "Bogotá", "2021-05-03", 0, 1200, 1000), ("Papa parda", "Bogotá", "2021-05-04", 900, 1300, 1100))
    precios = unir_precios(*normalizar_sipsa(diarios, diarios.iloc[:0], antes_de=date(2026, 12, 1)))
    assert precios.astype(object).where(precios.notna(), None)[["cultivo", "precio_min", "precio_max", "precio_promedio"]].values.tolist() == [
        ["Papa", 900, 1300, 1050], ["Yuca", None, 1600, 1000]]


def test_un_mercado_que_cambia_de_nombre_sigue_siendo_uno():
    diarios = _precios(("Yuca criolla", "Cali, Santa Helena", "2022-02-08", 900, 1100, 1000),
                       ("Yuca criolla", "Cali, Santa Elena", "2022-02-12", 1000, 1400, 1200))
    precios = unir_precios(*normalizar_sipsa(diarios, diarios.iloc[:0], antes_de=date(2026, 12, 1)))
    assert precios[["mercado", "precio_min", "precio_max", "precio_promedio"]].values.tolist() == [
        ["Cali, Santa Elena", 900, 1400, 1100]]


def test_abastecimiento_suma_lo_del_mes():
    df = pd.DataFrame({"producto": ["Papa parda", "Papa parda", "Queso"], "mercado": "Bogotá", "anio": 2026, "mes": 11, "toneladas": [3.0, 4.0, 9.0]})
    assert resumir_abastecimiento(df)[["cultivo", "toneladas"]].values.tolist() == [["Papa", 7.0]]


def test_un_mes_a_medias_no_parece_un_desplome():
    df = pd.DataFrame({"producto": "Papa parda", "mercado": "Bogotá", "anio": 2024, "mes": [3, 4, 5], "toneladas": [476.0, 20.0, 517.0]})
    assert list(resumir_abastecimiento(df)["mes"]) == [3, 5]


def test_un_producto_nuevo_se_avisa():
    productos = ["Papa parda", "Carne de res", "Manzana royal gala", "Manzana verde importada", "Cebolla ocañera"]
    assert sin_clasificar(productos) == ["Cebolla ocañera"]


# ── Lluvia de las estaciones ────────────────────────────────────────────

LLUVIA = ["id_estacion", "sensor", "anio", "mes", "precipitacion_mm", "lecturas", "dias"]

def test_solo_quedan_los_meses_completos_y_creibles():
    casos = {               # mes: (mm, lecturas, días, satélite)
        1: (100, 744, 31, 110), 2: (90, 672, 28, 100),
        3: (40, 480, 20, 100),                     # faltan días
        4: (60, 300, 30, 100),                     # faltan lecturas
        5: (455072, 744, 31, 200),                 # pluviómetro descompuesto (Malpelo)
        6: (0, 720, 30, 180),                      # tapado en temporada de lluvia
        7: (0, 744, 31, 10),                       # mes seco de verdad
    }
    lluvia = pd.DataFrame([("E1", "0240", 2026, m, mm, lec, dias) for m, (mm, lec, dias, _) in casos.items()], columns=LLUVIA)
    satelite = pd.DataFrame([("E1", 2026, m, c[3]) for m, c in casos.items()], columns=["id", "anio", "mes", "precipitacion_mm"])
    assert list(limpiar_lluvia(lluvia, satelite)["mes"]) == [1, 2, 7]


def test_dos_sensores_de_una_estacion_no_se_suman():
    """Estaciones reales de mayo de 2026: sumar las lecturas que no coincidían daba 66,6 mm donde llovieron 47,5."""
    lluvia = pd.DataFrame([
        ("26075150", "0240", 2026, 5, 47.5, 4464, 31), ("26075150", "0257", 2026, 5, 47.5, 22320, 31),
        ("11045010", "0240", 2026, 5, 73.0, 4464, 31), ("11045010", "0257", 2026, 5, 379.0, 22320, 31),   # discrepan
        ("48015050", "0240", 2026, 5, 176.1, 4464, 31), ("48015050", "0257", 2026, 5, 150.0, 20880, 29),  # uno incompleto
    ], columns=LLUVIA)
    satelite = pd.DataFrame([("26075150", 2026, 5, 60.0), ("11045010", 2026, 5, 400.0), ("48015050", 2026, 5, 150.0)],
                            columns=["id", "anio", "mes", "precipitacion_mm"])
    r = limpiar_lluvia(lluvia, satelite).set_index("id_estacion")["precipitacion_mm"]
    assert r.to_dict() == {"26075150": 47.5, "11045010": 379.0, "48015050": 176.1}


# ── Clima municipal ─────────────────────────────────────────────────────

def _serie_de_lluvia(ultimo_trimestre):
    """Lluvia de 1991 a 2026 con distribución gamma; los tres últimos meses se fijan para probar los extremos."""
    meses = pd.period_range("1991-01", "2026-12", freq="M")
    mm = np.random.default_rng(1).gamma(4, 25, len(meses))
    mm[-3:] = ultimo_trimestre
    return pd.DataFrame({"id": "73268", "anio": meses.year, "mes": meses.month, "precipitacion_mm": mm})


@pytest.mark.parametrize("mm, clase", [(5, "Sequía extrema"), (92, "Normal"), (400, "Extremadamente húmedo")])
def test_el_spi_clasifica_segun_la_historia_del_lugar(mm, clase):
    df = cm.lluvia_municipal(_serie_de_lluvia([mm] * 3), desde=2007)
    assert df.iloc[-1]["clase_spi"] == clase
    assert df.notna().all().all() and len(df) == 20 * 12
    referencia = df[df["anio"] <= 2020]
    assert abs(referencia["spi_3"].mean()) < 0.15 and abs(referencia["spi_3"].std() - 1) < 0.15


def test_la_temperatura_normal_baja_con_la_altitud():
    altitudes = np.array([0, 500, 1000, 1500, 2000, 2500, 3000, 100, 900])
    estaciones = pd.DataFrame({"altitud": altitudes, "lat": np.linspace(4, 6, 9), "lon": -75.0,
                               **{m: 28 - 0.006 * altitudes for m in cm.MESES}})
    puntos = pd.DataFrame({"altitud": [320, 2600], "lat": [4.15, 4.65], "lon": [-74.88, -74.10]})
    assert np.allclose(cm.interpolar(estaciones, puntos)[:, 0], [28 - 0.006 * 320, 28 - 0.006 * 2600])


# ── El Niño ─────────────────────────────────────────────────────────────

def test_un_episodio_necesita_cinco_trimestres_seguidos():
    trimestres = ["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"]
    anomalias = [0.6, 0.7, 0.1, -0.6, 0.5, 0.9, 1.4, 1.8, 2.2, 2.7, 0.2, 0.0]
    texto = "SEAS YR TOTAL ANOM\n" + "\n".join(f"{t} 2026 27.0 {a}" for t, a in zip(trimestres, anomalias))
    oni = leer_oni(texto)
    assert list(oni.loc[oni["episodio_nino"], "mes"]) == [5, 6, 7, 8, 9, 10]
    assert list(oni["fase_enso"][:4]) == ["El Niño", "El Niño", "Neutro", "La Niña"]
