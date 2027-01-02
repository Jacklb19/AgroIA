"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { motion } from "motion/react";
import SerieChart from "./charts/SerieChart";
import HBars from "./charts/HBars";
import { Barra, BarraPartes } from "./Barra";
import EstadoDatos from "./EstadoDatos";
import PreciosInsumos from "./PreciosInsumos";
import Tablero from "./Tablero";
import { ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { aniosDePrueba, balance, enLista, lecturaEnso, medidaDe, numero, plural, porQueAnio, sobreRepetidas } from "./lecturas";
import { Panel, Pestanas, Tabs } from "./Tabs";
import Termino from "./Termino";
import { AvisoEnlace, Cabeza, Estado, Source } from "./ui";
import useConsulta from "./useConsulta";
import { buscarEn } from "@/lib/buscar";
import { cultivoVisual } from "@/lib/cultivos";
import { fmtNum } from "@/lib/format";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";

const TABS = [
  { id: "resumen",       label: "Resumen",              icon: Icon.barChart, Vista: Resumen },
  { id: "precios",       label: "Precios e insumos",    icon: Icon.trend,    Vista: PreciosInsumos },
  { id: "tablero",       label: "Tablero interactivo",  icon: Icon.layers,   Vista: Tablero },
  { id: "actualizacion", label: "De cuándo son",        icon: Icon.calendar, Vista: EstadoDatos },
];

/* ── Calidad del modelo ──────────────────────────────────────────────── */
function CalidadModelo({ modelo }) {
  const { metricas } = modelo, { anios: aCuantos, anio, todas, modelo: m, cobertura } = medidaDe(modelo);
  const anios = aniosDePrueba(metricas);
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>¿Qué tan bien predice el modelo?</h2>
          {m && (
            <p className="panel-sub">
              Lo entrenamos solo con {aCuantos > 1 ? "lo que se sabía dos años antes" : "los años anteriores"} y comparamos {plural(m.n, "pronóstico", "pronósticos")}
              {anios.length > 0 && ` de ${enLista(anios)}`} con lo que realmente pasó.
              {aCuantos > 1 && ` El de ${anio} va con esa misma anticipación.`}
            </p>
          )}
        </div>
      </div>
      <div className="card-body">
        {!m && <p className="panel-empty">Esta versión del modelo no guardó sus métricas de prueba.</p>}
        {m && (
          <div className="kpi-row">
            <div className="kpi"><div className="v">{numero(cobertura * 100)}&nbsp;%</div><div className="l">Casos en que el valor real cayó dentro del rango estimado</div></div>
            <div className="kpi"><div className="v">{fmtNum(m.mae, 2)}&nbsp;<small>t/ha</small></div><div className="l"><Termino id="error_medio" /> frente al valor real</div></div>
            <div className="kpi"><div className="v">{fmtNum(m.r2, 2)}</div><div className="l">R²: explica el {fmtNum(m.r2 * 100, 0)}&nbsp;% de las diferencias de rendimiento</div></div>
          </div>
        )}
        {todas && (
          <>
            <div className="compare-bars">
              <div className="compare-head"><span>Frente a métodos simples</span><span><Termino id="rmse">Error grande (RMSE, t/ha)</Termino></span></div>
              {todas.filas.map((f, i) => (
                <div key={f.metodo} className={`cmp ${f.propio ? "main" : ""}`}>
                  <span className="cmp-lbl">{f.metodo}</span>
                  <Barra parte={f.rmse / Math.max(...todas.filas.map((x) => x.rmse))} color={i ? "var(--contorno)" : undefined} turno={i} />
                  <span className="cmp-val">{fmtNum(f.rmse, 2)}</span>
                </div>
              ))}
            </div>
            <p className="panel-foot">
              {balance(todas)} {aCuantos === 1 && sobreRepetidas(metricas)} <Link href="/metodologia#precision">Ver la comparación completa</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/* ── El Niño / La Niña ───────────────────────────────────────────────── */
/* Dónde cae el índice en una escala de −3 a +3; ±0,5 separa las fases. */
function EscalaOni({ oni }) {
  const izquierda = ((Math.max(-3, Math.min(3, oni)) + 3) / 6) * 100;
  return (
    <div className="oni" aria-hidden="true">
      <div className="oni-barra"><motion.i initial={{ left: "50%" }} whileInView={{ left: `${izquierda}%` }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 60, damping: 14, delay: 0.2 }} /></div>
      <div className="oni-zonas"><span>La&nbsp;Niña</span><span>Neutral</span><span>El&nbsp;Niño</span></div>
    </div>
  );
}

function Enso({ enso }) {
  const e = lecturaEnso(enso);
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>El&nbsp;Niño / La&nbsp;Niña</h2><p className="panel-sub">Índice oceánico <Termino id="oni" /> de la NOAA</p></div>
      </div>
      <div className="card-body">
        {!e && <p className="panel-empty">No hay un dato del índice ONI cargado, así que no sabemos en qué fase está.</p>}
        {e && (
          <>
            <div className={`enso-phase ${e.clase}`}>
              {e.clase === "nina" ? <Icon.cloudRain size={22} /> : <Icon.sun size={22} />}
              <div><strong>{e.nombre}</strong><span>ONI {fmtNum(e.oni, 2)}&nbsp;· {e.periodo}</span></div>
            </div>
            <p className="body-text">{e.texto}</p>
            <EscalaOni oni={e.oni} />
            {e.antiguo && <p className="panel-foot">Es el último dato cargado y ya tiene varios meses: la fase actual puede ser otra.</p>}
            <p className="panel-foot">Se considera El&nbsp;Niño desde +0,5 y La&nbsp;Niña desde −0,5.</p>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Explorar un cultivo ─────────────────────────────────────────────── */
const A_LA_VISTA = 12;

function ExplorarCultivo({ anio, nota }) {
  const lista = useConsulta("/api/cultivo");
  const [elegido, setElegido] = useState(null);
  const [busqueda, setBusqueda] = useState("");
  const cultivos = lista.datos ?? [];
  const cultivo = cultivos.find((c) => c.id === elegido) ?? cultivos[0];
  const encontrados = buscarEn(cultivos, busqueda, (c) => c.nombre);
  const visibles = encontrados.slice(0, A_LA_VISTA);
  if (cultivo && !busqueda && !visibles.includes(cultivo)) visibles.push(cultivo);
  const detalle = useConsulta(cultivo && `/api/cultivo?id=${cultivo.id}&anio=${anio}`);
  const nombre = cultivo?.nombre;
  const { serie, top, cambios } = detalle.datos ?? {};

  return (
    <div className="card">
      <div className="card-head column">
        <div>
          <h2>Explora un cultivo</h2>
          <p className="panel-sub">Rendimiento típico en Colombia (mediana de los municipios), qué habría predicho el modelo y su pronóstico.</p>
        </div>
        {cultivo && (
          <>
            <div className="field buscar-cultivo">
              <label htmlFor="d-cultivo">Buscar entre {plural(cultivos.length, "cultivo", "cultivos")}</label>
              <input id="d-cultivo" type="search" autoComplete="off" placeholder="Ej.: lulo" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            </div>
            <div className="chip-row" role="group" aria-label="Cultivo">
              {visibles.map((c) => (
                <button key={c.id} type="button" aria-pressed={c === cultivo} className={`chip ${c === cultivo ? "active" : ""}`} onClick={() => setElegido(c.id)}>
                  {cultivoVisual(c.nombre).mini && <img src={cultivoVisual(c.nombre).mini} alt="" width="32" height="32" loading="lazy" />}
                  {c.nombre}
                </button>
              ))}
            </div>
            <p className="panel-sub" role="status">
              {busqueda && (encontrados.length
                ? `${plural(encontrados.length, "cultivo coincide", "cultivos coinciden")}${encontrados.length > A_LA_VISTA ? `; se muestran ${A_LA_VISTA}` : ""}. Elige uno para ver sus datos.`
                : "Ningún cultivo con pronóstico coincide.")}
            </p>
          </>
        )}
      </div>
      <div className="card-body">
        {!lista.datos && <Estado consulta={lista} cargando="Cargando cultivos…" fallo="No pudimos cargar los cultivos." />}
        {lista.datos && !cultivo && <p className="panel-empty">Todavía no hay cultivos con pronóstico.</p>}
        {cultivo && !detalle.datos && <Estado consulta={detalle} cargando={`Cargando ${nombre.toLowerCase()}…`} fallo="No pudimos cargar este cultivo." />}
        {serie && (
          <div className="explore-grid fade-in">
            <div>
              <h3 className="mini-title">{nombre}: rendimiento típico por año (t/ha)</h3>
              <SerieChart titulo={`${nombre}, mediana de los municipios`} rows={serie} height={360} />
            </div>
            <div>
              <h3 className="mini-title">¿Qué se espera en {anio}?</h3>
              {cambios.total > 0 ? (
                <>
                  <BarraPartes partes={[["sube", cambios.sube, "var(--hoja)"], ["estable", cambios.estable, "var(--estable)"], ["baja", cambios.baja, "var(--atencion-viva)"]]} />
                  <div className="stack-legend">
                    <span><i className="sube" /> Sube <strong>{fmtNum(cambios.sube, 0)}</strong></span>
                    <span><i className="estable" /> Estable <strong>{fmtNum(cambios.estable, 0)}</strong></span>
                    <span><i className="baja" /> Baja <strong>{fmtNum(cambios.baja, 0)}</strong></span>
                  </div>
                  <p className="panel-foot">Municipios según el cambio esperado frente al último rendimiento que aceptó el modelo. Estable: hasta ±{CAMBIO_ESTABLE_PCT} %. {nota}</p>
                </>
              ) : <p className="panel-foot">Ningún municipio tiene a la vez pronóstico y una cifra de referencia para compararlo.</p>}
              <h3 className="mini-title spaced">Mayor rendimiento esperado en {anio} (t/ha)</h3>
              {top.length > 0 ? (
                <>
                  <HBars items={top.map((t) => ({ l: t.municipio, v: t.rendimiento }))} />
                  <p className="panel-foot">Municipios con al menos 3&nbsp;años de datos. Se excluyen cifras muy por encima de lo registrado para el cultivo, que suelen ser errores de reporte.</p>
                </>
              ) : <p className="panel-foot">Ningún municipio tiene al menos 3&nbsp;años de datos de este cultivo.</p>}
            </div>
          </div>
        )}
        <Source>Evaluaciones Agropecuarias Municipales <span className="junto">(<Termino id="eva">EVA</Termino>),</span> UPRA&nbsp;· pronósticos de Alpa</Source>
      </div>
    </div>
  );
}

function Resumen() {
  const modelo = useConsulta("/api/modelo");
  if (!modelo.datos) return <Estado consulta={modelo} cargando="Cargando el resumen…" fallo="El resumen no está disponible." />;
  const { sin_modelo, anio_proximo: anio, enso } = modelo.datos;
  if (sin_modelo) return <p className="panel-empty">Todavía no hay un modelo entrenado en la base de datos, así que no hay pronósticos que mostrar.</p>;
  return (
    <div className="fade-in">
      <div className="panel-grid-2">
        <CalidadModelo modelo={modelo.datos} />
        <Enso enso={enso} />
      </div>
      {anio && <ExplorarCultivo anio={anio} nota={porQueAnio(modelo.datos)} />}
    </div>
  );
}

/* La pestaña vive en la dirección, para poder enlazarla. */
export default function PageDatos() {
  const pedida = useSearchParams().get("vista");
  const existe = TABS.some((t) => t.id === pedida), activa = existe ? pedida : TABS[0].id;
  return (
    <section className="section page-top agua">
      <div className="container">
        <Cabeza foto="maizal" title="El agro colombiano en datos">
          Empieza por el resumen: qué tan confiable es el modelo y qué se espera para cada cultivo. Luego revisa los precios de
          cada mes y de los insumos, y de cuándo es cada dato.
        </Cabeza>
        <Pestanas activa={activa} onCambio={(id) => ponerDireccion({ vista: id === TABS[0].id ? "" : id })}>
          <Tabs etiqueta="Vistas de datos" opciones={TABS} />
          {pedida && !existe && <AvisoEnlace>El enlace pide una vista que no existe. Este es el resumen.</AvisoEnlace>}
          {TABS.map(({ id, Vista }) => <Panel key={id} id={id}><Vista /></Panel>)}
        </Pestanas>
      </div>
    </section>
  );
}
