"""Conexión (variables y TLS) y carga por lotes."""
import json

import numpy as np
import pandas as pd
import pytest
from sqlalchemy import create_engine, text

from load import db
from load.migrate import ErrorMigracion

VARIABLES = ["SUPABASE_DB_HOST", "SUPABASE_DB_PORT", "SUPABASE_DB_NAME", "SUPABASE_DB_USER", "SUPABASE_DB_PASSWORD",
             "SUPABASE_DB_PASS", "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD", "DB_SSL", "DB_SSL_CA"]


@pytest.fixture(autouse=True)
def sin_variables(monkeypatch):
    for v in VARIABLES:
        monkeypatch.delenv(v, raising=False)


# ── Configuración ───────────────────────────────────────────────────────
def test_acepta_los_nombres_del_etl_y_los_de_la_web(monkeypatch):
    monkeypatch.setenv("DB_HOST", "bd.interna")
    monkeypatch.setenv("DB_USER", "alpa_carga")
    monkeypatch.setenv("DB_PASSWORD", "a@b:c/%d")
    url = db.get_engine().url
    assert (url.host, url.username, url.password, url.port) == ("bd.interna", "alpa_carga", "a@b:c/%d", 5432)
    monkeypatch.setenv("SUPABASE_DB_HOST", "otra")
    assert db.get_engine().url.host == "otra"


def test_sin_usuario_dice_que_falta():
    with pytest.raises(db.ErrorConfig, match="SUPABASE_DB_USER"):
        db.get_engine()


@pytest.mark.parametrize("host, modo, esperado", [
    ("localhost", None, "disable"),
    ("bd.supabase.co", None, "require"),
    ("localhost", "require", "require"),
    ("10.0.0.5", "disable", "disable"),
])
def test_tls_por_defecto_y_configurado(monkeypatch, host, modo, esperado):
    if modo:
        monkeypatch.setenv("DB_SSL", modo)
    assert db.opciones_ssl(host) == {"sslmode": esperado}


def test_verificar_el_certificado_exige_la_ca(monkeypatch, tmp_path):
    monkeypatch.setenv("DB_SSL", "verify-full")
    with pytest.raises(db.ErrorConfig, match="DB_SSL_CA"):
        db.opciones_ssl("10.0.0.5")
    monkeypatch.setenv("DB_SSL_CA", str(tmp_path / "no_existe.pem"))
    with pytest.raises(db.ErrorConfig, match="DB_SSL_CA"):
        db.opciones_ssl("10.0.0.5")
    ca = tmp_path / "ca.pem"
    ca.write_text("x")
    monkeypatch.setenv("DB_SSL_CA", str(ca))
    assert db.opciones_ssl("10.0.0.5") == {"sslmode": "verify-full", "sslrootcert": str(ca)}


def test_modo_tls_desconocido(monkeypatch):
    monkeypatch.setenv("DB_SSL", "si")
    with pytest.raises(db.ErrorConfig, match="no es válido"):
        db.opciones_ssl("localhost")


# ── Carga por lotes ─────────────────────────────────────────────────────
def leer(engine, sql):
    with engine.connect() as conn:
        return [tuple(f) for f in conn.execute(text(sql))]


@pytest.mark.db
def test_upsert_inserta_y_actualiza(bd):
    filas = pd.DataFrame({"nombre_cultivo": ["Maíz", "Café"], "nombre_normalizado": ["MAIZ", "CAFE"]})
    db.upsert(bd, "dim_cultivo", filas, ["nombre_normalizado"])
    db.upsert(bd, "dim_cultivo", filas.assign(nombre_cultivo=["Maíz tradicional", "Café"]), ["nombre_normalizado"])
    assert leer(bd, "SELECT nombre_cultivo FROM dim_cultivo ORDER BY nombre_normalizado") == [("Café",), ("Maíz tradicional",)]


@pytest.mark.db
def test_upsert_guarda_los_vacios_como_null(bd):
    db.upsert(bd, "dim_municipio", pd.DataFrame({
        "id_municipio": ["73268", "73001", "05001"], "nombre_municipio": ["Espinal", "Ibagué", "Medellín"],
        "id_departamento": ["73", "73", "05"], "nombre_departamento": ["Tolima", "Tolima", "Antioquia"],
        "latitud_centroide": [np.nan, 0.0, 6.2], "longitud_centroide": pd.array([pd.NA, -75.2, -75.6], dtype="Float64"),
    }), ["id_municipio"])
    assert leer(bd, "SELECT latitud_centroide, longitud_centroide FROM dim_municipio ORDER BY id_municipio DESC") \
        == [(None, None), (0.0, -75.2), (6.2, -75.6)]


@pytest.mark.db
def test_upsert_con_claves_repetidas_conserva_la_ultima(bd):
    repetidas = pd.DataFrame({"nombre_cultivo": ["primera", "última"], "nombre_normalizado": ["MAIZ", "MAIZ"]})
    db.upsert(bd, "dim_cultivo", repetidas, ["nombre_normalizado"])
    assert leer(bd, "SELECT nombre_cultivo FROM dim_cultivo") == [("última",)]


@pytest.mark.db
def test_upsert_de_varios_lotes_con_tipos_de_numpy(bd):
    n = db.FILAS_POR_LOTE * 2 + 1
    df = pd.DataFrame({"fecha": pd.date_range("1000-01-01", periods=n, freq="D", unit="s"),
                       "anio": np.arange(n, dtype=np.int32) % 3000, "mes": np.int8(1), "trimestre": np.int64(1),
                       "semestre": "A", "nombre_mes": "enero", "es_anio_nino": np.bool_(False)})
    df["mes"] = df["mes"].astype(object)
    db.upsert(bd, "dim_tiempo", df, ["fecha"])
    assert leer(bd, "SELECT count(*), max(anio) FROM dim_tiempo") == [(n, 2999)]


@pytest.mark.db
def test_upsert_solo_con_la_clave_y_con_json(bd):
    db.upsert(bd, "dim_region_natural", pd.DataFrame({"nombre_region": ["Andina", "Andina"]}), ["nombre_region"])
    db.upsert(bd, "dim_region_natural", pd.DataFrame({"nombre_region": ["Andina"]}), ["nombre_region"])
    assert leer(bd, "SELECT count(*) FROM dim_region_natural") == [(1,)]
    db.upsert(bd, "model_version", pd.DataFrame({
        "id_version": [1], "nombre_modelo": ["m"], "metricas_json": [json.dumps({"mae": 1.2, "nota": "50 % :x"})]}), ["id_version"])
    assert leer(bd, "SELECT metricas_json->>'nota' FROM model_version") == [("50 % :x",)]


@pytest.mark.db
def test_si_un_lote_falla_no_queda_ninguno(bd):
    df = pd.DataFrame({"nombre_cultivo": ["x"] * (db.FILAS_POR_LOTE + 1),
                       "nombre_normalizado": [f"C{i}" for i in range(db.FILAS_POR_LOTE)] + ["L" * 200]})
    with pytest.raises(Exception, match="too long"):
        db.upsert(bd, "dim_cultivo", df, ["nombre_normalizado"])
    assert leer(bd, "SELECT count(*) FROM dim_cultivo") == [(0,)]


@pytest.mark.db
def test_init_schema_crea_la_base_y_se_puede_repetir(bd_vacia, url_prueba):
    db.init_schema(bd_vacia)
    db.init_schema(bd_vacia)
    assert leer(bd_vacia, "SELECT max(version) >= 7 FROM schema_migrations") == [(True,)]
    # El rol de carga no es dueño de nada y también debe poder comprobarlo.
    carga = create_engine(url_prueba, connect_args={"options": "-c role=alpa_carga"})
    db.init_schema(carga)
    carga.dispose()


@pytest.mark.db
def test_init_schema_no_migra_una_base_con_datos(bd):
    with bd.begin() as conn:
        conn.execute(text("DELETE FROM schema_migrations WHERE version = 8"))
    with pytest.raises(ErrorMigracion, match=r"008_\w+\.sql\)\. Ejecuta antes: python -m load\.migrate"):
        db.init_schema(bd)
    assert leer(bd, "SELECT count(*) FROM schema_migrations WHERE version = 8") == [(0,)]
