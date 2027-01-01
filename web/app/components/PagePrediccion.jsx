"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import ConfidenceBar from "./charts/ConfidenceBar";
import ForecastReview from "./ForecastReview";
import SerieChart from "./charts/SerieChart";
import TourOverlay from "./TourOverlay";
import { enlaceSinPronostico, leerDireccion, ponerDireccion } from "./direccion";
import { Icon } from "./icons";
import { cifraDescartada, entrenadoHasta, noUsada, numero, plural, porQueAnio, sinPronostico, supuestosEscenarios, ultimaCosecha } from "./lecturas";
import { Panel, Tabs } from "./Tabs";
import Termino from "./Termino";
import { AvisoEnlace, Estado, Fallo, SectionHead, RiskBadge } from "./ui";
import useConsulta from "./useConsulta";
import { fmtNum, signed, tHa } from "@/lib/format";
import { labelFeature } from "@/lib/labels";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";

/* Caso piloto con el que abre la página si está en los datos: maíz en El Espinal, Tolima. */
const PILOTO = { municipio: "73268", cultivo: /^ma[ií]z\b/i };

const TOUR_STEPS = [
  { refKey: "muni",      placement: "right", title: "Elige el municipio",
    desc: "Primero el departamento y luego el municipio. Verás también el clima de hoy en ese lugar." },
  { refKey: "cultivo",   placement: "right", title: "Elige el cultivo",
    desc: "Consulta los cultivos disponibles para el municipio seleccionado." },
  { refKey: "anio",      placement: "right", title: "Elige el año",
    desc: "Son los años que todavía no tienen cifras oficiales. El pronóstico es del rendimiento de todo ese año." },
  { refKey: "submit",    placement: "top",   title: "Consultar", desc: "El resultado aparece en segundos." },
  { refKey: "result",    placement: "left",  title: "Tu resultado",
    desc: "Rendimiento esperado, rango estimado, cómo ha variado en el pasado y qué tan preciso ha sido el modelo con este cultivo." },
];

const VARIAB = {
  BAJO:  { label: "Variabilidad baja",  texto: "El rendimiento ha sido estable" },
  MEDIO: { label: "Variabilidad media", texto: "El rendimiento cambia de un año a otro" },
  ALTO:  { label: "Variabilidad alta",  texto: "El rendimiento ha sido muy irregular" },
};
const VARIAB_RIESGO = { BAJO: "bajo", MEDIO: "medio", ALTO: "alto" };

/* ── Resultado ───────────────────────────────────────────────────────── */
function ResultPanel({ r, modelo }) {
  const v = r.variabilidad ? VARIAB[r.variabilidad.nivel] : null;
  const cultivo = r.cultivo.nombre.toLowerCase();
  const { referencia_t_ha: referencia, referencia_anio: anioReferencia } = r.prioridad_revision ?? {};
  const cambio = referencia > 0 ? (r.yhat / referencia - 1) * 100 : null;
  /* El error de cada cultivo se midió a un año. Un pronóstico que va a dos lo dice. */
  const { metricas } = modelo ?? {}, aDos = r.anio - entrenadoHasta(modelo) > 1 && metricas?.a_dos_anios?.modelo?.mae > metricas?.modelo?.mae;
  const descartada = cifraDescartada(r.ultimo_real, anioReferencia, ultimaCosecha(modelo));
  const serie = [
    ...r.historia.map(({ anio, real, backtest }) =>
      (descartada && anio > anioReferencia ? { anio, descartado: real, backtest } : { anio, real, backtest })),
    { anio: r.anio, pronostico: r.yhat, low: r.low, high: r.high },
  ];

  return (
    <div className="result-filled fade-in">
      <div className="result-head">
        <div>
          <h2>{r.cultivo.nombre}</h2>
          <div className="sub">{r.municipio.nombre}, {r.municipio.departamento} · cosecha {r.anio}</div>
        </div>
        {v && <RiskBadge nivel={VARIAB_RIESGO[r.variabilidad.nivel]} label={v.label} />}
      </div>

      <div className="result-main">
        <div>
          <div className="result-num">{tHa(r.yhat)}<small><Termino id="t_ha">t/ha</Termino></small></div>
          <div className="result-lbl">Rendimiento esperado en {r.anio}, sin El Niño ni La Niña</div>
        </div>
        <div className="ci-block">
          <div className="ci-title"><Termino id="rango" /></div>
          <ConfidenceBar low={r.low} mid={r.yhat} high={r.high} vmin={Math.max(0, r.low * 0.8)} vmax={r.high * 1.08} />
        </div>
      </div>

      <p className="result-summary">
        Para {r.anio} se esperan unas <strong>{tHa(r.yhat)} toneladas por hectárea</strong> cosechada.
        {cambio != null && (
          <> En {anioReferencia} se registraron {tHa(referencia)} t/ha
            {Math.abs(cambio) <= CAMBIO_ESTABLE_PCT ? ", así que se espera un rendimiento similar." :
              <>, así que se espera un cambio de <strong className={cambio >= 0 ? "pos" : "neg"}>{signed(cambio, 0)} %</strong>.</>}
          </>
        )}
        {" "}El rango estimado va de <strong>{tHa(r.low)}</strong> a <strong>{tHa(r.high)}</strong> t/ha.
        {descartada && ` ${descartada}`}
      </p>

      <ForecastReview evidence={r.evidencia} priority={r.prioridad_revision} />

      <div className="metrics-3">
        <div className={`metric-mini risk-${v ? VARIAB_RIESGO[r.variabilidad.nivel] : ""}`}>
          <div className="v">{r.variabilidad ? `±${r.variabilidad.cv} %` : "—"}</div>
          <div className="l">{v ? `${v.texto} (${plural(r.variabilidad.anios, "año", "años")} con datos)` : "Faltan años de datos para saber cuánto varía"}</div>
        </div>
        <div className="metric-mini">
          <div className="v">{r.precision_cultivo ? `${fmtNum(r.precision_cultivo.error_relativo)} %` : "—"}</div>
          <div className="l">
            {r.precision_cultivo
              ? `Error típico en ${cultivo} a un año, cuando la cifra cambió (${plural(r.precision_cultivo.n, "caso", "casos")} de prueba)${aDos ? `. El pronóstico de ${r.anio} va a dos años, y ahí el modelo falló más.` : ""}`
              : `Hay menos de 20 casos de prueba de ${cultivo} en que la cifra cambió: no alcanzan para medir el error`}
          </div>
        </div>
        <div className="metric-mini">
          <div className="v">{referencia != null ? tHa(referencia) : "—"}</div>
          <div className="l">{referencia != null ? `Última cifra que aceptó el modelo (${anioReferencia}), t/ha` : "No hay una cifra de referencia para comparar"}</div>
        </div>
      </div>

      <div className="result-chart">
        <h3 className="mini-title">Historia y pronóstico en {r.municipio.nombre}</h3>
        <SerieChart titulo={`${r.cultivo.nombre} en ${r.municipio.nombre}`} rows={serie} height={210} />
      </div>

      <Escenarios escenarios={r.escenarios} anio={r.anio} modelo={modelo} />
      <ShapPanel shap={r.shap} />
      <p className="panel-foot">Es el rendimiento de todo el año {r.anio}: no separa las cosechas de cada semestre.</p>
    </div>
  );
}

/* Los tres pronósticos que calculó el modelo para ese año: normal, con El Niño y con La Niña. Que se parezcan no prueba
   que El Niño no afecte el cultivo, y la nota lo dice. */
function Escenarios({ escenarios, anio, modelo }) {
  const lista = ["La Niña", "Neutral", "El Niño"].map((e) => escenarios.find((x) => x.escenario === e)).filter(Boolean);
  if (lista.length < 2) return null;
  const [desde, hasta] = modelo?.metricas?.anios_datos ?? [];
  const valores = lista.map((e) => e.yhat);
  const supuestos = supuestosEscenarios(modelo?.metricas, modelo?.enso);
  const parecidos = Math.max(...valores) - Math.min(...valores) < 0.03 * Math.max(...valores);
  return (
    <div className="scen-panel">
      <h3 className="mini-title">¿Y si hay El Niño o La Niña en {anio}?</h3>
      <ul className="scen-row">
        {lista.map((e) => (
          <li key={e.escenario} className={`scen ${e.escenario === "Neutral" ? "base" : ""}`}>
            <span>{e.escenario === "Neutral" ? "Año normal" : e.escenario}</span>
            <strong>{tHa(e.yhat)} <small>t/ha</small></strong>
            <span>entre {tHa(e.low)} y {tHa(e.high)}</span>
          </li>
        ))}
      </ul>
      <p className="scen-note">El pronóstico principal es el de un año normal. {supuestos && <>{supuestos} <Termino id="oni">¿Qué es el ONI?</Termino></>}</p>
      <p className="scen-note">
        {parecidos
          ? `Los escenarios casi no se diferencian. No significa que El Niño no afecte este cultivo: con ${desde ? `solo ${plural(hasta - desde + 1, "año", "años")} de cosechas` : "tan pocos años de cosechas"}, los datos no permiten medir un efecto mayor.`
          : "Son pronósticos del modelo para cada escenario, a partir de las cosechas registradas en años con El Niño y con La Niña."}
      </p>
    </div>
  );
}

function ShapPanel({ shap }) {
  if (!Array.isArray(shap) || shap.length === 0) return null;
  const maxAbs = Math.max(...shap.map((s) => Math.abs(s.shap || 0)), 0.001);
  return (
    <div className="shap-panel">
      <h3 className="shap-title">Por qué este resultado</h3>
      <p className="shap-sub">
        El modelo parte de lo que ya rindió el cultivo en el municipio y lo ajusta. Estos factores fueron los que más
        movieron el resultado:
      </p>
      {shap.map((s, i) => {
        const val = Number(s.shap || 0);
        const pct = (Math.abs(val) / maxAbs) * 100;
        const up = val >= 0;
        return (
          <div key={i} className="shap-row">
            <div className="shap-meta">
              <span>{labelFeature(s.feature)}</span>
              {Math.abs(val) < 0.005
                ? <span>Casi no lo cambia</span>
                : <span className={up ? "pos" : "neg"}>{up ? "Sube" : "Baja"} {fmtNum(Math.abs(val), 2)} t/ha</span>}
            </div>
            <div className="diverge-track">
              <span className={up ? "pos" : "neg"} style={up ? { left: "50%", width: `${pct / 2}%` } : { left: `${50 - pct / 2}%`, width: `${pct / 2}%` }} />
              <i />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Qué hacer ───────────────────────────────────────────────────────── */
const REC_ICON = { suelo: Icon.layers, clima: Icon.cloudRain };

function Recomendacion({ muni, cultivo }) {
  const consulta = useConsulta("/api/recomendacion", { id_municipio: muni, id_cultivo: cultivo });
  if (!consulta.datos) return <Estado consulta={consulta} cargando="Preparando recomendaciones…" fallo="No pudimos preparar las recomendaciones." />;
  return (
    <>
      <div className="rec-grid">
        {consulta.datos.recomendaciones.map((r) => {
          const I = r.alerta ? Icon.alert : REC_ICON[r.tipo] || Icon.checkCircle;
          return (
            <div key={r.tipo} className={`rec-card ${r.alerta ? "warn" : ""}`}>
              <span className="icon-chip"><I size={18} /></span>
              <h3>{r.titulo}</h3>
              <p>{r.detalle}</p>
              <p className="rec-src">{r.fuente}</p>
            </div>
          );
        })}
      </div>
      <p className="panel-foot">Orientación general basada en datos públicos. Consulta siempre con un asistente técnico local antes de sembrar.</p>
    </>
  );
}

/* ── Comparar con la región ──────────────────────────────────────────── */
function Comparativo({ r, hasta }) {
  const consulta = useConsulta(`/api/comparativo?muni=${r.municipio.id}&cultivo=${r.cultivo.id}&anio=${r.anio}`);
  const data = consulta.datos;
  const cultivo = r.cultivo.nombre.toLowerCase();
  /* Por qué el modelo no usó la última cifra de un municipio. Cada motivo lleva su marca: * y **. */
  const motivo = (f) => cifraDescartada(f.ultimo_real, f.referencia_anio) && noUsada(f.ultimo_real.anio, hasta);
  const motivos = [...new Set(data?.filas.map(motivo).filter(Boolean))], marca = (m) => "*".repeat(motivos.indexOf(m) + 1);
  if (!data) return <Estado consulta={consulta} cargando="Buscando municipios para comparar…" fallo="No pudimos hacer la comparación." />;
  if (data.filas.length < 2) {
    return <p className="panel-empty">No hay otros municipios de {data.departamento ?? "este departamento"} con pronóstico de {cultivo} para {r.anio}.</p>;
  }
  return (
    <>
      <p className="panel-lead">
        {data.posicion
          ? <>En {data.departamento}, <strong>{r.municipio.nombre}</strong> ocupa el puesto <strong>{data.posicion} de {data.total}</strong> municipios
            por rendimiento esperado de {cultivo} en {r.anio}.</>
          : <>Rendimiento esperado de {cultivo} en {r.anio} en municipios de {data.departamento}.</>}
      </p>
      <div className="table-scroll" tabIndex={0} role="group" aria-label="Tabla comparativa">
        <table role="table" className="data-table fichas">
          <thead role="rowgroup">
            <tr role="row">
              {["Municipio", `Rendimiento esperado ${r.anio}`, "Frente a su referencia"].map((c) => <th key={c} role="columnheader" scope="col">{c}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {data.filas.map((f) => (
              <tr key={f.id} role="row" className={f.actual ? "current" : ""}>
                <th role="rowheader" scope="row">{f.municipio}{f.actual && <span className="tag-current">Tu consulta</span>}</th>
                <td role="cell" className="num" data-th="Esperado">{tHa(f.rendimiento)} <span className="muted">t/ha</span></td>
                <td role="cell" className={`num doble ${f.cambio_pct == null ? "" : f.cambio_pct >= 0 ? "pos" : "neg"}`} data-th="Frente a su referencia">
                  {f.cambio_pct == null ? "—" : `${signed(f.cambio_pct)} %`}
                  {f.referencia_anio != null && <small>{tHa(f.referencia_t_ha)} t/ha en {f.referencia_anio}{marca(motivo(f))}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="panel-foot">
        La referencia es el último rendimiento que aceptó el modelo en cada municipio.
        {motivos.map((m) => ` ${marca(m)} La EVA trae una cifra más reciente ${m}.`)}
        {" "}Las diferencias reflejan lo que cada municipio ha reportado en las Evaluaciones Agropecuarias Municipales <span className="junto">(<Termino id="eva">EVA</Termino>).</span>
      </p>
    </>
  );
}

/* ── Clima en vivo (Open-Meteo) ──────────────────────────────────────── */
function ClimaActual({ id }) {
  const { datos, error } = useConsulta(id && `/api/clima/actual?id=${id}`);
  const a = datos?.actual;
  if (!a) return <p className="field-hint">{error || datos ? "El clima de hoy no está disponible en este momento." : "Consultando el clima de hoy…"}</p>;
  const Sky = a.es_de_dia ? Icon.sun : Icon.moon;
  return (
    <div className="weather-now">
      <Sky size={20} />
      <div className="weather-place">
        <strong>Clima ahora</strong>
        <span>Open-Meteo · en vivo</span>
      </div>
      <div className="weather-vals">
        <span><Icon.thermo size={13} /> <span className="solo-lector">Temperatura:</span> {numero(a.temperatura_c)} °C</span>
        <span><Icon.drop size={13} /> <span className="solo-lector">Humedad:</span> {numero(a.humedad_pct)} %</span>
        <span><Icon.cloudRain size={13} /> <span className="solo-lector">Lluvia:</span> {numero(a.precipitacion_mm)} mm</span>
        <span><Icon.wind size={13} /> <span className="solo-lector">Viento:</span> {numero(a.viento_kmh)} km/h</span>
      </div>
    </div>
  );
}

/* ── Siguientes pasos ────────────────────────────────────────────────── */
const FOLLOW_TABS = [
  { id: "hacer",    label: "Qué hacer",              icon: Icon.checkCircle },
  { id: "comparar", label: "Comparar con la región", icon: Icon.barChart },
];

function FollowUp({ r, hasta }) {
  const [tab, setTab] = useState("hacer");
  return (
    <div className="card followup fade-in">
      <div className="followup-head">
        <h2>Siguientes pasos</h2>
        <Tabs grupo="pasos" etiqueta="Siguientes pasos" opciones={FOLLOW_TABS} activa={tab} onCambio={setTab} />
      </div>
      <div className="card-body">
        <Panel grupo="pasos" id="hacer" activa={tab}>{tab === "hacer" && <Recomendacion muni={r.municipio.id} cultivo={r.cultivo.id} />}</Panel>
        <Panel grupo="pasos" id="comparar" activa={tab}>{tab === "comparar" && <Comparativo r={r} hasta={hasta} />}</Panel>
      </div>
    </div>
  );
}

/* ── Página ──────────────────────────────────────────────────────────── */
const CAMPOS = ["municipio", "cultivo", "anio"];
const RECORDAR = { recordar: true };

/* La consulta vive en la dirección (?municipio=&cultivo=&anio=): recargarla o compartirla muestra el mismo pronóstico, y
   «atrás» vuelve al anterior. Lo que se elige sin consultar todavía vive en `borrador`. */
export default function PagePrediccion() {
  const pedido = leerDireccion(useSearchParams(), CAMPOS);
  const [borrador, setBorrador] = useState({});
  const [aviso, setAviso] = useState("");
  const [tourActive, setTourActive] = useState(false);
  const eleccion = { ...borrador, ...pedido };
  const lista = useConsulta("/api/municipios", undefined, RECORDAR);
  const modelo = useConsulta("/api/modelo", undefined, RECORDAR);
  const cobertura = useConsulta("/api/resumen", undefined, RECORDAR);

  /* Lo elegido o, si no hay elección o no está disponible, el caso piloto y luego la primera opción. */
  const municipios = lista.datos ?? [];
  const muni = municipios.find((m) => m.id === eleccion.municipio) ?? municipios.find((m) => m.id === PILOTO.municipio) ?? municipios[0];
  const deptos = [...new Set(municipios.map((m) => m.departamento))].sort((a, b) => a.localeCompare(b, "es"));
  const catalogo = useConsulta(muni && `/api/cultivos?muni=${encodeURIComponent(muni.id)}`, undefined, RECORDAR);
  const cultivos = catalogo.datos ?? [];
  const cultivo = cultivos.find((c) => String(c.id) === eleccion.cultivo) ?? cultivos.find((c) => PILOTO.cultivo.test(c.nombre)) ?? cultivos[0];
  const anios = (modelo.datos?.anios ?? []).map((a) => a.anio);
  const anio = anios.find((a) => String(a) === eleccion.anio) ?? anios.find((a) => a === modelo.datos.anio_proximo) ?? anios[0];

  const sinPronosticos = lista.datos && modelo.datos && (!municipios.length || !anios.length);

  /* Lo que llega en la dirección se comprueba contra las listas, en orden, antes de consultar. */
  const completa = CAMPOS.every((k) => pedido[k]);
  const listo = lista.datos && catalogo.datos && modelo.datos && !sinPronosticos;
  const ajeno =
    pedido.municipio && muni && muni.id !== pedido.municipio ? "un municipio"
    : !listo ? null
    : pedido.cultivo && String(cultivo?.id) !== pedido.cultivo ? "un cultivo"
    : pedido.anio && String(anio) !== pedido.anio ? "un año"
    : null;
  const enviada = completa && listo && !ajeno ? { id_municipio: pedido.municipio, id_cultivo: pedido.cultivo, anio: pedido.anio } : null;
  const comprobando = completa && !listo && !sinPronosticos && ![lista, catalogo, modelo].some((c) => c.error);
  useEffect(() => {
    if (!ajeno) return;
    setBorrador(eleccion);     // lo que sí existe queda elegido en el formulario
    setAviso(`${enlaceSinPronostico([ajeno])} Elige la consulta en el formulario.`);
    ponerDireccion();
  }, [ajeno]);

  const pronostico = useConsulta(enviada && "/api/prediccion", enviada);
  const r = pronostico.datos?.sin_datos ? null : pronostico.datos;
  const caidas = [lista, modelo].filter((c) => c.error);

  const tourRefs = {
    muni: useRef(null), cultivo: useRef(null), anio: useRef(null),
    submit: useRef(null), result: useRef(null),
  };

  /* Cambiar el formulario deja atrás el pronóstico, que sigue en el historial, y cancela el que esté en camino. La consulta
     nueva ocupa la entrada del formulario sin consultar: «atrás» va de un pronóstico al anterior. */
  const elegir = (cambio) => {
    setAviso("");
    setBorrador({ ...eleccion, ...cambio });
    if (completa) ponerDireccion({}, "pushState");
    else ponerDireccion();
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (!cultivo || !anio) return;
    setAviso("");
    ponerDireccion({ municipio: muni.id, cultivo: cultivo.id, anio });
    pronostico.reintentar();     // aunque la consulta sea la misma, se pide de nuevo
  };

  /* En pantallas angostas el resultado queda debajo del formulario. */
  useEffect(() => {
    if ((pronostico.datos || pronostico.error) && window.innerWidth < 900) tourRefs.result.current.scrollIntoView();
  }, [pronostico.datos, pronostico.error]);

  return (
    <>
      {tourActive && <TourOverlay steps={TOUR_STEPS} refs={tourRefs} onClose={() => setTourActive(false)} />}
      <section className="section page-top">
        <div className="container">
          <SectionHead principal eyebrow="Predicción" title="¿Cuánto rendirá tu cultivo?">
            Elige el municipio, el cultivo y el año. Consulta el rendimiento estimado, su rango y la evidencia disponible
            en la ficha de revisión.
          </SectionHead>

          {caidas.length > 0 && (
            <Fallo reintentar={() => caidas.forEach((c) => c.reintentar())}>El servicio de predicción no está disponible. {caidas[0].error}</Fallo>
          )}
          {sinPronosticos && (
            <p className="notice-bar info"><Icon.info size={16} /> Todavía no hay pronósticos cargados, así que no se puede hacer una consulta.</p>
          )}

          {aviso && !completa && <AvisoEnlace>{aviso}</AvisoEnlace>}

          <div className="predict-grid">
            <form className="form-card" onSubmit={onSubmit}>
              <h2><span className="icon-chip sm"><Icon.filter size={15} /></span> Tu consulta</h2>

              <div className="form-row" ref={tourRefs.muni}>
                <div className="form-row cols2" style={{ marginBottom: 0 }}>
                  <div className="field">
                    <label htmlFor="f-depto">Departamento</label>
                    <select id="f-depto" value={muni?.departamento ?? ""} disabled={!muni}
                      onChange={(e) => elegir({ municipio: municipios.find((m) => m.departamento === e.target.value).id })}>
                      {!muni && <option value="">{lista.error ? "No disponible" : lista.datos ? "Sin municipios" : "Cargando…"}</option>}
                      {deptos.map((d) => <option key={d}>{d}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="f-muni">Municipio</label>
                    <select id="f-muni" value={muni?.id ?? ""} disabled={!muni} onChange={(e) => elegir({ municipio: e.target.value })}>
                      {!muni && <option value="">—</option>}
                      {municipios.filter((m) => m.departamento === muni.departamento).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                    </select>
                  </div>
                </div>
                {sinPronostico(cobertura.datos) && <p className="field-hint">{sinPronostico(cobertura.datos)}</p>}
                {muni && <ClimaActual id={muni.id} />}
              </div>

              <div className="form-row" ref={tourRefs.cultivo}>
                <div className="field">
                  <label htmlFor="f-cultivo">Cultivo</label>
                  <select id="f-cultivo" value={cultivo ? String(cultivo.id) : ""} disabled={!cultivo} onChange={(e) => elegir({ cultivo: e.target.value })}>
                    {!cultivo && <option value="">{!muni || catalogo.error ? "—" : catalogo.datos ? "Sin cultivos con datos" : "Cargando cultivos…"}</option>}
                    {cultivos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                  {cultivo && <p className="field-hint">{plural(cultivos.length, "cultivo", "cultivos")} con pronóstico en {muni.nombre}.</p>}
                  {catalogo.error && <Fallo reintentar={catalogo.reintentar}>No pudimos cargar los cultivos. {catalogo.error}</Fallo>}
                </div>
              </div>

              <div className="form-row" ref={tourRefs.anio}>
                <div className="field">
                  <label htmlFor="f-anio">¿Qué año quieres consultar?</label>
                  <select id="f-anio" value={anio ?? ""} disabled={!anio} onChange={(e) => elegir({ anio: e.target.value })}>
                    {!anio && <option value="">—</option>}
                    {anios.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                  {porQueAnio(modelo.datos) && <p className="field-hint">{porQueAnio(modelo.datos)}</p>}
                </div>
              </div>

              <button ref={tourRefs.submit} type="submit" className="btn-block" disabled={!cultivo || !anio}>
                Ver pronóstico <Icon.arrow className="arrow" />
              </button>
              <button type="button" className="btn-tour-start" onClick={() => setTourActive(true)}>
                <Icon.play /> Ver guía paso a paso
              </button>
            </form>

            <div className="result-card" ref={tourRefs.result}>
              <p className="solo-lector" role="status">
                {r && `Pronóstico listo: ${r.cultivo.nombre} en ${r.municipio.nombre}, ${tHa(r.yhat)} toneladas por hectárea en ${r.anio}.`}
              </p>
              {!enviada && !comprobando && (
                <div className="result-empty">
                  <div className="lupa"><Icon.search size={30} strokeWidth={1.6} /></div>
                  <h2 className="head">Tu resultado aparecerá aquí</h2>
                  <ul className="empty-list">
                    <li><Icon.check size={14} /> Toneladas por hectárea que se esperan cosechar</li>
                    <li><Icon.check size={14} /> Rango estimado y qué tan estable ha sido el cultivo</li>
                    <li><Icon.check size={14} /> Los factores que más influyen y qué hacer</li>
                  </ul>
                </div>
              )}
              {(enviada || comprobando) && !pronostico.datos && (
                <Estado consulta={pronostico} cargando="Consultando el pronóstico…" fallo="No pudimos obtener el pronóstico." />
              )}
              {pronostico.datos?.sin_datos && (
                <div className="result-empty" role="status">
                  <div className="lupa"><Icon.info size={28} /></div>
                  <h2 className="head">Sin pronóstico para esta combinación</h2>
                  <p className="sub">{pronostico.datos.motivo} Prueba con otro cultivo o año.</p>
                </div>
              )}
              {r && <ResultPanel r={r} modelo={modelo.datos} />}
            </div>
          </div>

          {r && <FollowUp r={r} hasta={ultimaCosecha(modelo.datos)} />}
        </div>
      </section>
    </>
  );
}
