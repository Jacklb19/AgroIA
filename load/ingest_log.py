"""Bitácora de las cargas de precios (tabla ingest_run). La web la muestra con la vista v_ingest_run, sin los errores."""
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import text

BOLETIN, SERVICIO_WEB, PRONOSTICO, INFORME = "sipsa_excel", "sipsa_soap", "forecast_precio", "informe_precio"


@dataclass
class Etapa:
    """Lo que el bloque `with` quiere dejar anotado al terminar."""
    estado: str = "ok"
    filas: int | None = None
    fecha_dato: date | None = None
    publicado: datetime | None = None


@contextmanager
def registrar_etapa(engine, fuente: str, referencia: str | None = None):
    """Anota cuándo empezó una etapa y cómo terminó. Si el bloque falla, queda en error y la excepción sigue su curso."""
    with engine.begin() as conn:
        id_ = conn.execute(text("INSERT INTO ingest_run (fuente, source_ref) VALUES (:f, :r) RETURNING id"),
                           {"f": fuente, "r": referencia}).scalar()
    etapa, error = Etapa(), None
    try:
        yield etapa
    except BaseException as exc:
        etapa.estado, error = "error", f"{type(exc).__name__}: {exc}"[:2000]
        raise
    finally:
        with engine.begin() as conn:
            conn.execute(text("""
                UPDATE ingest_run SET finished_at = NOW(), status = :estado, filas_nuevas = :filas, fecha_dato_max = :fecha,
                    source_last_modified = :publicado, error = :error WHERE id = :id"""),
                {"estado": etapa.estado, "filas": etapa.filas, "fecha": etapa.fecha_dato, "publicado": etapa.publicado,
                 "error": error, "id": id_})


def ultima_correcta(engine, fuente: str, referencia: str | None = None):
    """La última vez que la etapa terminó bien: finished_at y source_last_modified. None si nunca."""
    with engine.connect() as conn:
        return conn.execute(text("""
            SELECT finished_at, source_last_modified FROM ingest_run
            WHERE fuente = :f AND status = 'ok' AND source_ref IS NOT DISTINCT FROM COALESCE(:r, source_ref)
            ORDER BY started_at DESC LIMIT 1"""), {"f": fuente, "r": referencia}).first()


def pendiente(engine, etapa: str) -> bool:
    """¿Entraron precios después de la última vez que esta etapa terminó bien?"""
    with engine.connect() as conn:
        return conn.execute(text("""
            SELECT COALESCE(MAX(finished_at) FILTER (WHERE fuente IN (:boletin, :servicio) AND filas_nuevas > 0)
                            > MAX(started_at) FILTER (WHERE fuente = :etapa), TRUE)
            FROM ingest_run WHERE status = 'ok'"""),
            {"boletin": BOLETIN, "servicio": SERVICIO_WEB, "etapa": etapa}).scalar()
