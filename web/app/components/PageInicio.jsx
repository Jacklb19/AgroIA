"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import LluviaEnso from "./charts/LluviaEnso";
import { ENTIDADES } from "./contenido";
import { Confianza, ParaQuien, Problema, Usos } from "./FichasInicio";
import { Icon } from "./icons";
import MapaInicio from "./MapaInicio";
import PreciosSemana from "./PreciosSemana";
import Vuelo from "./Vuelo";
import { diaCorto, lecturaLluvia, mesDe, porQueAnio } from "./lecturas";
import { useAvance, useQuieto } from "./secuencia";
import { Foto } from "./ui";
import useAparecer from "./useAparecer";
import useConsulta from "./useConsulta";
import usePiloto from "./usePiloto";
import { POR_NOMBRE } from "@/lib/departamentos";
import lluvia from "@/public/lluvia_enso.json";

/* Sobre la portada hay un botón propio; los controles del navegador salen cuando el video empieza. Sin portada se carga el principio del
   video, para no mostrar un recuadro negro, con los controles desde el comienzo. */
function Video({ src, portada, subtitulos, dura }) {
  const video = useRef(null);
  const [fallo, setFallo] = useState(false), [visto, setVisto] = useState(!portada);
  const ver = () => { setVisto(true); video.current.focus({ preventScroll: true }); video.current.play().catch(() => {}); };      // si no carga, avisa onError
  return (
    <section className="marco bloque-video" aria-labelledby="video-titulo">
      <h2 id="video-titulo" data-aparece>Alpa en un video</h2>
      {fallo ? (
        <p className="notice-bar info" role="alert"><Icon.info size={16} /> <span>No pudimos reproducir el video aquí. <a href={src} className="enlace-serie">Ábrelo aparte</a> o recarga la página.</span></p>
      ) : (
        <div className="video-marco">
          <video ref={video} className="video" controls={visto} tabIndex={visto ? 0 : -1} playsInline src={src} poster={portada} preload={portada ? "none" : "metadata"} aria-labelledby="video-titulo" onPlay={() => setVisto(true)} onError={() => setFallo(true)}>
            {subtitulos && <track kind="captions" src={subtitulos} srcLang="es" label="Español" />}
          </video>
          {!visto && <button type="button" className="boton" onClick={ver}><Icon.play size={18} /> Ver el video <small>{dura}</small></button>}
        </div>
      )}
    </section>
  );
}

const PASOS = [["Reunir", "apuntes"], ["Aprender", "espigas"], ["Decidir", "caminante"]];

/* Los tres pasos en una sola pantalla: al bajar se enciende cada verbo, con su explicación y su foto. */
function Pasos({ textos }) {
  const bloque = useRef(null), quieto = useQuieto();
  const [paso, setPaso] = useState(0);
  useAvance(bloque, (avance) => setPaso(Math.min(PASOS.length - 1, Math.floor(avance * PASOS.length))), quieto);
  return (
    <section ref={bloque} className="pasos" aria-labelledby="pasos-titulo">
      <div className="pasos-escena">
        {PASOS.map(([verbo, foto], i) => <Foto key={verbo} foto={foto} ancho="100vw" loading="lazy" data-activo={i === paso} />)}
        <div className="marco">
          <h2 id="pasos-titulo" className="solo-lector">Cómo funciona Alpa</h2>
          <ol>{PASOS.map(([verbo], i) => <li key={verbo} data-activo={i === paso}><h3>{verbo}</h3><p>{textos[i]}</p></li>)}</ol>
        </div>
      </div>
    </section>
  );
}

/* El enlace a un departamento, en el cierre, sube hasta la portada: el foco pasa a su lista, para seguir desde ahí con el teclado. */
const alMapa = () => document.querySelector("#elegir-departamento").focus({ preventScroll: true });

/* `video` trae las direcciones de los archivos publicados; sin video, la sección no aparece (app/page.js). */
export default function PageInicio({ video }) {
  const mapa = useConsulta("/api/mapa");
  const cobertura = useConsulta("/api/resumen");
  const modelo = useConsulta("/api/modelo");
  const precios = useConsulta("/api/precios/informe");
  const piloto = usePiloto(mapa.datos?.anio);
  const { sequia } = mapa.datos ?? {}, { informe } = precios.datos ?? {};
  const fechas = [["Precios", informe && diaCorto(informe.fecha)], ["Lluvia", sequia && mesDe(sequia.anio, sequia.mes)], ["Cosechas", cobertura.datos?.anio_hasta]].filter(([, f]) => f);
  const [desde, hasta] = modelo.datos?.metricas?.anios_datos ?? [];
  const { mayor, dudosas } = lecturaLluvia(lluvia);
  const pagina = useAparecer();

  return (
    <div className="inicio" ref={pagina}>
      <MapaInicio consulta={mapa} nota={porQueAnio(modelo.datos)}>
        <h1><span>Qué esperar</span> <span>antes de sembrar</span></h1>
        <p>Alpa pronostica cuánto rendirá cada cultivo en los municipios de Colombia y te dice cuáles revisar primero. Solo usa datos abiertos.</p>
        <div className="acciones">
          <Link href="/prioridades" className="boton">Qué revisar primero</Link>
          <Link href="/prediccion" className="enlace">Consultar un pronóstico</Link>
        </div>
      </MapaInicio>

      <Problema />

      <Vuelo mapa={mapa} piloto={piloto} />

      <Pasos textos={[
        "Juntamos la producción oficial, el clima y la aptitud del suelo de cada municipio. El índice de El\u00a0Niño y los precios se consultan aparte.",
        `Un modelo de aprendizaje automático (XGBoost) aprende de las cosechas registradas${desde ? ` de ${desde} a ${hasta}` : ""}. Para medirlo, solo ve los años anteriores al que pronostica.`,
        "Recibes el rendimiento esperado, su rango y qué tan estable ha sido el cultivo. La decisión es tuya.",
      ]} />

      <section className="fuentes" aria-labelledby="fuentes-titulo">
        <div className="fuentes-cinta" aria-hidden="true"><div>{ENTIDADES.map((e) => <span key={e}>{e}</span>)}</div></div>
        <div className="marco">
          <h2 id="fuentes-titulo" className="solo-lector">De dónde salen los datos</h2>
          <p>Los datos abiertos de {ENTIDADES.slice(0, -1).join(", ")} y {ENTIDADES.at(-1)} son la base de Alpa. <Link href="/metodologia#fuentes" className="enlace">Ver todas las fuentes</Link></p>
        </div>
      </section>

      <Confianza modelo={modelo} cobertura={cobertura} />

      <PreciosSemana consulta={precios} />

      <Usos pronostico={piloto.pronostico} fechas={fechas} asistente={cobertura.datos?.asistente} />

      <section className="lluvia-inicio" aria-labelledby="lluvia-titulo">
        <div className="marco">
          <div>
            <h2 id="lluvia-titulo" data-aparece><span>Con El&nbsp;Niño</span> <span>llueve menos</span></h2>
            <div className="lluvia-texto" data-aparece>
              <p>{mayor} {dudosas}</p>
              <p>En los rendimientos que reportan los municipios ese efecto casi no se ve, y todavía hay pocos años para medirlo. Por eso El&nbsp;Niño es un escenario aparte y no entra en el pronóstico.</p>
              <Link href="/metodologia#evidencia" className="enlace">Ver cómo lo medimos</Link>
            </div>
          </div>
          <LluviaEnso />
        </div>
      </section>

      {video && <Video {...video} />}

      <ParaQuien />

      <section className="cierre" aria-labelledby="cierre-titulo">
        <div className="marco">
          <h2 id="cierre-titulo" data-aparece><span>Empieza por</span> <span>tu departamento</span></h2>
          <div data-aparece>
            <p>Tócalo para ver qué se cosecha y dónde hay sequía. Sin registro.</p>
            <Link href="/prediccion" className="boton">Consultar un pronóstico</Link>
          </div>
        </div>
        <ul className="coleccion">
          {POR_NOMBRE.map(([id, nombre]) => (
            <li key={id} data-aparece>
              <Link href={`/?departamento=${id}`} prefetch={false} onNavigate={alMapa}><img src={`/mapa3d/piezas/${id}.webp`} alt="" loading="lazy" />{nombre}</Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
