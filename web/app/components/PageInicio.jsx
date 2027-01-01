"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import LluviaEnso from "./charts/LluviaEnso";
import { ENTIDADES, PARA_QUIEN, PROBLEMA } from "./contenido";
import { Icon } from "./icons";
import MapaInicio from "./MapaInicio";
import PreciosSemana from "./PreciosSemana";
import Vuelo from "./Vuelo";
import { confianza, lecturaLluvia, porQueAnio } from "./lecturas";
import { useAvance, useQuieto } from "./secuencia";
import { Foto } from "./ui";
import useAparecer from "./useAparecer";
import useConsulta from "./useConsulta";
import { fmtNum } from "@/lib/format";
import lluvia from "@/public/lluvia_enso.json";

/* Cada uso es una ficha: las de foto llevan el texto encima. */
const USOS = [
  { href: "/prioridades", nombre: "Decidir qué revisar", foto: "maizal", texto: "Los pronósticos de tu departamento, ordenados: primero los que caerían claramente frente a lo último observado." },
  { href: "/prediccion", nombre: "Pronosticar un cultivo", tono: "noche", texto: "Elige municipio, cultivo y año. Verás el rendimiento esperado, su rango y cómo queda frente al departamento." },
  { href: "/precios", nombre: "Seguir los precios", foto: "mazorcas", texto: "Lo que se pagó cada día y qué se espera en los próximos diez días hábiles." },
  { href: "/precios/insumos", nombre: "Comparar insumos", tono: "suave", texto: "Cuánto cuestan los fertilizantes, los plaguicidas y otros insumos en tu departamento." },
  { href: "/datos", nombre: "Explorar los datos", texto: "El informe completo, qué tan bien predice el modelo y de cuándo es cada dato." },
  { href: "/asistente", nombre: "Preguntar", tono: "suave", pregunta: "¿Qué sembrar en Manizales?", texto: "El asistente responde solo con los datos de Alpa." },
];

/* Foto que llena una ficha y se mueve más despacio que la página. */
const Fondo = (props) => <span><Foto {...props} loading="lazy" data-desliza /></span>;

/* Cobertura de la base. Si no se puede consultar no se inventa ni se deja en blanco. */
function Cobertura({ consulta: { datos, error } }) {
  if (error || datos?.combinaciones === 0) {
    return <p className="ficha suave">{error ? "Las cifras de cobertura no están disponibles en este momento." : "Todavía no hay pronósticos cargados."}</p>;
  }
  const cifras = [
    ["municipios con pronóstico", datos && fmtNum(datos.municipios, 0)],
    ["cultivos", datos && fmtNum(datos.cultivos, 0)],
    ["parejas de municipio y cultivo", datos && fmtNum(datos.combinaciones, 0)],
    ["cosechas registradas", datos?.anio_desde && `${datos.anio_desde} a ${datos.anio_hasta}`],
  ];
  return <dl className="cifras">{cifras.map(([nombre, valor], i) => <div key={nombre} className={`ficha ${["noche", "suave"][i] ?? ""}`}><dt>{nombre}</dt><dd>{valor || "—"}</dd></div>)}</dl>;
}

/* Sin portada se carga el principio del video, para no mostrar un recuadro negro. */
function Video({ src, portada, subtitulos }) {
  const [fallo, setFallo] = useState(false);
  return (
    <section className="marco bloque-video" aria-labelledby="video-titulo">
      <h2 id="video-titulo" data-aparece>Alpa en un video</h2>
      {fallo ? (
        <p className="notice-bar info" role="alert"><Icon.info size={16} /> <span>No pudimos reproducir el video aquí. <a href={src} className="enlace-serie">Ábrelo aparte</a> o recarga la página.</span></p>
      ) : (
        <video className="video" controls playsInline src={src} poster={portada} preload={portada ? "none" : "metadata"} aria-labelledby="video-titulo" onError={() => setFallo(true)}>
          {subtitulos && <track kind="captions" src={subtitulos} srcLang="es" label="Español" />}
        </video>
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

/* `video` trae las direcciones de los archivos publicados; sin video, la sección no aparece (app/page.js). */
export default function PageInicio({ video }) {
  const mapa = useConsulta("/api/mapa");
  const cobertura = useConsulta("/api/resumen");
  const modelo = useConsulta("/api/modelo");
  const [desde, hasta] = modelo.datos?.metricas?.anios_datos ?? [];
  const { mayor, dudosas } = lecturaLluvia(lluvia);
  const pagina = useAparecer();

  return (
    <div className="inicio" ref={pagina}>
      <section className="portada">
        <div className="marco">
          <div className="portada-texto">
            <h1><span>Qué esperar</span> <span>antes de sembrar</span></h1>
            <p>Alpa pronostica cuánto rendirá cada cultivo en los municipios de Colombia y te dice cuáles revisar primero. Solo usa datos abiertos.</p>
            <div className="acciones">
              <Link href="/prioridades" className="boton">Qué revisar primero</Link>
              <Link href="/prediccion" className="enlace">Consultar un pronóstico</Link>
            </div>
          </div>
          <MapaInicio consulta={mapa} nota={porQueAnio(modelo.datos)} />
        </div>
      </section>

      <section className="marco problema" aria-labelledby="problema-titulo">
        <div className="bento">
          <div className="ficha ficha-foto con-texto" data-aparece>
            <Fondo foto="tormenta" alt="Nubes de tormenta sobre un maizal de los Llanos Orientales" />
            <h2 id="problema-titulo"><span>El clima avisa.</span> <span>Falta traducirlo.</span></h2>
          </div>
          {PROBLEMA.map(([titulo, texto], i) => <p key={titulo} className={`ficha ${["", "suave", "noche"][i]}`} data-aparece><strong>{titulo}</strong> {texto}</p>)}
        </div>
      </section>

      <Vuelo mapa={mapa} />

      <Pasos textos={[
        "Juntamos la producción oficial, el clima y la aptitud del suelo de cada municipio. El índice de El Niño y los precios se consultan aparte.",
        `Un modelo de aprendizaje automático (XGBoost) aprende de las cosechas registradas${desde ? ` de ${desde} a ${hasta}` : ""}. Para medirlo, solo ve los años anteriores al que pronostica.`,
        "Recibes el rendimiento esperado, su rango y qué tan estable ha sido el cultivo. La decisión es tuya.",
      ]} />

      <section className="fuentes" aria-labelledby="fuentes-titulo">
        <div className="fuentes-cinta" aria-hidden="true"><div>{[...ENTIDADES, ...ENTIDADES].map((e, i) => <span key={i}>{e}</span>)}</div></div>
        <div className="marco">
          <h2 id="fuentes-titulo" className="solo-lector">De dónde salen los datos</h2>
          <p>Los datos abiertos de {ENTIDADES.slice(0, -1).join(", ")} y {ENTIDADES.at(-1)} son la base de Alpa. <Link href="/metodologia#fuentes" className="enlace">Ver todas las fuentes</Link></p>
        </div>
      </section>

      <section className="marco confianza" aria-labelledby="confianza-titulo">
        <div className="bento">
          <div className="ficha confianza-texto" data-aparece>
            <h2 id="confianza-titulo">Cuánto puedes confiar</h2>
            {confianza(modelo.datos?.metricas).map((frase, i, frases) => (
              <p key={frase}>{frase}{i === frases.length - 1 && <> <Link href="/metodologia#precision" className="enlace">Ver cómo se midió</Link></>}</p>
            ))}
          </div>
          <Cobertura consulta={cobertura} />
          <div className="ficha ficha-foto"><Fondo foto="espigas" ancho="33vw" /></div>
        </div>
      </section>

      <PreciosSemana />

      <section className="marco usos" aria-labelledby="usos-titulo">
        <h2 id="usos-titulo">Con Alpa puedes</h2>
        <ul className="bento">
          {USOS.map(({ href, nombre, foto, tono = "", pregunta, texto }) => (
            <li key={href} className="uso" data-aparece>
              <Link href={href} className={`ficha ${foto ? "ficha-foto con-texto" : tono}`}>
                {foto && <Fondo foto={foto} />}
                {pregunta && <em className="uso-pregunta">{pregunta}</em>}
                <strong>{nombre} <Icon.arrow className="arrow" aria-hidden="true" /></strong><span>{texto}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="lluvia-inicio" aria-labelledby="lluvia-titulo">
        <div className="marco">
          <div>
            <h2 id="lluvia-titulo" data-aparece><span>Con El Niño</span> <span>llueve menos</span></h2>
            <div className="lluvia-texto" data-aparece>
              <p>{mayor} {dudosas}</p>
              <p>En los rendimientos que reportan los municipios ese efecto casi no se ve, y todavía hay pocos años para medirlo. Por eso El Niño es un escenario aparte y no entra en el pronóstico.</p>
              <Link href="/metodologia#evidencia" className="enlace">Ver cómo lo medimos</Link>
            </div>
          </div>
          <LluviaEnso />
        </div>
      </section>

      {video && <Video {...video} />}

      <section className="marco para-quien" aria-labelledby="para-quien-titulo">
        <div className="bento">
          <div className="ficha ficha-foto" data-aparece><Fondo foto="dos" ancho="33vw" alt="Dos hombres con sombrero revisan unos papeles junto a un arrozal" /></div>
          <div className="ficha noche" data-aparece><h2 id="para-quien-titulo"><span>Para quien decide</span> <span>sobre el campo</span></h2></div>
          {PARA_QUIEN.map(([titulo, texto], i) => <div key={titulo} className={`ficha ${i % 3 ? "" : "suave"}`} data-aparece><h3>{titulo}</h3><p>{texto}</p></div>)}
        </div>
      </section>

      <section className="cierre" aria-labelledby="cierre-titulo">
        <div className="marco">
          <h2 id="cierre-titulo" data-aparece><span>Empieza por</span> <span>tu municipio</span></h2>
          <div data-aparece>
            <p>Elige un municipio y un cultivo. Sin registro.</p>
            <Link href="/prediccion" className="boton">Consultar un pronóstico</Link>
          </div>
        </div>
        <img src="/relieve/cierre.webp" alt="" width="2000" height="1000" loading="lazy" data-desliza />
      </section>
    </div>
  );
}
