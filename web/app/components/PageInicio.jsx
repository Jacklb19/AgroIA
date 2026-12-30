"use client";
import { useState } from "react";
import Link from "next/link";
import ColombiaMap from "./charts/ColombiaMap";
import LluviaEnso from "./charts/LluviaEnso";
import { ENTIDADES, PARA_QUIEN, PROBLEMA } from "./contenido";
import { Icon } from "./icons";
import PreciosSemana from "./PreciosSemana";
import { confianza, lecturaLluvia, porQueAnio } from "./lecturas";
import { Estado, SectionHead } from "./ui";
import useConsulta from "./useConsulta";
import { fmtCompact } from "@/lib/format";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";
import lluvia from "@/public/lluvia_enso.json";

const USOS = [
  {
    href: "/prioridades", icon: "compass", tono: "blue",
    titulo: "Decide qué revisar primero",
    texto: "Los pronósticos de tu departamento o cultivo, ordenados: primero los que caerían claramente frente a lo último observado.",
    cta: "Ver prioridades",
  },
  {
    href: "/prediccion", icon: "target", tono: "green",
    titulo: "Pronostica un cultivo",
    texto: "Elige municipio, cultivo y año. Obtén el rendimiento esperado, su rango, qué tan estable ha sido y cómo queda frente a su departamento.",
    cta: "Consultar un pronóstico",
  },
  {
    href: "/asistente", icon: "message", tono: "amber",
    titulo: "Pregunta en lenguaje natural",
    texto: "“¿Qué sembrar en Manizales?” o “compara Espinal y Saldaña”. El asistente responde con los datos.",
    cta: "Hablar con el asistente",
  },
  {
    href: "/datos", icon: "barChart", tono: "violet",
    titulo: "Explora los datos",
    texto: "Qué tan bien predice el modelo, qué se espera por cultivo, precios de los insumos y de cuándo es cada dato.",
    cta: "Explorar datos",
  },
];

const TENDENCIAS = [["sube", "Sube"], ["estable", "Estable"], ["baja", "Baja"]];

function PronosticoMapa({ consulta, anio, nota }) {
  const { puntos, resumen } = consulta.datos ?? {};
  const pct = (k) => Math.round((resumen[k] / resumen.total) * 100);
  return (
    <div className="hero-panel">
      <h2 className="hero-panel-title">Pronóstico de cosecha {anio}</h2>
      <p className="hero-panel-sub">Cambio mediano de los cultivos de cada municipio frente al último rendimiento que aceptó el modelo. {nota}</p>
      <div className="map-frame">
        {resumen?.total > 0
          ? <ColombiaMap puntos={puntos} resumen={resumen} height={260} />
          : <div className="map-loading">
              {consulta.datos
                ? <p>Todavía no hay pronósticos cargados para dibujar el mapa.</p>
                : <Estado consulta={consulta} cargando="Cargando mapa…" fallo="El mapa no está disponible." />}
            </div>}
      </div>
      {resumen?.total > 0 && (
        <>
          <div className="stack-legend">
            {TENDENCIAS.map(([k, nombre]) => (
              <span key={k}><i className={k} /> {nombre} <strong>{resumen[k].toLocaleString("es-CO")}</strong></span>
            ))}
          </div>
          <p className="hero-panel-note">
            {pct("estable") >= 60
              ? `${resumen.estable === resumen.total ? "En todos los municipios" : `En el ${pct("estable")} % de los municipios`} el cambio mediano es pequeño (hasta ±${CAMBIO_ESTABLE_PCT} %).`
              : `El cambio mediano es al alza en el ${pct("sube")} % de los municipios y a la baja en el ${pct("baja")} %.`}
            {" "}Los cultivos con mayor caída esperada están en <Link href="/prioridades">Qué revisar primero</Link>.
          </p>
        </>
      )}
    </div>
  );
}

/* Cobertura de la base. Si no se puede consultar no se inventa ni se deja en blanco. */
function Cobertura({ consulta: { datos, error } }) {
  if (error || datos?.combinaciones === 0) {
    return <p className="hero-stats-aviso">{error ? "Las cifras de cobertura no están disponibles en este momento." : "Todavía no hay pronósticos cargados."}</p>;
  }
  const cifras = [
    ["Municipios con pronóstico", datos && fmtCompact(datos.municipios)],
    ["Cultivos", datos && fmtCompact(datos.cultivos)],
    ["Pronósticos municipio × cultivo", datos && fmtCompact(datos.combinaciones)],
    ["Cosechas registradas", datos?.anio_desde && `${datos.anio_desde}–${String(datos.anio_hasta).slice(2)}`],
  ];
  return (
    <dl className="hero-stats">
      {cifras.map(([nombre, valor]) => (
        <div key={nombre} className="hero-stat"><dt className="lbl">{nombre}</dt><dd className="num">{valor || "—"}</dd></div>
      ))}
    </dl>
  );
}

/* Cuánto confiar, con lo que midió la versión activa del modelo. */
function Confianza({ metricas }) {
  const frases = confianza(metricas);
  if (!frases.length) return null;
  return (
    <p className="hero-confianza">
      <strong>¿Qué tanto confiar?</strong> {frases.join(" ")} <Link href="/metodologia#precision">Ver cómo se midió</Link>
    </p>
  );
}

/* Sin portada se carga el principio del video, para no mostrar un recuadro negro. */
function Video({ src, portada, subtitulos }) {
  const [fallo, setFallo] = useState(false);
  return (
    <section className="section-tight" aria-labelledby="video-titulo">
      <div className="container">
        <h2 id="video-titulo" className="video-titulo">Alpa explicada en un video</h2>
        {fallo ? (
          <p className="notice-bar info" role="alert"><Icon.info size={16} /> <span>No pudimos reproducir el video aquí. <a href={src} className="enlace-serie">Ábrelo aparte</a> o recarga la página.</span></p>
        ) : (
          <video className="video" controls playsInline src={src} poster={portada} preload={portada ? "none" : "metadata"} aria-labelledby="video-titulo"
            onError={() => setFallo(true)}>
            {subtitulos && <track kind="captions" src={subtitulos} srcLang="es" label="Español" default />}
          </video>
        )}
      </div>
    </section>
  );
}

/* `video` trae las direcciones de los archivos publicados; sin video, la sección no aparece (app/page.js). */
export default function PageInicio({ video }) {
  const cobertura = useConsulta("/api/resumen");
  const modelo = useConsulta("/api/modelo");
  const anio = modelo.datos?.anio_proximo;
  const mapa = useConsulta(anio && `/api/mapa?anio=${anio}`);
  const [desde, hasta] = modelo.datos?.metricas?.anios_datos ?? [];
  const { mayor, dudosas } = lecturaLluvia(lluvia);

  return (
    <>
      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <div className="badge-glass"><span className="dot" /> Datos abiertos de Colombia</div>
            <h1>
              Sabe qué esperar de tu cosecha <em>antes de sembrar</em>
            </h1>
            <p className="lede">
              Alpa usa la historia de producción oficial, el suelo y el clima habitual para pronosticar el rendimiento de los
              cultivos en los municipios de Colombia, y ordena qué pronósticos conviene revisar primero. El Niño y La Niña se
              muestran como escenarios, y los precios se consultan aparte.
            </p>
            <div className="hero-actions">
              <Link href="/prioridades" className="btn-primary">
                Qué revisar primero <Icon.arrow className="arrow" />
              </Link>
              <Link href="/prediccion" className="btn-outline-white">Consultar un pronóstico</Link>
            </div>
            <Confianza metricas={modelo.datos?.metricas} />
            <Cobertura consulta={cobertura} />
          </div>
          <PronosticoMapa consulta={anio ? mapa : modelo} anio={anio} nota={porQueAnio(modelo.datos)} />
        </div>
      </section>

      {video && <Video {...video} />}

      <PreciosSemana />

      {/* ── El problema ──────────────────────────────────────── */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow="El problema" tone="amber" title="El agro colombiano enfrenta el clima con poca información">
            En Colombia se siembra en regiones con climas muy distintos, y tres brechas impiden anticiparse a una mala
            temporada.
          </SectionHead>
          <div className="grid-3">
            {PROBLEMA.map((p) => {
              const I = Icon[p.icon];
              return (
                <article key={p.titulo} className={`problem-card ${p.tono}`}>
                  <div className="problem-top">
                    <span className="icon-chip"><I size={18} /></span>
                    <span className="problem-figure">{p.cifra}</span>
                  </div>
                  <h3>{p.titulo}</h3>
                  <p>{p.texto}</p>
                </article>
              );
            })}
          </div>
          <p className="solution-line">
            <Icon.checkCircle size={18} />
            <span><strong>Alpa reúne esas fuentes en un solo lugar</strong> y las convierte en un pronóstico por municipio y cultivo, explicado en lenguaje simple.</span>
          </p>
        </div>
      </section>

      {/* ── Qué puedes hacer ─────────────────────────────────── */}
      <section className="section section-gray">
        <div className="container">
          <SectionHead eyebrow="Qué puedes hacer" title="Cuatro formas de usar Alpa" />
          <div className="grid-4">
            {USOS.map((u) => {
              const I = Icon[u.icon];
              return (
                <Link key={u.titulo} href={u.href} className={`use-card ${u.tono}`}>
                  <span className="icon-chip"><I size={20} /></span>
                  <h3>{u.titulo}</h3>
                  <p>{u.texto}</p>
                  <span className="use-cta">{u.cta} <Icon.arrow className="arrow" /></span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Lluvia y El Niño ─────────────────────────────────── */}
      <section className="section">
        <div className="container lluvia-grid">
          <div>
            <SectionHead eyebrow="Lo que dicen los datos" tone="blue" title="Con El Niño llueve menos; con La Niña, más">
              {mayor} {dudosas}
            </SectionHead>
            <p className="body-text">
              En los rendimientos que reportan los municipios ese efecto casi no se ve, y todavía hay pocos años para medirlo.
              Por eso El Niño aparece como un escenario aparte y no dentro del pronóstico.
            </p>
            <Link href="/metodologia#evidencia" className="link-arrow">Ver cómo lo medimos <Icon.arrow className="arrow" /></Link>
          </div>
          <LluviaEnso />
        </div>
      </section>

      {/* ── Cómo funciona ────────────────────────────────────── */}
      <section className="section section-gray">
        <div className="container">
          <SectionHead eyebrow="Cómo funciona" title="De datos públicos a una decisión en tres pasos" />
          <div className="steps">
            <div className="step">
              <div className="step-head"><div className="step-num">1</div><span className="step-pill">Datos</span></div>
              <h3>Reunimos datos abiertos</h3>
              <p>Producción agrícola oficial, clima y aptitud del suelo, unificados por municipio. También el índice de El Niño / La Niña y los precios, que se consultan aparte.</p>
            </div>
            <div className="step">
              <div className="step-head"><div className="step-num">2</div><span className="step-pill">Modelo</span></div>
              <h3>Un modelo aprende del pasado</h3>
              <p>Un modelo de aprendizaje automático (XGBoost) aprende de las cosechas registradas{desde && ` de ${desde} a ${hasta}`}. Para medirlo, se entrena solo con los años anteriores al que pronostica.</p>
            </div>
            <div className="step">
              <div className="step-head"><div className="step-num">3</div><span className="step-pill">Decisión</span></div>
              <h3>Tú decides con más información</h3>
              <p>Recibes el rendimiento esperado, su rango estimado, qué tan estable ha sido el cultivo y qué tener en cuenta sobre el suelo y la lluvia.</p>
            </div>
          </div>
          <div className="sources-strip">
            <span className="sources-label">Fuentes</span>
            {ENTIDADES.map((f) => <span key={f} className="source-chip">{f}</span>)}
            <Link href="/metodologia#fuentes" className="link-arrow small">Ver todas las fuentes <Icon.arrow className="arrow" /></Link>
          </div>
        </div>
      </section>

      {/* ── Para quién ───────────────────────────────────────── */}
      <section className="section">
        <div className="container">
          <SectionHead eyebrow="Para quién" title="Pensado para quienes deciden sobre el campo">
            Una misma fuente de información para quien siembra, quien financia y quien planifica.
          </SectionHead>
          <div className="grid-4">
            {PARA_QUIEN.map((p) => {
              const I = Icon[p.icon];
              return (
                <article key={p.titulo} className="audience-card">
                  <span className="icon-chip"><I size={20} /></span>
                  <h3>{p.titulo}</h3>
                  <p>{p.texto}</p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── CTA final ────────────────────────────────────────── */}
      <section className="section-tight">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>Prueba un pronóstico en menos de un minuto</h2>
              <p>Elige un municipio y un cultivo. Sin registro.</p>
            </div>
            <Link href="/prediccion" className="btn-primary">
              Probar predicción <Icon.arrow className="arrow" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
