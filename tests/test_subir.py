"""La copia de la base local a la nube: completa o nada, sin conversaciones y sin pisar datos."""
import pytest
from sqlalchemy import create_engine, text

from load import subir as s
from load.db import ErrorConfig
from load.migrate import aplicar


@pytest.fixture(autouse=True)
def sin_la_clave_de_env(monkeypatch):
    """El .env de quien corre las pruebas puede traer la contraseña de su nube, y manda sobre la de la dirección."""
    monkeypatch.delenv(s.CLAVE, raising=False)


@pytest.mark.parametrize("url", ["", "servidor sin formato", "mysql://u:c@h/b", "postgresql://usuario@servidor/base"])
def test_una_direccion_invalida_no_muestra_la_contrasena(monkeypatch, url):
    monkeypatch.setenv(s.VARIABLE, url)
    with pytest.raises(ErrorConfig) as e:
        s.url_destino()
    assert not url or url not in str(e.value)


def test_en_la_nube_la_conexion_va_cifrada(monkeypatch):
    monkeypatch.setenv(s.VARIABLE, "'postgres://u:clave@ep-x.aws.neon.tech/alpa'")
    url = s.url_destino()
    assert url.drivername == "postgresql+psycopg2" and url.query["sslmode"] == "require"
    monkeypatch.setenv(s.VARIABLE, "postgresql://u:clave@servidor/alpa?sslmode=verify-full")
    assert s.url_destino().query["sslmode"] == "verify-full"


def test_la_contrasena_puede_ir_aparte_con_cualquier_simbolo(monkeypatch):
    monkeypatch.setenv(s.VARIABLE, "postgresql://postgres@db.x.supabase.co:5432/postgres")
    monkeypatch.setenv(s.CLAVE, "a@b:c/d#e%f")
    assert s.url_destino().password == "a@b:c/d#e%f"
    monkeypatch.delenv(s.CLAVE)
    with pytest.raises(ErrorConfig, match=s.CLAVE):
        s.url_destino()


@pytest.fixture
def nube(url_prueba):
    """Una segunda base, vacía, que hace de destino."""
    url = url_prueba.set(database=url_prueba.database.removesuffix("_test") + "_nube_test")
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as c:
        c.execute(text(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)'))
        c.execute(text(f'CREATE DATABASE "{url.database}"'))
    engine = create_engine(url)
    yield engine
    engine.dispose()
    with admin.connect() as c:
        c.execute(text(f'DROP DATABASE IF EXISTS "{url.database}" WITH (FORCE)'))
    admin.dispose()


@pytest.fixture
def origen(bd):
    with bd.begin() as c:
        c.execute(text("INSERT INTO dim_municipio (id_municipio, nombre_municipio, id_departamento, nombre_departamento) VALUES ('73268', 'ESPINAL', '73', 'TOLIMA')"))
        c.execute(text("INSERT INTO dim_cultivo (id_cultivo, nombre_cultivo, nombre_normalizado) VALUES (41, 'Maíz', 'maiz')"))
        c.execute(text("INSERT INTO chat_session (id_session) VALUES (gen_random_uuid())"))
    return bd


@pytest.mark.db
def test_copia_los_datos_y_deja_seguir_cargando(origen, nube):
    filas = s.subir(origen, nube)
    assert filas["dim_municipio"] == 1 and filas["dim_cultivo"] == 1
    with nube.begin() as c:
        assert c.execute(text("SELECT nombre_cultivo FROM dim_cultivo WHERE id_cultivo = 41")).scalar() == "Maíz"
        assert c.execute(text("SELECT count(*) FROM chat_session")).scalar() == 0
        # El contador de id sigue después de la última fila copiada.
        assert c.execute(text("INSERT INTO dim_cultivo (nombre_cultivo, nombre_normalizado) VALUES ('Arroz', 'arroz') RETURNING id_cultivo")).scalar() == 42
        assert c.execute(text("SELECT count(*) FROM v_municipio")).scalar() == 1


@pytest.mark.db
def test_el_limite_de_tiempo_del_proveedor_no_corta_la_copia(origen, nube, monkeypatch):
    with nube.begin() as c:
        c.execute(text(f"ALTER DATABASE \"{nube.url.database}\" SET statement_timeout = '2min'"))
    nube.dispose()
    vistos, contar = [], s._contar
    monkeypatch.setattr(s, "_contar", lambda conn, t: vistos.append(conn.execute(text("SHOW statement_timeout")).scalar()) or contar(conn, t))
    s.subir(origen, nube)
    assert vistos[-1] == "0"
    with nube.connect() as c:
        assert c.execute(text("SHOW statement_timeout")).scalar() == "2min"


@pytest.mark.db
def test_no_toca_una_base_que_ya_tiene_datos(origen, nube):
    s.subir(origen, nube)
    with pytest.raises(s.ErrorSubida, match="ya tiene datos"):
        s.subir(origen, nube)


@pytest.mark.db
def test_si_algo_falla_el_destino_queda_sin_datos_y_se_puede_repetir(origen, nube, monkeypatch):
    contar = s._contar
    monkeypatch.setattr(s, "_contar", lambda c, t: {**contar(c, t), "dim_cultivo": c.engine is nube})
    with pytest.raises(s.ErrorSubida, match="no coinciden"):
        s.subir(origen, nube)
    with nube.connect() as c:
        assert c.execute(text("SELECT count(*) FROM dim_municipio")).scalar() == 0
    monkeypatch.undo()
    assert s.subir(origen, nube)["dim_municipio"] == 1


@pytest.mark.db
def test_revisar_no_escribe(origen, nube):
    s.revisar(origen, nube)
    with nube.connect() as c:
        assert c.execute(text("SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace")).scalar() == 0


@pytest.mark.db
def test_pide_migrar_antes_el_origen(bd_vacia, nube):
    with pytest.raises(s.ErrorSubida, match="faltan migraciones"):
        s.subir(bd_vacia, nube)
    aplicar(bd_vacia)
    s.revisar(bd_vacia, nube)


@pytest.mark.db
def test_habilita_el_rol_de_la_pagina_en_el_destino(origen, nube, monkeypatch):
    s.subir(origen, nube)
    url = nube.url.render_as_string(hide_password=False).replace("postgresql+psycopg2", "postgresql")
    monkeypatch.setenv(s.VARIABLE, url)
    monkeypatch.setenv("ALPA_WEB_PASSWORD", "una-clave-larga-de-prueba-1")
    assert s.main(["--clave-rol", "alpa_web"]) == 0
    web = create_engine(nube.url.set(username="alpa_web", password="una-clave-larga-de-prueba-1"))
    with web.connect() as c:
        assert c.execute(text("SELECT nombre_municipio FROM v_municipio")).scalar() == "ESPINAL"
    web.dispose()
    with origen.begin() as c:      # el rol es de todo el servidor
        c.execute(text("ALTER ROLE alpa_web NOLOGIN PASSWORD NULL"))
