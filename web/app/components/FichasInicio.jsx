"use client";
import { useRef } from "react";
import Link from "next/link";
import { motion, useInView } from "motion/react";
import { Barra, Cifra, Rango } from "./Barra";
import { PARA_QUIEN, PROBLEMA } from "./contenido";
import { Icon } from "./icons";
import { confianza, erroresDe, medidaDe, numero } from "./lecturas";
import { Cambio } from "./precios";
import Termino from "./Termino";
import { Foto } from "./ui";
import useConsulta from "./useConsulta";
import { nombreDe } from "@/lib/buscar";
import { cultivoVisual } from "@/lib/cultivos";
import { fmtNum, tHa } from "@/lib/format";

/* Las cuadrículas de Inicio. Cada ficha toma el color de su tema (maíz, agua, café o cacao); el verde es el de la marca. */

const entero = (v) => fmtNum(v, 0);

/* Foto que llena una ficha y se mueve más despacio que la página. */
const Fondo = (props) => <span><Foto {...props} loading="lazy" data-desliza /></span>;

/* El objeto o los productos que asoman por la esquina de una ficha. Salen de láminas hechas con IA (arte/cultivos/recortar.py). */
const Objeto = ({ cual }) => <img src={`/objetos/${cual}.webp`} alt="" width="480" height="480" loading="lazy" className="ficha-objeto" data-desliza />;
const Cosecha = ({ nombres }) => <span className="cosecha" aria-hidden="true">{nombres.map((n) => <img key={n} src={cultivoVisual(n).foto} alt="" width="120" height="120" loading="lazy" />)}</span>;

/* ── El problema ── */

/* Cada fuente por su lado; con el cursor encima se ordenan. */
const SUELTAS = [["Clima", -8, 10, -9], ["Producción", 6, -12, 7], ["Precios", -4, 16, 11], ["Suelos", 8, -4, -12]];
const Dispersas = () => (
  <span className="dispersas" aria-hidden="true">
    {SUELTAS.map(([nombre, x, y, rotate]) => <motion.i key={nombre} variants={{ sueltas: { x, y, rotate }, juntas: { x: 0, y: 0, rotate: 0 } }} transition={{ type: "spring", stiffness: 260, damping: 20 }}>{nombre}</motion.i>)}
  </span>
);
const ADORNOS = [["agua", <Objeto key="a" cual="nube" />], ["maiz", <Dispersas key="a" />], ["cafe", <Objeto key="a" cual="sombrero" />]];

export function Problema() {
  return (
    <section className="marco problema" aria-labelledby="problema-titulo">
      <div className="bento">
        <div className="ficha ficha-foto con-texto" data-aparece>
          <Fondo foto="tormenta" ancho="66vw" alt="Nubes de tormenta sobre un maizal de los Llanos Orientales" />
          <h2 id="problema-titulo"><span>El clima avisa.</span> <span>Falta traducirlo.</span></h2>
        </div>
        {PROBLEMA.map(([titulo, texto], i) => (
          <motion.div key={titulo} className={`ficha ${ADORNOS[i][0]}`} initial="sueltas" whileHover="juntas" data-aparece>
            {ADORNOS[i][1]}
            <h3>{titulo}</h3>
            <p>{texto}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}

/* ── Confianza ── */

/* Cien granos de maíz: los encendidos son las veces que el rango contuvo el valor real. */
function Granos({ parte }) {
  const caja = useRef(null), visible = useInView(caja, { once: true, amount: 0.6 }), llenos = Math.round(parte * 100);
  return <span ref={caja} className="granos" data-visible={visible || undefined} aria-hidden="true">{Array.from({ length: 100 }, (_, i) => <i key={i} data-lleno={i < llenos || undefined} style={{ "--turno": i }} />)}</span>;
}

/* Cada error del modelo frente al de repetir la última cifra, gane quien gane. */
function Errores({ medida }) {
  const errores = erroresDe(medida);
  if (!errores.length) return null;
  return (
    <div className="errores">
      {errores.map(({ id, nombre, modelo, repetir }) => (
        <div key={id}>
          <h3><Termino id={id}>{nombre}</Termino></h3>
          <dl>
            {[["El modelo", modelo, "var(--hoja)"], ["Repetir la última cifra", repetir, "var(--cafe)"]].map(([quien, valor, color], i) => (
              <div key={quien}><dt>{quien}</dt><dd>{tHa(valor)}&nbsp;t/ha <Barra parte={valor / Math.max(modelo, repetir)} color={color} turno={i} /></dd></div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function Confianza({ modelo, cobertura: { datos, error } }) {
  const metricas = modelo.datos?.metricas, medida = medidaDe(modelo.datos), acierto = medida.conCambio, sinPronosticos = datos?.combinaciones === 0;
  const aUno = medida.anios > 1 ? metricas.actualizadas?.cobertura_rango_90 : null;
  const cifras = [
    ["maiz", <Cosecha key="a" nombres={["Aguacate", "Piña", "Café", "Cacao"]} />, datos?.cultivos, "cultivos"],
    ["suave", <Objeto key="a" cual="mapa" />, datos?.municipios, "municipios con pronóstico"],
    ["ficha-foto con-texto", <Fondo key="a" foto="espigas" ancho="42vw" />, datos?.registros, `registros de cosecha${datos?.anio_desde ? `, de ${datos.anio_desde} a ${datos.anio_hasta}` : ""}`],
  ];
  return (
    <section className="marco confianza" aria-labelledby="confianza-titulo">
      <div className="bento">
        <div className="ficha confianza-texto" data-aparece>
          <h2 id="confianza-titulo">Cuánto puedes confiar</h2>
          {confianza(metricas, medida).map((frase, i, frases) => (
            <p key={frase}>{frase}{i === frases.length - 1 && <> <Link href="/metodologia#precision" className="enlace">Ver cómo se midió</Link></>}</p>
          ))}
          <Errores medida={medida} />
        </div>
        {acierto != null && (
          <div className="ficha noche acierto" data-aparece>
            <Granos parte={acierto} />
            <p><strong><Cifra valor={acierto * 100} formato={(v) => `${numero(v)}\u00a0%`} /></strong> de las veces el rango contuvo el valor real, cuando la cifra cambió{medida.anios > 1 ? " en dos años" : " de un año a otro"}.{aUno != null && ` A un año fue el ${numero(aUno * 100)}\u00a0%.`}</p>
          </div>
        )}
        {error || sinPronosticos
          ? <p className="ficha suave sin-cobertura">{error ? "Las cifras de cobertura no están disponibles en este momento." : "Todavía no hay pronósticos cargados."}</p>
          : <ul className="cifras">{cifras.map(([tono, adorno, valor, que]) => <li key={que.slice(0, 9)} className={`ficha ${tono}`} data-aparece>{adorno}<strong>{valor == null ? "—" : <Cifra valor={valor} formato={entero} />}</strong> <span>{que}</span></li>)}</ul>}
      </div>
    </section>
  );
}

/* ── Usos ── */

/* La mayor caída entre los pronósticos que hay que revisar: la misma que abre la lista. */
function PrimeroDeLaLista() {
  const caja = useRef(null), cerca = useInView(caja, { once: true, margin: "500px 0px" });
  const fila = useConsulta(cerca ? "/api/prioridades?limite=1" : null).datos?.filas?.[0];
  const foto = fila && cultivoVisual(fila.cultivo.nombre).mini;
  return (
    <span ref={caja} className="uso-muestra" aria-hidden="true">
      {fila?.ultimo_real && (
        <motion.span className="uso-primero" initial={{ opacity: 0, y: 26, scale: 0.95 }} whileInView={{ opacity: 1, y: 0, scale: 1 }} viewport={{ once: true }} transition={{ type: "spring", stiffness: 170, damping: 22, delay: 0.15 }}>
          {foto && <img src={foto} alt="" width="64" height="64" />}
          <span><b>{fila.cultivo.nombre} en {nombreDe({ municipio: fila.municipio.nombre, departamento: fila.municipio.departamento })}</b> {tHa(fila.yhat)}&nbsp;t/ha en {fila.anio}; en {fila.ultimo_real.anio} fueron {tHa(fila.ultimo_real.valor)}</span>
          <b><Cambio cambio={{ pct: fila.cambio_pct }} /></b>
        </motion.span>
      )}
    </span>
  );
}

/* El pronóstico del caso piloto con su rango. */
const Piloto = ({ pronostico: { low, yhat, high, anio, cultivo, municipio } }) => (
  <span className="uso-muestra" aria-hidden="true">{cultivo.nombre} en {municipio.nombre}, {anio}, en t/ha <Rango low={low} mid={yhat} high={high} formato={tHa} /></span>
);

/* De cuándo es lo último de cada tema: [[tema, fecha]]. */
const Fechas = ({ fechas }) => <span className="uso-muestra uso-fechas" aria-hidden="true">{fechas.map(([tema, fecha]) => <span key={tema}>{tema} <b>{fecha}</b></span>)}</span>;

const USOS = [
  { href: "/prioridades", nombre: "Decidir qué revisar", foto: "maizal", texto: "Los pronósticos de tu departamento, ordenados: primero los que caerían claramente frente a lo último observado." },
  { href: "/prediccion", nombre: "Pronosticar un cultivo", tono: "noche", texto: "Elige municipio, cultivo y año. Verás el rendimiento esperado, su rango y cómo queda frente al departamento." },
  { href: "/precios", nombre: "Seguir los precios", tono: "maiz", texto: "Lo que se pagó cada día y qué se espera en los próximos diez días hábiles." },
  { href: "/precios/insumos", nombre: "Comparar insumos", tono: "cafe", texto: "Cuánto cuestan los fertilizantes, los plaguicidas y otros insumos en tu departamento." },
  { href: "/datos", nombre: "Explorar los datos", tono: "agua", texto: "El informe completo, qué tan bien predice el modelo y de cuándo es cada dato." },
  { href: "/asistente", nombre: "Preguntar", tono: "cacao", texto: "El asistente responde solo con los datos de Alpa." },
];
const PRONTO = "Pronto: el asistente responderá solo con los datos de Alpa.";

/* Cada ficha muestra algo de la página a la que lleva. `asistente` dice si ya puede responder; mientras no, la ficha no lo promete. */
export function Usos({ pronostico, fechas, asistente }) {
  const muestras = {
    "/prioridades": <PrimeroDeLaLista />,
    "/prediccion": pronostico?.yhat != null && <Piloto pronostico={pronostico} />,
    "/precios": <Cosecha nombres={["Papa", "Cebolla de rama", "Tomate"]} />,
    "/precios/insumos": <Objeto cual="insumos" />,
    "/datos": <Fechas fechas={fechas} />,
    "/asistente": <span className="uso-preguntas" aria-hidden="true"><em>¿Hay fenómeno de El&nbsp;Niño en este momento?</em><em>¿A cómo está la papa?</em></span>,
  };
  return (
    <section className="marco usos" aria-labelledby="usos-titulo">
      <h2 id="usos-titulo" data-aparece>Con Alpa puedes</h2>
      <ul className="bento">
        {USOS.map(({ href, nombre, foto, tono, texto }) => (
          <li key={href} className="uso" data-aparece>
            <Link href={href} className={`ficha ${foto ? "ficha-foto con-texto" : tono}`}>
              {foto && <Fondo foto={foto} ancho="80vw" />}
              {muestras[href]}
              <strong>{nombre} <Icon.arrow className="arrow" /></strong><span>{href === "/asistente" && asistente === false ? PRONTO : texto}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Para quién ── */

const DE_CADA_UNO = [["maiz", Icon.tractor], ["cafe", Icon.acuerdo], ["agua", Icon.alcaldia], ["cacao", Icon.microscopio]];

export function ParaQuien() {
  return (
    <section className="marco para-quien" aria-labelledby="para-quien-titulo">
      <div className="bento">
        <div className="ficha ficha-foto con-texto" data-aparece>
          <Fondo foto="dos" ancho="72vw" alt="Dos hombres con sombrero revisan unos papeles junto a un arrozal" />
          <h2 id="para-quien-titulo"><span>Para quien decide</span> <span>sobre el campo</span></h2>
        </div>
        {PARA_QUIEN.map(([titulo, texto], i) => {
          const [tono, Dibujo] = DE_CADA_UNO[i];
          return <div key={titulo} className={`ficha ${tono}`} data-aparece><Dibujo size={64} className="ficha-icono" /><h3>{titulo}</h3><p>{texto}</p></div>;
        })}
      </div>
    </section>
  );
}
