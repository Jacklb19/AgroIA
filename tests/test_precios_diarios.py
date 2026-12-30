"""Precios de cada día: lectura del boletín y del servicio web, y cuándo se descarga cada cosa. Sin red ni base de datos."""
import io
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pandas as pd
import pytest

import run_prices
from clean.clean_precios import limpiar_rango
from clean.clean_precios_diarios import limpiar_boletin, limpiar_diarios
from extract import extract_sipsa, extract_sipsa_diario
from utils import alertas
from utils.descarga import ErrorDescarga

RESPUESTA = """<?xml version='1.0' encoding='UTF-8'?>
<S:Envelope xmlns:S="http://www.w3.org/2003/05/soap-envelope"><S:Body><ns2:r xmlns:ns2="http://servicios.sipsa.co.gov.dane/">
<return><artiNombre>Papa negra*</artiNombre><deptNombre>NARIÑO</deptNombre><enmaFecha>2026-09-17T00:00:00-05:00</enmaFecha>
<fuenNombre>Cali, Santa Helena</fuenNombre><grupNombre>TUBERCULOS, RAICES Y PLATANOS</grupNombre><maximoKg>2400.4</maximoKg>
<minimoKg>2200.4</minimoKg><muniId>76001</muniId><promedioKg>2200</promedioKg></return></ns2:r></S:Body></S:Envelope>"""


def test_el_servicio_web_queda_con_los_nombres_de_los_precios_mensuales(tmp_path, monkeypatch):
    ruta = tmp_path / "r.xml"
    ruta.write_text(RESPUESTA, encoding="utf-8")
    monkeypatch.setattr(extract_sipsa, "_descargar", lambda operacion, destino: ruta)
    fila = limpiar_diarios(extract_sipsa.extract_precios_diarios()).iloc[0]
    assert (fila["producto"], fila["mercado"], fila["grupo"], fila["id_municipio"]) \
        == ("Papa negra", "Cali, Santa Elena", "Tubérculos, raíces y plátanos", "76001")
    assert fila["fecha"] == pd.Timestamp("2026-09-17")
    # Con decimales el mínimo queda por encima del promedio, que el DANE entrega redondeado.
    assert (fila["precio_min"], fila["precio_max"], fila["precio_promedio"]) == (2200, 2400, 2200)


def test_un_minimo_o_un_maximo_imposible_queda_vacio():
    df = limpiar_rango(pd.DataFrame({"precio_min": [0, 1500, 900.0], "precio_max": [1200, 1000, 0], "precio_promedio": [1100, 1100, 1000]}))
    assert df["precio_min"].fillna(-1).tolist() == [-1, -1, 900]
    assert df["precio_max"].fillna(-1).tolist() == [1200, -1, -1]
    assert df["precio_promedio"].tolist() == [1100, 1100, 1000]


def test_se_omiten_los_precios_imposibles_y_los_repetidos():
    df = pd.DataFrame({"producto": ["Yuca*", "Yuca", "Lulo", "Coco", "Mora"], "mercado": "Cali, Cavasa", "fecha": pd.Timestamp("2026-09-17"),
                       "grupo": "FRUTAS", "id_municipio": "76001", "precio_min": 1.0, "precio_max": 9e6,
                       "precio_promedio": [1000, 1200, 0, 9e6, None]})
    assert limpiar_diarios(df)[["producto", "precio_promedio"]].values.tolist() == [["Yuca", 1200]]


# ── Boletín en Excel ────────────────────────────────────────────────────
def _boletin(titulo="Viernes 18 de septiembre de 2026") -> bytes:
    filas = [[None], [titulo], ["Precio $/Kg", "Barranquilla", None, "Bogotá, \nCorabastos", None, "Pasto, El Potrerillo", None],
             [None, "Precio", "Var %", "Precio", "Var %", "Precio", "Var %"], ["Verduras y hortalizas"],
             ["Ahuyama*", "n.d.", "n.d.", 2275, 0.03, 1350, 0], ["Papa criolla", 4000, 0.01, 3500, -0.02, "n.d.", "n.d."],
             ["*Variedad predominante en el mercado"]]
    archivo = io.BytesIO()
    pd.DataFrame(filas).to_excel(archivo, header=False, index=False)
    return archivo.getvalue()


def test_boletin_diario():
    df = extract_sipsa_diario.leer_boletin(_boletin())
    assert (df["fecha"] == pd.Timestamp("2026-09-18")).all() and len(df) == 4        # ni "n.d.", ni grupos, ni notas
    limpio = limpiar_boletin(df)
    # Barranquilla es el promedio de sus dos mercados, no un mercado.
    assert sorted(limpio[["producto", "mercado", "precio_promedio"]].values.tolist()) == [
        ["Ahuyama", "Bogotá, D.C., Corabastos", 2275], ["Ahuyama", "Pasto, El Potrerillo", 1350], ["Papa criolla", "Bogotá, D.C., Corabastos", 3500]]
    assert limpio[["precio_min", "precio_max"]].isna().all(axis=None)
    with pytest.raises(ErrorDescarga, match="fecha"):
        extract_sipsa_diario.leer_boletin(_boletin("Boletín"))


def test_busca_el_ultimo_boletin_publicado(monkeypatch):
    assert extract_sipsa_diario.url_boletin(date(2026, 1, 5)).endswith("/anex-SIPSADiario-05ene2026.xlsx")
    pedidos = []

    def pedir(url, **_):
        pedidos.append(url[-14:-5])
        if "18sep" in url:
            return SimpleNamespace(headers={"Content-Length": "340000", "Last-Modified": "Fri, 18 Sep 2026 16:50:00 GMT"})
        raise ErrorDescarga("no está", 404)

    monkeypatch.setattr(extract_sipsa_diario, "pedir", pedir)
    boletin = extract_sipsa_diario.buscar_boletin(date(2026, 9, 22))
    assert pedidos == ["22sep2026", "21sep2026", "18sep2026"]        # sin el fin de semana
    assert boletin.fecha == date(2026, 9, 18) and boletin.publicado == datetime(2026, 9, 18, 16, 50, tzinfo=timezone.utc)

    # Que el DANE no responda no es lo mismo que no haber publicado.
    monkeypatch.setattr(extract_sipsa_diario, "pedir", lambda url, **_: (_ for _ in ()).throw(ErrorDescarga("caído", 503)))
    with pytest.raises(ErrorDescarga, match="caído"):
        extract_sipsa_diario.buscar_boletin(date(2026, 9, 22))


# ── Qué se descarga y cuándo ────────────────────────────────────────────
AHORA = datetime(2026, 9, 18, 18, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize(("ultima", "dias_de_la_revision", "esperado"), [
    (None, None, [None]),                                      # base sin precios: todo el historial
    (date(2026, 9, 18), 1, []),                                # al día
    (date(2026, 9, 17), 1, [date(2026, 9, 10)]),               # falta el último: se cargan los días recientes
    (date(2026, 9, 18), 7, [None]),                            # una vez por semana, todo
])
def test_cuando_se_descarga_el_servicio_web(monkeypatch, ultima, dias_de_la_revision, esperado):
    descargas = []
    revision = None if dias_de_la_revision is None else SimpleNamespace(finished_at=AHORA - timedelta(days=dias_de_la_revision))
    monkeypatch.setattr(run_prices, "ultima_fecha", lambda engine, fuente: ultima)
    monkeypatch.setattr(run_prices, "ultima_correcta", lambda *_: revision)
    monkeypatch.setattr(run_prices, "cargar_servicio_web", lambda engine, desde=None: descargas.append(desde))
    run_prices.actualizar_servicio_web(None, date(2026, 9, 18), AHORA)
    assert descargas == esperado


def test_un_paso_que_falla_no_detiene_a_los_demas_y_un_atraso_se_avisa(monkeypatch):
    hechos = []

    def caido(*_):
        raise ErrorDescarga("El DANE no responde")

    monkeypatch.setattr(run_prices, "cargar_boletin", caido)
    monkeypatch.setattr(run_prices, "actualizar_servicio_web", lambda engine, esperado, ahora: hechos.append(esperado))
    monkeypatch.setattr(run_prices, "actualizar_catalogo", lambda engine: hechos.append("catálogo"))
    monkeypatch.setattr(run_prices, "pendiente", lambda *_: True)
    monkeypatch.setattr(run_prices, "pronosticar", lambda engine: hechos.append("pronóstico"))
    monkeypatch.setattr(run_prices, "informar", lambda engine: hechos.append("informe"))
    monkeypatch.setattr(run_prices, "ultima_fecha", lambda engine: date(2026, 9, 10))
    problemas = run_prices.actualizar(None, AHORA)
    assert hechos == [date(2026, 9, 18), "catálogo", "pronóstico", "informe"]
    assert len(problemas) == 2 and "no responde" in problemas[0] and "hace 6 días hábiles" in problemas[1]


def test_termina_con_error_y_avisa_si_algo_fallo(monkeypatch):
    avisos = []
    monkeypatch.setattr(run_prices, "get_engine", lambda: None)
    monkeypatch.setattr(run_prices, "init_schema", lambda engine: None)
    monkeypatch.setattr(run_prices, "enviar_alerta", lambda titulo, detalle: avisos.append(detalle))
    monkeypatch.setattr(run_prices, "actualizar", lambda engine, ahora: [])
    assert run_prices.main([]) == 0 and avisos == []
    monkeypatch.setattr(run_prices, "actualizar", lambda engine, ahora: ["boletín: caído"])
    assert run_prices.main([]) == 1 and avisos == ["boletín: caído"]


def test_cargar_el_historial_tambien_pone_al_dia_el_catalogo(monkeypatch):
    hechos = []
    monkeypatch.setattr(run_prices, "get_engine", lambda: None)
    monkeypatch.setattr(run_prices, "init_schema", lambda engine: None)
    monkeypatch.setattr(run_prices, "cargar_servicio_web", lambda engine: hechos.append("precios"))
    monkeypatch.setattr(run_prices, "actualizar_catalogo", lambda engine: hechos.append("catálogo"))
    assert run_prices.main(["--mode", "historial"]) == run_prices.main(["--mode", "catalogo"]) == 0
    assert hechos == ["precios", "catálogo", "catálogo"]


def test_el_aviso_es_opcional_y_no_publica_la_direccion_del_webhook(monkeypatch, caplog):
    monkeypatch.setattr(alertas, "ALERT_WEBHOOK_URL", None)
    assert alertas.enviar_alerta("t", "d") is False

    def rechazar(url, **_):
        raise alertas.requests.ConnectionError(f"sin red: {url}")

    monkeypatch.setattr(alertas, "ALERT_WEBHOOK_URL", "https://avisos.example/secreto")
    monkeypatch.setattr(alertas.requests, "post", rechazar)
    assert alertas.enviar_alerta("t", "d") is False
    assert "ConnectionError" in caplog.text and "secreto" not in caplog.text
