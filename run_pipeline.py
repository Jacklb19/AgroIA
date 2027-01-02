"""
Carga de datos y entrenamiento de Alpa.

  python run_pipeline.py --once                  todos los datos y el modelo
  python run_pipeline.py --once --mode core      municipios, calendario, El Niño y producción
  python run_pipeline.py --once --mode extended  clima, precios, insumos, suelo y censo
  python run_pipeline.py --once --mode models    reentrena el pronóstico y publica la versión nueva
  python run_pipeline.py                         queda programado: lunes a las 2:00 a. m.

Cada fuente es un paso independiente. Si una falla, su tabla queda como estaba, las demás siguen y el programa termina
con código 1. Ningún paso sustituye un dato que falta por uno simulado.
"""
import argparse
import logging
import sys
import time
from datetime import date
from functools import cached_property

import pandas as pd
from rich.console import Console

from clean.clean_clima import limpiar_lluvia
from clean.clean_municipios import Municipios, asignar_estaciones
from clean.clean_precios import catalogo_mercados, normalizar_sipsa, resumir_abastecimiento, unir_precios
from clean.clean_produccion import agregar_produccion, catalogo_cultivos
from clean.clima_municipal import REFERENCIA, clima_completo, lluvia_municipal
from config.settings import CLIMA_YEAR_START, LOGS_DIR, YEAR_START
from extract.extract_aptitud import extract_aptitud
from extract.extract_chirps import extract_chirps, ultimo_publicado
from extract.extract_cna import extract_cna
from extract.extract_divipola import extract_divipola
from extract.extract_elevacion import extract_elevacion
from extract.extract_ideam_clima import extract_lluvia_estaciones
from extract.extract_ideam_estaciones import extract_estaciones
from extract.extract_insumos import extract_insumos
from extract.extract_insumos_sipsa import LLAVE as LLAVE_INSUMO
from extract.extract_insumos_sipsa import extract_insumos_departamento
from extract.extract_nasa_power import extract_nasa_power
from extract.extract_noaa_enso import extract_noaa_enso
from extract.extract_normales import extract_normales
from extract.extract_produccion import extract_produccion
from extract.extract_sipsa import extract_abastecimiento, extract_precios_diarios, extract_precios_mensuales
from load import load_dimensions as dim
from load import load_facts as fact
from load.db import MINIMO, get_engine, init_schema
from load.fuentes import registrar

console = Console(legacy_windows=False)
logger = logging.getLogger("pipeline")
MES = ["anio", "mes"]


def _periodo(df: pd.DataFrame) -> str:
    """Primer y último periodo de una tabla: "2019-2025" o "2018-12 a 2026-10"."""
    if "mes" not in df:
        return f"{int(df['anio'].min())}-{int(df['anio'].max())}"
    meses = df["anio"].astype(int) * 100 + df["mes"].astype(int)
    return " a ".join(f"{m // 100}-{m % 100:02d}" for m in (meses.min(), meses.max()))


class Carga:
    """Una ejecución. Lo que comparten varios pasos se descarga una sola vez."""

    def __init__(self, engine, minimo: float = MINIMO):
        self.engine, self.minimo = engine, minimo

    @cached_property
    def divipola(self) -> pd.DataFrame:
        return extract_divipola()

    @cached_property
    def cabeceras(self) -> pd.DataFrame:
        puntos = self.divipola.rename(columns={"id_municipio": "id"})[["id", "lat", "lon"]]
        return puntos.assign(altitud=extract_elevacion(puntos))

    @cached_property
    def ultimo_mes(self) -> pd.Period:
        """Último mes completo que ya publicaron las fuentes de clima."""
        return ultimo_publicado(pd.Period(date.today(), "M") - 1)

    @cached_property
    def nasa(self) -> dict[str, pd.DataFrame]:
        return extract_nasa_power(date(REFERENCIA[0], 1, 1), self.ultimo_mes.start_time.date())

    @cached_property
    def normales(self) -> pd.DataFrame:
        return extract_normales()

    # ── Pasos ───────────────────────────────────────────────────────────

    def municipios(self):
        """Municipios, calendario y El Niño"""
        oni = extract_noaa_enso()
        dim.load_dim_region_natural(self.engine)
        dim.load_dim_tiempo(self.engine, oni)
        dim.load_dim_municipio(self.engine, self.divipola, self.cabeceras["altitud"])
        fact.load_fact_alerta_enso(self.engine, oni, self.minimo)
        registrar(self.engine, "gdxc-w37w", self.divipola, "División vigente", ["id_municipio"])
        registrar(self.engine, "GLO-90", self.cabeceras, "2021", ["id"], date(2021, 1, 1))
        registrar(self.engine, "ONI", oni, _periodo(oni), MES)

    def produccion(self):
        """Producción agrícola (EVA)"""
        eva = extract_produccion()
        dim.load_dim_cultivo(self.engine, catalogo_cultivos(eva))
        fact.load_fact_produccion(self.engine, agregar_produccion(eva), self.minimo)
        registrar(self.engine, "uejq-wxrr", eva, _periodo(eva))

    def clima(self):
        """Clima mensual de cada municipio"""
        chirps = extract_chirps(self.cabeceras, date(REFERENCIA[0], 1, 1), self.ultimo_mes.start_time.date())
        clima = clima_completo(self.cabeceras, self.normales, self.nasa, YEAR_START)
        fact.load_fact_clima_municipio(self.engine, clima.merge(lluvia_municipal(chirps, YEAR_START), on=["id", *MES]), self.minimo)
        registrar(self.engine, "CHIRPS", chirps, _periodo(chirps), ["id", *MES])
        registrar(self.engine, "nsz2-kzcq", self.normales, "1991-2020", ["id_estacion", "variable"])
        # Una fila por variable, mes y celda de la malla.
        nasa = pd.concat({v: t.stack(future_stack=True) for v, t in self.nasa.items()}).rename("valor")
        nasa = nasa.rename_axis(["variable", "periodo", "celda"]).reset_index()
        registrar(self.engine, "NASA-POWER", nasa, f"{nasa['periodo'].min()} a {nasa['periodo'].max()}",
                  ["variable", "periodo", "celda"])

    def estaciones(self):
        """Lluvia medida en estaciones del IDEAM"""
        estaciones = extract_estaciones()
        estaciones["id_municipio"] = asignar_estaciones(estaciones, self.divipola)
        dim.load_dim_estacion_ideam(self.engine, estaciones)
        registrar(self.engine, "hp9r-jxuu", estaciones, "Catálogo vigente", ["id_estacion"])

        lluvia = extract_lluvia_estaciones(f"{CLIMA_YEAR_START}-01", str(self.ultimo_mes))
        puntos = (estaciones[estaciones["id_estacion"].isin(lluvia["id_estacion"])]
                  .rename(columns={"id_estacion": "id", "altitud_msnm": "altitud"})[["id", "lat", "lon", "altitud"]]
                  .reset_index(drop=True))
        chirps = extract_chirps(puntos, date(CLIMA_YEAR_START, 1, 1), self.ultimo_mes.start_time.date())
        clima = clima_completo(puntos, self.normales, self.nasa, CLIMA_YEAR_START).rename(columns={"id": "id_estacion"})
        medida = limpiar_lluvia(lluvia, chirps)
        fact.load_fact_clima_mensual(self.engine, medida.merge(clima, on=["id_estacion", *MES]), self.minimo)
        registrar(self.engine, "s54a-sgyg", lluvia, _periodo(medida), ["id_estacion", "sensor", *MES])

    def precios(self):
        """Precios mayoristas y abastecimiento (SIPSA)"""
        diarios, mensuales, abasto = normalizar_sipsa(
            extract_precios_diarios(), extract_precios_mensuales(), extract_abastecimiento(),
            antes_de=date.today().replace(day=1))
        precios, toneladas = unir_precios(diarios, mensuales), resumir_abastecimiento(abasto)
        columnas = ["producto", "cultivo"]
        dim.load_dim_central_abastos(self.engine, catalogo_mercados(
            pd.concat([precios["mercado"], toneladas["mercado"]]), Municipios(self.divipola)))
        dim.load_dim_producto_mayorista(self.engine, pd.concat([precios[columnas], toneladas[columnas]]))
        fact.load_fact_precios_mayoristas(self.engine, precios, self.minimo)
        fact.load_fact_abastecimiento(self.engine, toneladas, self.minimo)
        fact.retirar_productos_de_dim_cultivo(self.engine)
        fact.retirar_mercados_sin_datos(self.engine)
        registrar(self.engine, "SIPSA", pd.concat([diarios, mensuales], join="inner"), _periodo(precios))
        registrar(self.engine, "SIPSA-A", abasto, _periodo(toneladas))

    def insumos(self):
        """Índice de precios de insumos (IPIA)"""
        insumos = extract_insumos()
        fact.load_fact_precios_insumos(self.engine, insumos, self.minimo)
        registrar(self.engine, "gwbi-fnzs", insumos, _periodo(insumos), ["nombre_insumo", *MES])

    def insumos_en_pesos(self):
        """Precios de insumos por departamento (SIPSA-I)"""
        insumos = extract_insumos_departamento()
        dim.load_dim_insumo(self.engine, insumos)
        fact.load_fact_precio_insumo_departamento(self.engine, insumos, self.minimo)
        registrar(self.engine, "SIPSA-I", insumos, _periodo(insumos), LLAVE_INSUMO)

    def suelo(self):
        """Aptitud del suelo (UPRA)"""
        aptitud = extract_aptitud()
        fact.load_fact_aptitud_suelo(self.engine, aptitud, self.minimo)
        registrar(self.engine, "SIPRA", aptitud, "Mapas vigentes", ["id_municipio", "cultivo"])

    def censo(self):
        """Censo Nacional Agropecuario 2014"""
        censo = extract_cna()
        fact.load_fact_censo_agropecuario(self.engine, censo, self.minimo)
        registrar(self.engine, "CNA-2014", censo, "2014", ["id_municipio"], date(2014, 12, 31))

    def pronostico(self):
        """Pronóstico de rendimiento"""
        from models.train_pronostico import train_and_forecast

        train_and_forecast(engine=self.engine, write=True)


PASOS = {
    "core": [Carga.municipios, Carga.produccion],
    "extended": [Carga.clima, Carga.estaciones, Carga.precios, Carga.insumos, Carga.insumos_en_pesos,
                 Carga.suelo, Carga.censo],
    "models": [Carga.pronostico],
}


def ejecutar(mode: str = "all", engine=None, minimo: float = MINIMO) -> bool:
    """Corre los pasos y devuelve True si todos terminaron bien."""
    engine = engine or get_engine()
    init_schema(engine)
    carga, fallos = Carga(engine, minimo), 0
    for paso in [p for grupo, pasos in PASOS.items() if mode in (grupo, "all") for p in pasos]:
        inicio = time.monotonic()
        try:
            paso(carga)
            console.print(f"[green]✔[/green] {paso.__doc__} [dim]{time.monotonic() - inicio:.0f} s[/dim]")
        except Exception as exc:      # un paso no debe tumbar a los demás
            fallos += 1
            logger.exception("Falló: %s", paso.__doc__)
            console.print(f"[red]✘ {paso.__doc__}[/red]: {type(exc).__name__}: {exc}")
    console.print("Todo quedó cargado." if not fallos else f"[red]{fallos} pasos fallaron.[/red] El detalle está en {LOGS_DIR / 'etl_run.log'}")
    return not fallos


def main():
    parser = argparse.ArgumentParser(description="Carga de datos y entrenamiento de Alpa")
    parser.add_argument("--once", action="store_true", help="ejecuta una vez y termina")
    parser.add_argument("--mode", choices=[*PASOS, "all"], default="all", help="qué parte ejecutar")
    parser.add_argument("--aceptar-menos", action="store_true",
                        help="reemplaza una tabla aunque la carga traiga muchas menos filas. Solo para la primera carga sobre una "
                             "base de una versión anterior, que tenía datos simulados")
    args = parser.parse_args()
    if args.aceptar_menos and not args.once:
        parser.error("--aceptar-menos solo se usa con --once.")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
                        handlers=[logging.FileHandler(LOGS_DIR / "etl_run.log", encoding="utf-8")])
    if args.once:
        sys.exit(0 if ejecutar(args.mode, minimo=0 if args.aceptar_menos else MINIMO) else 1)

    from apscheduler.schedulers.blocking import BlockingScheduler

    programador = BlockingScheduler(timezone="America/Bogota")
    programador.add_job(ejecutar, "cron", day_of_week="mon", hour=2, kwargs={"mode": args.mode})
    console.print("Programado para los lunes a las 2:00 a. m. (Bogotá). Ctrl+C para detener.")
    try:
        programador.start()
    except (KeyboardInterrupt, SystemExit):
        console.print("Detenido.")


if __name__ == "__main__":
    main()
