"""Precios de insumos en pesos (SIPSA-I): lectura del Excel del DANE y carga. Las cifras son inventadas."""
import io
from datetime import date

import pandas as pd
import pytest
from sqlalchemy import text

from extract import extract_insumos_sipsa as sipsa_i
from load import semilla_prueba
from load.load_dimensions import load_dim_insumo
from load.load_facts import load_fact_precio_insumo_departamento
from utils.descarga import ErrorDescarga

ENCABEZADO = ["Año", "Mes", "Nombre departamento", "Código departamento", "Nombre del producto", "Marca", "Presentación del producto",
              "Precio promedio departamento"]


def _hoja(titulo, *filas, encabezado=ENCABEZADO):
    """Como las del DANE: el título arriba, el encabezado más abajo y las notas al final."""
    ancho = len(encabezado)
    return pd.DataFrame([["Sistema de Información de Precios"] + [None] * (ancho - 1), [titulo] + [None] * (ancho - 1), encabezado,
                         *filas, ["Fuente: DANE, SIPSA_I."] + [None] * (ancho - 1)], dtype=object)


def _fila(precio, anio=2026, mes="Noviembre", depto="73", marca="A", presentacion="Bulto por 50 kilogramos"):
    return [anio, mes, "Tolima", depto, "Urea  46 %", marca, presentacion, precio]


def test_promedia_las_marcas_sin_mezclar_presentaciones(monkeypatch):
    fertilizantes = _hoja("Fertilizantes, enmiendas y acondicionadores de suelo", _fila(100_000), _fila(110_001, marca="B"),
                          _fila(2_500, presentacion="Kilogramo"), _fila(90_000, depto=5))
    jornales = _hoja("Jornales agrícolas", [2026, "Sep", "Tolima", "73", "Jornal, sin alimentación", 60_000],
                     encabezado=["Año", "Mes", "Nombre departamento", "Código departamento", "Tipo de jornal", "Precio promedio departamento"])
    libro = io.BytesIO()
    with pd.ExcelWriter(libro) as w:
        fertilizantes.to_excel(w, sheet_name="1.3", header=False, index=False)
        jornales.to_excel(w, sheet_name="3.5", header=False, index=False)
    monkeypatch.setattr(sipsa_i, "HOJAS", {h: sipsa_i.HOJAS[h] for h in ("1.3", "3.5")})
    monkeypatch.setattr(sipsa_i, "_descargar", lambda hoy: libro.getvalue())
    assert sorted(sipsa_i.extract_insumos_departamento().values.tolist()) == [
        ["fertilizante", "Urea 46 %", "Bulto por 50 kilogramos", "05", 2026, 11, 90_000, 1],
        ["fertilizante", "Urea 46 %", "Bulto por 50 kilogramos", "73", 2026, 11, 105_000.5, 2],
        ["fertilizante", "Urea 46 %", "Kilogramo", "73", 2026, 11, 2_500, 1],
        ["jornal", "Jornal, sin alimentación", "No aplica", "73", 2026, 9, 60_000, 1]]


def test_una_fila_sin_anio_no_se_carga(caplog):
    """La hoja 3.6 trae una nota escrita en la columna del año."""
    hoja = _hoja("Material de propagación", _fila(1_000), _fila(2_000, anio="Actualizado el 16 de septiembre de 2026"))
    assert sipsa_i.leer_hoja(hoja, "Material de propagación", "material de propagación")["precio"].tolist() == [1_000]
    assert "1 filas sin año" in caplog.text


@pytest.mark.parametrize("hoja", [
    _hoja("Alimentos para animales", _fila(1_000)),                                                   # el DANE movió las hojas
    _hoja("Fertilizantes", _fila(1_000), encabezado=["Periodo", *ENCABEZADO[1:]]),                    # o cambió el encabezado
])
def test_una_hoja_distinta_detiene_la_carga(hoja):
    with pytest.raises(ErrorDescarga, match="cambió"):
        sipsa_i.leer_hoja(hoja, "Fertilizantes", "fertilizante")


def test_en_enero_se_usa_el_archivo_del_anio_anterior(monkeypatch):
    pedidos = []

    def bajar(url):
        pedidos.append(url[-9:-5])
        if url.endswith("2027.xlsx"):
            raise ErrorDescarga("no existe", 404)
        return b"libro"

    monkeypatch.setattr(sipsa_i, "bajar", bajar)
    assert sipsa_i._descargar(date(2027, 1, 5)) == b"libro"
    assert pedidos == ["2027", "2026"]


@pytest.mark.db
def test_carga_y_vista(bd):
    semilla_prueba.cargar(bd)
    df = pd.DataFrame([("fertilizante", "Urea 46 %", "Bulto", "73", 2026, 11, 105_000.5, 2), ("fertilizante", "Urea 46 %", "Litro", "05", 2026, 11, 9.5, 1)],
                      columns=[*sipsa_i.LLAVE, "precio_cop", "numero_articulos"])
    load_dim_insumo(bd, df)
    load_fact_precio_insumo_departamento(bd, df, minimo=0)
    with bd.connect() as conn:
        filas = conn.execute(text("SELECT nombre_departamento, presentacion, fecha, precio_cop, numero_articulos"
                                  " FROM v_precios_insumos_departamento ORDER BY precio_cop")).all()
    assert [tuple(f) for f in filas] == [("ANTIOQUIA", "Litro", date(2026, 11, 1), 9.5, 1), ("TOLIMA", "Bulto", date(2026, 11, 1), 105_000.5, 2)]
