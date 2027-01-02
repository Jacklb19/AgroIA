"""Migraciones sobre PostgreSQL real: base vacía, copia de la desplegada y base antigua sin registro."""
import shutil
from concurrent.futures import ThreadPoolExecutor

import psycopg2
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError, ProgrammingError

from load import migrate
from load.db import init_schema
from tests.conftest import FIXTURES, ejecutar_archivo

pytestmark = pytest.mark.db

MIGRACIONES = migrate.CARPETA
# Todo lo que no está en el esquema base, en el orden en que debe aplicarse.
NUEVAS = sorted(a.name for a in MIGRACIONES.glob("*.sql") if a.name[:3] not in ("000", "001", "002"))

DATOS = """
INSERT INTO dim_region_natural (nombre_region) VALUES ('Andina');
INSERT INTO dim_municipio (id_municipio, nombre_municipio, id_departamento, nombre_departamento, id_region)
    VALUES ('73268', 'Espinal', '73', 'Tolima', 1), ('73001', 'Ibagué', '73', 'Tolima', 1);
INSERT INTO dim_tiempo (fecha, anio, mes, trimestre, semestre, nombre_mes)
    VALUES ('2023-12-01', 2023, 12, 4, 'B', 'diciembre'), ('2024-12-01', 2024, 12, 4, 'B', 'diciembre');
INSERT INTO dim_cultivo (nombre_cultivo, nombre_normalizado, tipo_ciclo) VALUES ('Maíz', 'MAIZ', 'transitorio');
INSERT INTO fact_produccion_agricola (id_municipio, id_cultivo, id_tiempo, area_cosechada_ha, produccion_total_ton, rendimiento_t_ha)
    VALUES ('73268', 1, 1, 100, 513, 9.9), ('73268', 1, 2, 100, 468, 9.4), ('73001', 1, 2, 0, 0, 7);
INSERT INTO dim_estacion_ideam (id_estacion, nombre_estacion, id_municipio) VALUES ('E1', 'Estación 1', '73268');
INSERT INTO fact_clima_mensual (id_estacion, id_municipio, id_tiempo, precipitacion_mm, temperatura_media_c)
    VALUES ('E1', '73268', 2, 80, 27);
"""
TABLA_PRONOSTICO = (MIGRACIONES / "003_pred_pronostico.sql").read_text(encoding="utf-8").split("CREATE INDEX")[0]
CHAT = (MIGRACIONES / "007_asistente.sql").read_text(encoding="utf-8").split("-- clave")[0]


def sql(engine, sentencia, **params):
    with engine.begin() as conn:
        r = conn.execute(text(sentencia), params)
        return [tuple(f) for f in r] if r.returns_rows else None


def crudo(engine, sentencias):
    with engine.begin() as conn:
        conn.exec_driver_sql(sentencias)


def base_desplegada(engine):
    """Reproduce la base que usa la demo: esquema de develop, 000-002 a mano y pred_pronostico del entrenador."""
    ejecutar_archivo(engine, FIXTURES / "esquema_desplegado.sql")
    ejecutar_archivo(engine, MIGRACIONES / "000_schema_version.sql")
    ejecutar_archivo(engine, MIGRACIONES / "001_add_columns.sql")
    crudo(engine, CHAT + TABLA_PRONOSTICO + DATOS)
    crudo(engine, """
        INSERT INTO fact_alerta_enso (id_tiempo, id_region, fase_enso, indice_oni) VALUES (2, 1, 'La Niña', -0.6);
        INSERT INTO model_version (nombre_modelo, activo) VALUES
            ('xgboost_pronostico', TRUE), ('xgboost_pronostico', TRUE), ('otro', TRUE);
        INSERT INTO pred_pronostico (id_version, id_municipio, id_cultivo, anio, tipo, escenario, rendimiento_predicho)
            VALUES (2, '73268', 1, 2025, 'pronostico', 'Neutral', 4.7);
    """)
    ejecutar_archivo(engine, MIGRACIONES / "002_corregir_rendimiento.sql")


def base_antigua(engine):
    """Base creada con el schema.sql anterior de main: sin schema_migrations, con indice_spi."""
    ejecutar_archivo(engine, FIXTURES / "esquema_main_anterior.sql")
    crudo(engine, DATOS)
    crudo(engine, "INSERT INTO fact_alerta_enso (id_tiempo, id_region, fase_enso, indice_spi) VALUES (2, 1, 'La Niña', -0.6)")


def esquema(engine):
    """Columnas, restricciones, índices y vistas, sin depender del orden de las columnas en las tablas."""
    propias = "table_name NOT LIKE 'backup%'"
    return {
        "columnas": sql(engine, f"""
            SELECT table_name, column_name, data_type, character_maximum_length, is_nullable
            FROM information_schema.columns WHERE table_schema = 'public' AND {propias} ORDER BY 1, 2"""),
        "restricciones": sql(engine, """
            SELECT conrelid::regclass::text AS t, contype::text, pg_get_constraintdef(oid) FROM pg_constraint
            WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2, 3"""),
        "indices": sql(engine, """
            SELECT tablename, regexp_replace(indexdef, 'INDEX \\S+ ON', 'INDEX ON')
            FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2"""),
        "vistas": sql(engine, """
            SELECT table_name, column_name, ordinal_position FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name LIKE 'v\\_%' ORDER BY 1, 3"""),
    }


# ── Los tres puntos de partida ──────────────────────────────────────────
def test_desde_una_base_vacia(bd_vacia):
    assert migrate.estado(bd_vacia)["vacia"]
    assert migrate.aplicar(bd_vacia) == ["schema.sql", *NUEVAS]
    assert migrate.aplicar(bd_vacia) == []
    aplicadas = [0, 1, 2, *(int(n[:3]) for n in NUEVAS if n[0] != "R")]
    assert migrate.estado(bd_vacia) == {"vacia": False, "aplicadas": aplicadas, "pendientes": []}


def test_sobre_una_copia_de_la_base_desplegada(bd_vacia):
    base_desplegada(bd_vacia)
    crudo(bd_vacia, "DROP ROLE IF EXISTS prueba_powerbi; CREATE ROLE prueba_powerbi; GRANT SELECT ON v_dashboard_agro TO prueba_powerbi")
    try:
        antes = sql(bd_vacia, "SELECT * FROM fact_produccion_agricola ORDER BY id")
        columnas_antes = sql(bd_vacia, """SELECT table_name, column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name LIKE 'v\\_%' ORDER BY table_name, ordinal_position""")

        assert migrate.aplicar(bd_vacia) == NUEVAS

        assert sql(bd_vacia, "SELECT * FROM fact_produccion_agricola ORDER BY id") == antes
        assert sql(bd_vacia, "SELECT fase_enso, indice_oni FROM fact_alerta_enso") == [("La Niña", -0.6)]
        # Había dos versiones activas: queda la que la web ya leía.
        assert sql(bd_vacia, "SELECT id_version FROM model_version WHERE activo ORDER BY 1") == [(2,), (3,)]
        # Los tableros conectados siguen encontrando sus columnas y su permiso.
        ahora = sql(bd_vacia, """SELECT table_name, column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name LIKE 'v\\_%'""")
        assert set(columnas_antes) <= set(ahora)
        assert sql(bd_vacia, "SELECT has_table_privilege('prueba_powerbi', 'v_dashboard_agro', 'SELECT')") == [(True,)]
        # El clima de los tableros sale de fact_clima_municipio, que llena el siguiente cargue. Cada año muestra el suyo.
        crudo(bd_vacia, """INSERT INTO fact_clima_municipio (id_municipio, id_tiempo, precipitacion_mm, precipitacion_normal_mm, spi_3, clase_spi,
                percentil_lluvia_3m, temperatura_media_c, temperatura_max_c, temperatura_min_c, anomalia_temperatura_c, humedad_relativa_pct, brillo_solar_horas_dia)
            SELECT '73268', id_tiempo, 100, 100, 0, 'Normal', 50, 27, 33, 22, 0, 70, 5 FROM dim_tiempo WHERE anio = 2024 LIMIT 1""")
        assert sql(bd_vacia, "SELECT anio, temperatura_media_c FROM v_dashboard_agro WHERE codigo_divipola = '73268' ORDER BY 1") \
            == [(2023, None), (2024, 27.0)]
    finally:
        crudo(bd_vacia, "DROP OWNED BY prueba_powerbi; DROP ROLE prueba_powerbi")


def test_sobre_una_base_antigua_sin_registro(bd_vacia):
    base_antigua(bd_vacia)
    hechas = migrate.aplicar(bd_vacia)
    assert hechas == ["000_schema_version.sql", "001_add_columns.sql", "003_pred_pronostico.sql",
                      "002_corregir_rendimiento.sql", *NUEVAS[1:]]
    assert sql(bd_vacia, "SELECT fase_enso, indice_oni FROM fact_alerta_enso") == [("La Niña", -0.6)]
    # La 002 recalcula producción ÷ área y deja vacío lo que no se cosechó.
    assert sql(bd_vacia, "SELECT rendimiento_t_ha FROM fact_produccion_agricola ORDER BY id") == [(5.13,), (4.68,), (None,)]
    assert migrate.aplicar(bd_vacia) == []


def test_los_tres_caminos_llegan_al_mismo_esquema(bd_vacia):
    resultados = {}
    for nombre, preparar in [("vacia", None), ("desplegada", base_desplegada), ("antigua", base_antigua)]:
        crudo(bd_vacia, "DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        if preparar:
            preparar(bd_vacia)
        migrate.aplicar(bd_vacia)
        resultados[nombre] = esquema(bd_vacia)
    for parte in ("columnas", "restricciones", "indices", "vistas"):
        assert resultados["desplegada"][parte] == resultados["vacia"][parte], parte
        assert resultados["antigua"][parte] == resultados["vacia"][parte], parte


@pytest.mark.parametrize("migrar_antes", [True, False])
def test_la_reversion_de_la_002_funciona_antes_y_despues_de_migrar(bd_vacia, migrar_antes):
    base_desplegada(bd_vacia)
    if migrar_antes:
        migrate.aplicar(bd_vacia)
    ejecutar_archivo(bd_vacia, MIGRACIONES / "002_revertir.sql")
    assert sql(bd_vacia, "SELECT rendimiento_t_ha FROM fact_produccion_agricola ORDER BY id") == [(9.9,), (9.4,), (7,)]
    # Las migraciones siguientes no se bloquean ni repiten la 002.
    assert migrate.aplicar(bd_vacia) == ([] if migrar_antes else NUEVAS)


# ── Garantías del programa ──────────────────────────────────────────────
@pytest.fixture
def carpeta(tmp_path):
    destino = tmp_path / "migrations"
    shutil.copytree(MIGRACIONES, destino)
    return destino


def test_editar_una_migracion_aplicada_se_rechaza(bd, carpeta):
    (carpeta / "004_evidencia_modelo.sql").write_text("SELECT 1;", encoding="utf-8")
    with pytest.raises(migrate.ErrorMigracion, match="004_evidencia_modelo.sql ya estaba aplicada"):
        migrate.aplicar(bd, carpeta)


def test_editar_una_que_se_aplico_a_mano_tambien_se_rechaza(bd_vacia, carpeta):
    base_desplegada(bd_vacia)
    migrate.aplicar(bd_vacia, carpeta)
    (carpeta / "001_add_columns.sql").write_text("SELECT 1;", encoding="utf-8")
    with pytest.raises(migrate.ErrorMigracion, match="001_add_columns.sql ya estaba aplicada"):
        migrate.aplicar(bd_vacia, carpeta)


def test_una_copia_atrasada_del_codigo_se_detiene(bd):
    crudo(bd, "INSERT INTO schema_migrations (version, description) VALUES (998, 'del futuro')")
    for accion in (migrate.aplicar, migrate.estado):
        with pytest.raises(migrate.ErrorMigracion, match=r"no conoce \(998\)"):
            accion(bd)


def test_los_saltos_de_linea_de_windows_no_cambian_la_huella(bd, carpeta):
    for ruta in carpeta.glob("*.sql"):
        ruta.write_bytes(ruta.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
    assert migrate.aplicar(bd, carpeta) == []


def test_si_una_falla_no_queda_nada_a_medias(bd_vacia, carpeta):
    (carpeta / "999_rota.sql").write_text("CREATE TABLE a_medias (id INT); SELECT no_existe;", encoding="utf-8")
    with pytest.raises(migrate.ErrorMigracion, match="Falló 999_rota.sql"):
        migrate.aplicar(bd_vacia, carpeta)
    assert sql(bd_vacia, "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'") == [(0,)]


def test_el_ensayo_no_cambia_la_base(bd_vacia):
    assert migrate.aplicar(bd_vacia, ensayo=True) == ["schema.sql", *NUEVAS]
    assert migrate.estado(bd_vacia)["vacia"]


def test_dos_procesos_a_la_vez(url_prueba, bd_vacia):
    motores = [create_engine(url_prueba) for _ in range(3)]
    with ThreadPoolExecutor(3) as hilos:
        resultados = list(hilos.map(migrate.aplicar, motores))
    for m in motores:
        m.dispose()
    assert sorted(map(len, resultados)) == [0, 0, 1 + len(NUEVAS)]


def test_cambiar_una_vista_reaplica_tambien_los_permisos(bd, carpeta):
    vistas = carpeta / "R__1_vistas.sql"
    vistas.write_text(vistas.read_text(encoding="utf-8") + "\n-- cambio\n", encoding="utf-8")
    assert migrate.aplicar(bd, carpeta) == ["R__1_vistas.sql", "R__2_permisos.sql"]
    assert sql(bd, "SELECT has_table_privilege('alpa_web', 'v_dashboard_agro', 'SELECT')") == [(True,)]


def test_recrear_una_vista_conserva_los_permisos_ajenos(bd_vacia):
    """La 005 borra v_monitor_climatico: lo que otros podían leer debe seguir igual, también PUBLIC y por columna."""
    base_desplegada(bd_vacia)
    crudo(bd_vacia, """
        DROP ROLE IF EXISTS prueba_tablero; CREATE ROLE prueba_tablero;
        GRANT SELECT ON v_monitor_climatico TO PUBLIC;
        GRANT SELECT (codigo_divipola, anio) ON v_dashboard_agro TO prueba_tablero""")
    try:
        migrate.aplicar(bd_vacia)
        assert sql(bd_vacia, """SELECT has_table_privilege('prueba_tablero', 'v_monitor_climatico', 'SELECT'),
            has_column_privilege('prueba_tablero', 'v_dashboard_agro', 'anio', 'SELECT'),
            has_table_privilege('prueba_tablero', 'v_dashboard_agro', 'SELECT')""") == [(True, True, False)]
    finally:
        crudo(bd_vacia, "DROP OWNED BY prueba_tablero; DROP ROLE prueba_tablero")


def test_un_permiso_sobre_una_columna_que_desaparece_no_frena_la_migracion(bd, carpeta):
    crudo(bd, "DROP ROLE IF EXISTS prueba_columna; CREATE ROLE prueba_columna; GRANT SELECT (anio, fase_enso) ON v_monitor_climatico TO prueba_columna")
    vistas = carpeta / "R__1_vistas.sql"
    texto = vistas.read_text(encoding="utf-8")
    vistas.write_text(texto + "\nDROP VIEW v_monitor_climatico;\nCREATE VIEW v_monitor_climatico AS SELECT anio FROM dim_tiempo;\n", encoding="utf-8")
    assert migrate.aplicar(bd, carpeta) == REPETIBLES
    with bd.connect() as conn:
        tiene = "SELECT has_column_privilege('prueba_columna', 'v_monitor_climatico', 'anio', 'SELECT')"
        assert conn.exec_driver_sql(tiene).scalar()
    crudo(bd, "DROP OWNED BY prueba_columna; DROP ROLE prueba_columna")


@pytest.mark.parametrize("nombre", ["8_corta.sql", "008-guion.sql", "R_una.sql"])
def test_nombres_invalidos(tmp_path, nombre):
    (tmp_path / nombre).write_text("SELECT 1;", encoding="utf-8")
    with pytest.raises(migrate.ErrorMigracion, match="Nombre de migración inválido"):
        migrate.descubrir(tmp_path)


# ── Reglas de los datos ─────────────────────────────────────────────────
def test_solo_una_version_activa_por_modelo(bd):
    crudo(bd, "INSERT INTO model_version (nombre_modelo, activo) VALUES ('m', TRUE), ('m', FALSE), ('otro', TRUE)")
    with pytest.raises(IntegrityError):
        crudo(bd, "INSERT INTO model_version (nombre_modelo, activo) VALUES ('m', TRUE)")


FUENTE = '{"nombre": "EVA", "fecha_disponible": "2026-08-28", "referencia": "https://www.datos.gov.co/d/uejq-wxrr"}'


def test_las_fuentes_del_modelo_se_validan(bd):
    casos = [
        (f"[{FUENTE}]", True),
        (f"[{FUENTE}, {FUENTE}]", True),
        ("[]", False),
        ("{}", False),
        ('[{"nombre": "EVA"}]', False),
        (f'[{FUENTE}, {{"nombre": "", "fecha_disponible": "2026-08-28", "referencia": "x"}}]', False),
        ('[{"nombre": "EVA", "fecha_disponible": "agosto", "referencia": "x"}]', False),
    ]
    insertar = "INSERT INTO model_version (nombre_modelo, fecha_corte, fuentes) VALUES ('m', '2026-08-28', CAST(:f AS jsonb))"
    for fuentes, valida in casos:
        try:
            sql(bd, insertar, f=fuentes)
            aceptada = True
        except IntegrityError:
            aceptada = False
        assert aceptada is valida, fuentes


def test_la_referencia_va_completa_y_es_anterior_al_pronostico(bd):
    crudo(bd, DATOS + "INSERT INTO model_version (nombre_modelo) VALUES ('m');")
    insertar = """INSERT INTO pred_pronostico (id_version, id_municipio, id_cultivo, anio, tipo, escenario, rendimiento_predicho,
        referencia_t_ha, referencia_anio) VALUES (1, '73268', 1, 2027, 'pronostico', :e, 5, :t, :a)"""
    sql(bd, insertar, e="Neutral", t=5.5, a=2025)
    sql(bd, insertar, e="El Niño", t=None, a=None)
    for t, a in [(5.5, None), (None, 2025), (5.5, 2027)]:
        with pytest.raises(IntegrityError):
            sql(bd, insertar, e="La Niña", t=t, a=a)


# ── Permisos ────────────────────────────────────────────────────────────
PERMISOS = [
    ("alpa_web", "SELECT * FROM fact_produccion_agricola", True),
    ("alpa_web", "SELECT * FROM v_dashboard_agro", True),
    ("alpa_web", "SELECT * FROM fuente_dato", True),
    ("alpa_web", "SELECT * FROM v_precio_actual, pred_precio, informe_precio_diario", True),
    ("alpa_web", "SELECT * FROM v_ingest_run", True),
    ("alpa_web", "SELECT error FROM ingest_run", False),               # textos de error internos
    ("alpa_web", "DELETE FROM informe_precio_diario", False),
    ("alpa_web", "INSERT INTO chat_rate VALUES ('global', CURRENT_DATE, 1)", True),
    ("alpa_web", "SELECT * FROM chat_session", False),
    ("alpa_web", "INSERT INTO chat_message (role) VALUES ('user')", False),
    ("alpa_web", "UPDATE model_version SET activo = FALSE", False),
    ("alpa_web", "INSERT INTO dim_region_natural (nombre_region) VALUES ('x')", False),
    ("alpa_web", "DELETE FROM fact_produccion_agricola", False),
    ("alpa_web", "SELECT * FROM schema_migrations", False),
    ("alpa_web", "CREATE TABLE x (id INT)", False),
    ("alpa_carga", "INSERT INTO dim_region_natural (nombre_region) VALUES ('x')", True),
    ("alpa_carga", "INSERT INTO model_version (nombre_modelo) VALUES ('x')", True),
    ("alpa_carga", "DELETE FROM fuente_dato", True),
    ("alpa_carga", "INSERT INTO ingest_run (fuente) VALUES ('x')", True),
    ("alpa_carga", "INSERT INTO informe_precio_diario (fecha, payload) VALUES (CURRENT_DATE, '{}')", True),
    ("alpa_carga", "UPDATE fact_precio_diario SET precio_prom_kg = 1", True),
    ("alpa_carga", "SELECT * FROM schema_migrations, schema_repetibles", True),
    ("alpa_carga", "DELETE FROM schema_migrations", False),
    ("alpa_carga", "SELECT * FROM chat_message", False),
    ("alpa_carga", "TRUNCATE fact_produccion_agricola", False),
    ("alpa_carga", "DROP TABLE pred_pronostico", False),
    ("alpa_carga", "CREATE TABLE x (id INT)", False),
    ("alpa_tableros", "SELECT * FROM v_dashboard_agro, v_metricas_modelo", True),
    ("alpa_tableros", "SELECT * FROM v_precios_diarios, v_pronostico_precios, v_metricas_precios", True),
    ("alpa_tableros", "SELECT * FROM fact_produccion_agricola", False),
    ("alpa_tableros", "SELECT * FROM ingest_run", False),
    ("alpa_tableros", "SELECT * FROM chat_message", False),
    ("alpa_tableros", "DELETE FROM fact_produccion_agricola", False),
]


def puede(engine, rol, sentencia) -> bool:
    with engine.connect() as conn:
        conn.exec_driver_sql(f"SET ROLE {rol}")
        try:
            conn.exec_driver_sql(sentencia)
            return True
        except ProgrammingError as exc:
            assert "permission denied" in str(exc) or "must be owner" in str(exc), exc
            return False
        finally:
            conn.rollback()


def test_permisos_de_los_roles(bd):
    for rol, sentencia, permitido in PERMISOS:
        assert puede(bd, rol, sentencia) is permitido, (rol, sentencia)
    with bd.connect() as conn:
        limites = dict(conn.exec_driver_sql("SELECT rolname, rolconfig::text FROM pg_roles WHERE rolname LIKE 'alpa_%%'").all())
    assert "statement_timeout=20s" in limites["alpa_web"]
    assert "statement_timeout=10min" in limites["alpa_tableros"]          # Power BI importa vistas enteras


REPETIBLES = [n for n in NUEVAS if n.startswith("R__")]


def test_con_seguridad_por_filas_los_roles_siguen_viendo_los_datos(bd):
    """RLS sin política devuelve cero filas sin avisar: la web parecería vacía."""
    crudo(bd, "INSERT INTO dim_region_natural (nombre_region) VALUES ('Andina')")
    for (tabla,) in sql(bd, "SELECT relname FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace"):
        crudo(bd, f'ALTER TABLE "{tabla}" ENABLE ROW LEVEL SECURITY')
    assert migrate.estado(bd)["pendientes"] == REPETIBLES
    assert migrate.aplicar(bd) == REPETIBLES
    assert migrate.aplicar(bd) == []
    for rol in ("alpa_web", "alpa_carga"):
        with bd.connect() as conn:
            conn.exec_driver_sql(f"SET ROLE {rol}")
            assert conn.exec_driver_sql("SELECT count(*) FROM dim_region_natural").scalar() == 1, rol
    test_permisos_de_los_roles(bd)
    carga = create_engine(bd.url, connect_args={"options": "-c role=alpa_carga"})
    init_schema(carga)              # primera línea del ETL: lee schema_migrations, que también tiene RLS
    carga.dispose()


def test_repetir_los_permisos_no_recrea_las_politicas(bd):
    """CREATE POLICY bloquea la tabla: repetirlo en cada migración provoca interbloqueos con la web en marcha."""
    crudo(bd, "ALTER TABLE dim_municipio ENABLE ROW LEVEL SECURITY")
    crudo(bd, "CREATE TABLE tabla_ajena (id INT); ALTER TABLE tabla_ajena ENABLE ROW LEVEL SECURITY; GRANT SELECT ON tabla_ajena TO PUBLIC")
    assert migrate.aplicar(bd) == REPETIBLES
    antes = sql(bd, "SELECT oid FROM pg_policy ORDER BY 1")
    assert migrate.aplicar(bd) == []                         # una tabla ajena con RLS no deja permisos pendientes para siempre
    crudo(bd, "UPDATE schema_repetibles SET checksum = 'otra'")
    assert migrate.aplicar(bd) == REPETIBLES
    assert sql(bd, "SELECT oid FROM pg_policy ORDER BY 1") == antes


def test_una_copia_restaurada_recupera_roles_y_permisos(bd, monkeypatch):
    crudo(bd, "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM alpa_web")       # como tras pg_restore --no-acl
    assert migrate.estado(bd)["pendientes"] == REPETIBLES
    migrate.aplicar(bd)
    assert puede(bd, "alpa_web", "SELECT * FROM v_dashboard_agro")
    assert migrate.estado(bd)["pendientes"] == []
    # Los roles son de todo el servidor y otras pruebas los usan: aquí se simula que falta uno en vez de borrarlo.
    monkeypatch.setattr(migrate, "CLAVES_ROL", {**migrate.CLAVES_ROL, "alpa_ausente": "X"})
    assert migrate.estado(bd)["pendientes"] == REPETIBLES


def test_la_api_publica_de_supabase_queda_sin_acceso(bd_vacia):
    existia = sql(bd_vacia, "SELECT 1 FROM pg_roles WHERE rolname = 'anon'")
    if not existia:
        crudo(bd_vacia, "CREATE ROLE anon")
    try:
        crudo(bd_vacia, "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon")
        migrate.aplicar(bd_vacia)
        crudo(bd_vacia, "CREATE TABLE fact_posterior (id SERIAL)")
        abiertas = sql(bd_vacia, """SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
            AND relkind IN ('r', 'v') AND has_table_privilege('anon', oid, 'SELECT, INSERT, UPDATE, DELETE')""")
        assert abiertas == []
    finally:
        if not existia:
            crudo(bd_vacia, "DROP OWNED BY anon; DROP ROLE anon")


@pytest.fixture
def rol_web_intacto(bd):
    """Los roles son de todo el servidor: al terminar, alpa_web queda como estaba."""
    previo = sql(bd, "SELECT rolcanlogin, rolpassword FROM pg_authid WHERE rolname = 'alpa_web'")[0]
    yield
    with bd.begin() as conn:
        conn.exec_driver_sql("ALTER ROLE alpa_web " + ("LOGIN" if previo[0] else "NOLOGIN"))
        conn.exec_driver_sql("ALTER ROLE alpa_web PASSWORD " + (f"'{previo[1]}'" if previo[1] else "NULL"))


@pytest.mark.parametrize("solo_texto", [False, True], ids=["cifrada", "como la pide Neon"])
def test_la_clave_habilita_el_rol(bd, url_prueba, rol_web_intacto, monkeypatch, solo_texto):
    parametros = dict(host=url_prueba.host, port=url_prueba.port, dbname=url_prueba.database, user="alpa_web")
    clave = "clave-de-prueba-con-%-y-'comilla'"
    if solo_texto:
        def rechazar(*a, **k):
            raise DBAPIError("ALTER ROLE", None, psycopg2.InternalError("Neon only supports being given plaintext passwords"))
        monkeypatch.setattr("psycopg2.extensions.encrypt_password", rechazar)
    with pytest.raises(migrate.ErrorMigracion, match="al menos 12"):
        migrate.fijar_clave(bd, "alpa_web", "corta")
    migrate.fijar_clave(bd, "alpa_web", clave)
    guardada = sql(bd, "SELECT rolpassword FROM pg_authid WHERE rolname = 'alpa_web'")[0][0]
    assert guardada.startswith("SCRAM-SHA-256$") and clave not in guardada
    psycopg2.connect(password=clave, **parametros).close()
    with pytest.raises(psycopg2.OperationalError):
        psycopg2.connect(password="otra-clave-cualquiera", **parametros)


def test_si_el_servidor_rechaza_la_clave_el_error_no_la_muestra(bd, monkeypatch):
    clave = "clave-que-no-debe-aparecer"
    def rechazar(*a, **k):
        raise DBAPIError(f"ALTER ROLE alpa_web PASSWORD '{clave}'", None, psycopg2.InternalError("insecure password"))
    monkeypatch.setattr("psycopg2.extensions.encrypt_password", rechazar)
    with pytest.raises(migrate.ErrorMigracion, match="insecure password") as e:
        migrate.fijar_clave(bd, "alpa_web", clave)
    assert clave not in str(e.value) and e.value.__suppress_context__
