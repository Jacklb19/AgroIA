"""Datos sintéticos de desarrollo: cargan en una base recién migrada y nunca se mezclan con otros."""
import pytest
from sqlalchemy import create_engine, text

from load import semilla_prueba

pytestmark = pytest.mark.db


def test_carga_una_sola_vez(bd):
    semilla_prueba.cargar(bd)
    with bd.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM pred_pronostico WHERE tipo = 'pronostico'")).scalar() == 90
        # Filas de relleno con las que las pruebas de la web comprueban que lo sintético no se publica.
        for tabla in ("fact_alerta_enso", "fact_precios_insumos", "fuente_dato"):
            assert conn.execute(text(f"SELECT COUNT(DISTINCT es_sintetico) FROM {tabla}")).scalar() == 2
        # Solo Ibagué, que no tiene historia, queda sin referencia.
        assert conn.execute(text("""
            SELECT DISTINCT id_municipio FROM pred_pronostico WHERE tipo = 'pronostico' AND referencia_t_ha IS NULL
        """)).scalars().all() == ["73001"]
    with pytest.raises(semilla_prueba.ErrorSemilla, match="ya tiene datos"):
        semilla_prueba.cargar(bd)


def test_se_niega_en_un_servidor_remoto():
    remoto = create_engine("postgresql+psycopg2://u:p@db.ejemplo.com/postgres")
    with pytest.raises(semilla_prueba.ErrorSemilla, match="servidor local"):
        semilla_prueba.cargar(remoto)
