"""
Precios mayoristas de cada día (SIPSA, DANE): carga, pronóstico a diez días hábiles e informe.

  python run_prices.py                      lo que haya nuevo; es lo que corre cada día hábil
  python run_prices.py --mode historial     todo el historial, desde febrero de 2020 (descarga unos 300 MB)
  python run_prices.py --mode pronostico    repite la validación del modelo y el pronóstico
  python run_prices.py --mode informe       rehace los informes guardados y el del último día
  python run_prices.py --mode catalogo      pone al día el catálogo de fuentes con lo que ya está cargado

El boletín en Excel sale primero y trae menos mercados. El servicio web los trae todos, con mínimo y máximo, pero solo entrega
el historial completo: se descarga cuando va por detrás del boletín y una vez por semana, para recoger las correcciones del DANE.

Si algo falla o los precios llevan días sin cambiar, avisa y termina con código 1.
"""
import argparse
import logging
import sys
from datetime import date, datetime, timedelta, timezone

import numpy as np

from clean.clean_precios_diarios import limpiar_boletin, limpiar_diarios
from config.precios import SIN_MERCADO
from extract.extract_sipsa import extract_precios_diarios
from extract.extract_sipsa_diario import buscar_boletin, extract_boletin
from load.db import get_engine, init_schema
from load.ingest_log import BOLETIN, INFORME, PRONOSTICO, SERVICIO_WEB, pendiente, registrar_etapa, ultima_correcta
from load.load_precios import actualizar_catalogo, cargar_precios, ultima_fecha
from utils.alertas import enviar_alerta

logger = logging.getLogger("precios")

COLOMBIA = timezone(timedelta(hours=-5))
HISTORIAL = "historial"
REVISION = timedelta(days=7)      # cada cuánto se vuelve a cargar todo el historial
VENTANA = timedelta(days=7)       # días que se vuelven a cargar en los demás casos: el DANE completa los más recientes
ATRASO_MAXIMO = 4                 # días hábiles; dos festivos seguidos no son una falla


def cargar_boletin(engine, hoy: date) -> date | None:
    """Carga el último boletín si es nuevo o el DANE lo cambió. Devuelve su fecha."""
    boletin = buscar_boletin(hoy)
    if boletin is None:
        logger.warning("No hay boletín en la última semana")
        return None
    dia = f"{boletin.fecha}"
    previa = ultima_correcta(engine, BOLETIN, dia)
    with registrar_etapa(engine, BOLETIN, dia) as etapa:
        etapa.fecha_dato, etapa.publicado = boletin.fecha, boletin.publicado
        if previa and previa.source_last_modified == boletin.publicado:
            etapa.estado = "sin_cambios"
        else:
            etapa.filas = cargar_precios(engine, limpiar_boletin(extract_boletin(boletin)), "excel")
    return boletin.fecha


def cargar_servicio_web(engine, desde: date | None = None):
    """Descarga todo el historial y carga lo publicado a partir de `desde` (sin fecha, todo)."""
    with registrar_etapa(engine, SERVICIO_WEB, f"desde {desde}" if desde else HISTORIAL) as etapa:
        precios = limpiar_diarios(extract_precios_diarios())
        etapa.fecha_dato = precios["fecha"].max().date()
        etapa.filas = cargar_precios(engine, precios[precios["fecha"] >= str(desde)] if desde else precios, "soap")


def actualizar_servicio_web(engine, esperado: date, ahora: datetime):
    """Decide si hace falta la descarga: la primera vez, cada semana o si falta el día `esperado`."""
    ultima, revision = ultima_fecha(engine, "soap"), ultima_correcta(engine, SERVICIO_WEB, HISTORIAL)
    if ultima is None or revision is None or ahora - revision.finished_at >= REVISION:
        cargar_servicio_web(engine)
    elif ultima < esperado:
        cargar_servicio_web(engine, ultima - VENTANA)


def pronosticar(engine, revalidar: bool = False):
    from models.train_precio_forecast import pronosticar as calcular      # xgboost tarda en cargar y casi nunca hace falta

    with registrar_etapa(engine, PRONOSTICO) as etapa:
        etapa.fecha_dato = ultima_fecha(engine)
        etapa.filas = len(calcular(engine, revalidar))


def informar(engine, rehacer: bool = False):
    """El informe del último día y, con `rehacer`, también los que ya estaban: hace falta si cambia cómo se calculan."""
    from models.informe_precios import generar_informe, informes_guardados

    with registrar_etapa(engine, INFORME) as etapa:
        etapa.fecha_dato = ultima_fecha(engine)
        for fecha in informes_guardados(engine) if rehacer else []:
            if fecha != etapa.fecha_dato:
                generar_informe(engine, fecha)
        etapa.filas = generar_informe(engine, etapa.fecha_dato)["cobertura"]["series_con_dato"]


def actualizar(engine, ahora: datetime) -> list[str]:
    """Hace lo que toque hoy. Un paso que falla no detiene a los demás. Devuelve los problemas."""
    hoy, problemas, boletin = ahora.astimezone(COLOMBIA).date(), [], None

    def intentar(nombre, paso, *args):
        try:
            return paso(*args)
        except Exception as exc:
            logger.exception("Falló: %s", nombre)
            problemas.append(f"{nombre}: {type(exc).__name__}: {exc}")

    boletin = intentar("boletín", cargar_boletin, engine, hoy)
    # Sin boletín se espera el último día de mercado. Si fue festivo y no hubo precios, a lo sumo se descarga una vez de más.
    esperado = boletin or np.busday_offset(hoy, 0, roll="backward", holidays=SIN_MERCADO).item()
    intentar("servicio web", actualizar_servicio_web, engine, esperado, ahora)
    intentar("catálogo", actualizar_catalogo, engine)
    if intentar("pronóstico", pendiente, engine, PRONOSTICO):
        intentar("pronóstico", pronosticar, engine)
    if intentar("informe", pendiente, engine, INFORME):
        intentar("informe", informar, engine)

    ultima = intentar("últimos precios", ultima_fecha, engine)
    if ultima and (atraso := np.busday_count(ultima, hoy, holidays=SIN_MERCADO)) > ATRASO_MAXIMO:
        problemas.append(f"el último precio es del {ultima}, hace {atraso} días hábiles")
    return problemas


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Precios mayoristas de cada día")
    parser.add_argument("--mode", choices=["diario", "historial", "pronostico", "informe", "catalogo"], default="diario")
    modo = parser.parse_args(argv).mode
    logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")
    try:
        engine = get_engine()
        init_schema(engine)
        if modo == "diario":
            problemas = actualizar(engine, datetime.now(timezone.utc))
        else:
            problemas = []
            {"historial": lambda e: (cargar_servicio_web(e), actualizar_catalogo(e)),
             "pronostico": lambda e: pronosticar(e, revalidar=True), "informe": lambda e: informar(e, rehacer=True),
             "catalogo": actualizar_catalogo}[modo](engine)
    except Exception as exc:
        logger.exception("No se pudo terminar")
        problemas = [f"{type(exc).__name__}: {exc}"]
    if problemas:
        enviar_alerta("Problemas en la carga de precios", "\n".join(problemas))
        logger.error("Terminó con problemas: %s", "; ".join(problemas))
    return 1 if problemas else 0


if __name__ == "__main__":
    sys.exit(main())
