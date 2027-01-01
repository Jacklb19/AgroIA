"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { enlaceSinDatos } from "./direccion";
import { Icon } from "./icons";
import { enLista, mesDe, plural } from "./lecturas";
import Mapa3D from "./Mapa3D";
import ProductosDepartamento, { MEDIDAS, PRODUCTOS, losPrimeros } from "./ProductosDepartamento";
import Segmentos from "./Segmentos";
import Selector from "./Selector";
import { useQuieto } from "./secuencia";
import { Panel, Pestanas, Tabs } from "./Tabs";
import Termino from "./Termino";
import { AvisoEnlace, Estado } from "./ui";
import useConsulta from "./useConsulta";
import useDireccion, { AlNavegar } from "./useDireccion";
import useTitulo from "./useTitulo";
import { buscarEn, buscarMunicipio, nombreDe } from "@/lib/buscar";
import { cultivoVisual } from "@/lib/cultivos";
import { DEPARTAMENTOS, POR_NOMBRE } from "@/lib/departamentos";
import { fmtNum, signed } from "@/lib/format";
import { TIPOS } from "@/lib/maqueta";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";
import mapa from "@/public/mapa3d/mapa.json";        // lo escribe arte/relieve/mapa3d.py

const VISTAS = [{ id: "sequia", label: "Sequía", icon: Icon.drop }, { id: "pronostico", label: "Pronóstico", icon: Icon.trend }];
const NIVELES = [["extrema", "Sequía extrema"], ["sequia", "Moderada o severa"], ["normal", "Normal"], ["lluvia", "Más lluvia"]];
const TENDENCIAS = [["baja", "Algún cultivo baja"], ["sube", "Alguno sube y ninguno baja"], ["estable", "Sin cambios claros"]];
const EN_PALABRAS = { extrema: "Sequía extrema", sequia: "Sequía moderada o severa", normal: "Lluvia normal", lluvia: "Más lluvia de la habitual" };
const CAMBIO = { initial: { opacity: 0, y: 22 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -14, transition: { duration: 0.18 } } };
/* Al cambiar de departamento, lo escrito sale enseguida y lo nuevo llega cuando la cámara ya pasó: así no queda sobre el terreno. */
const LLEGA = { ...CAMBIO, animate: { opacity: 1, y: 0, transition: { delay: 0.45, duration: 0.6 } } };
const SE_FUNDE = { initial: { opacity: 0 }, animate: { opacity: 1, transition: { delay: 0.7, duration: 0.5 } }, exit: { opacity: 0, transition: { duration: 0.12 } } };
const DIRECCION = ["departamento", "municipio"];
const ESPERA_MS = 110;       // lo que se detiene el cursor, o la flecha, en un departamento antes de pedir su detalle
const NINGUNO = [];

/* Qué pasa con los cultivos de un municipio, en una frase. */
function cosechaDe({ cultivos, bajan, suben }) {
  const total = plural(cultivos, "cultivo", "cultivos"), mas = `más de ${CAMBIO_ESTABLE_PCT}\u00a0%`;
  if (!bajan && !suben) return `ninguno de sus ${total} cambiaría ${mas}`;
  const partes = [bajan && `${fmtNum(bajan, 0)} ${bajan === 1 ? "bajaría" : "bajarían"}`, suben && `${fmtNum(suben, 0)} ${suben === 1 ? "subiría" : "subirían"}`];
  return `de sus ${total}, ${partes.filter(Boolean).join(" y ")} ${mas}`;
}

/* Cómo está un municipio: su lluvia, con su medida, y sus cultivos. */
const estadoDe = ({ lluvia, cosecha }, anio) => [
  lluvia ? EN_PALABRAS[lluvia.nivel] : "", lluvia ? `(SPI-3 de ${signed(lluvia.spi_3, 2)}).` : "",
  cosecha ? `En ${anio}, ${cosechaDe(cosecha)}.` : "No tiene pronóstico de cosecha.",
];

/* Elegir un departamento de la lista o escribir el nombre de un municipio. El valor de un municipio es su código de cinco dígitos. */
function Elegir({ cosechas, lugares, valor, onCambio, onAsomar }) {
  const [texto, setTexto] = useState("");
  const hallados = useMemo(() => (texto.trim().length > 1 ? buscarMunicipio(lugares, texto, 7).opciones : NINGUNO), [lugares, texto]);
  const suyos = buscarEn(POR_NOMBRE, texto, ([, nombre]) => nombre);
  const detalleDe = (d) => d && (d.cultivos ? plural(d.cultivos, "cultivo", "cultivos") : "Sin cosechas en la EVA");
  const opciones = [
    ...suyos.map(([id, nombre]) => [id, nombre, { detalle: detalleDe(cosechas.find((d) => d.id === id)), grupo: hallados.length ? "Departamentos" : "" }]),
    ...hallados.map((m) => [m.id, m.municipio, { detalle: m.departamento, grupo: "Municipios" }]),
  ];
  const elegido = lugares.find((m) => m.id === valor);
  return (
    <Selector id="elegir-departamento" clase="grande" etiqueta="Elige un departamento o busca un municipio" oculta guia="Elige un departamento" valor={valor}
      opciones={elegido && !texto ? [...opciones, [elegido.id, elegido.municipio, { detalle: elegido.departamento, grupo: "Municipio elegido" }]] : opciones} onCambio={onCambio} onAsomar={(v) => onAsomar(v.slice(0, 2))}
      consulta={{ texto, onTexto: setTexto, pista: "Departamento o municipio", vacio: "No hay un departamento ni un municipio con ese nombre." }} />
  );
}

/* El nombre del departamento y, debajo, qué se cosecha en él o cómo está el municipio que se eligió. */
function Ficha({ codigo, cosechas, hayPronosticos, elegido, anio, onQuitar }) {
  const nombre = DEPARTAMENTOS[codigo], { datos } = cosechas, d = datos?.departamentos.find((x) => x.id === codigo);
  const [lluvia, medida, cultivos] = elegido ? estadoDe(elegido, anio) : [];
  return (
    <>
      <h1 className="depto-nombre" style={{ "--letras": Math.min(18, nombre.replace(/\P{L}/gu, "").length) }}>{nombre}</h1>
      <AnimatePresence mode="popLayout" initial={false}>
        {elegido ? (
          <motion.div key={elegido.id} className="municipio-elegido" {...CAMBIO}>
            <p>
              <strong>{elegido.nombre}</strong> {lluvia} <span className="junto">{medida}</span> {cultivos}{" "}
              {elegido.cosecha && <Link className="junto" href={`/prediccion?municipio=${elegido.id}`}>Ver sus pronósticos</Link>}
            </p>
            <button type="button" onClick={onQuitar} aria-label={`Quitar ${elegido.nombre}`}><Icon.close size={18} /></button>
          </motion.div>
        ) : (
          <motion.div key={codigo} {...CAMBIO}>
            {!datos ? <Estado consulta={cosechas} cargando="Cargando lo que se cosecha…" fallo="No pudimos cargar lo que se cosecha." /> : d?.cultivos ? (
              <p>
                <strong>{fmtNum(d.area_ha, 0)} hectáreas</strong> cosechadas en {datos.anio}, de {plural(d.cultivos, "cultivo", "cultivos")} en {plural(d.municipios, "municipio", "municipios")}.
              </p>
            ) : <p>La EVA de {datos.anio} no trae cosechas de {nombre}.</p>}
            {hayPronosticos && <p><Link href={`/prioridades?departamento=${codigo}`}>Qué revisar primero en {nombre}</Link></p>}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Leyenda({ tipos, resumen }) {
  return (
    <div className="stack-legend">
      {tipos.map(([k, nombre]) => <span key={k}><i className={`forma-${TIPOS[k].forma}`} style={{ background: TIPOS[k].color }} /> {nombre} <strong>{fmtNum(resumen[k], 0)}</strong></span>)}
    </div>
  );
}

const SinMapa = ({ consulta, vacio }) => (consulta.datos ? <p>{vacio}</p> : <Estado consulta={consulta} cargando="Cargando los municipios…" fallo="No pudimos cargar los datos de los municipios." />);
const contar = (tipos, puntos) => Object.fromEntries(tipos.map(([k]) => [k, puntos.filter((p) => p.tipo === k).length]));

function Sequia({ consulta, puntos, codigo }) {
  const datos = consulta.datos?.sequia, resumen = contar(NIVELES, puntos), secos = resumen.extrema + resumen.sequia;
  return (
    <>
      <h2>{datos ? `Sequía en ${mesDe(datos.anio, datos.mes)}` : "Sequía por municipio"}</h2>
      {!codigo && <p>Lluvia de los últimos tres meses frente a la habitual <span className="junto">(<Termino id="spi">SPI-3</Termino>,</span> con datos de CHIRPS). Es lluvia observada, no un pronóstico.</p>}
      {!puntos.length ? <SinMapa consulta={consulta} vacio="Todavía no hay datos de lluvia para dibujar el mapa." /> : (
        <>
          <Leyenda tipos={NIVELES} resumen={resumen} />
          {secos ? (
            <p>
              <strong>{plural(secos, "municipio", "municipios")} de {fmtNum(puntos.length, 0)}</strong> {secos === 1 ? "está" : "están"} en sequía.
              {" "}<Link href={`/prioridades?lista=sequia${codigo ? `&departamento=${codigo}` : ""}`}>Ver sus cultivos</Link>
            </p>
          ) : <p>Ningún municipio está en sequía.</p>}
        </>
      )}
    </>
  );
}

function Pronostico({ consulta, puntos, nota, codigo }) {
  const { anio } = consulta.datos ?? {}, resumen = contar(TENDENCIAS, puntos);
  return (
    <>
      <h2>Pronóstico de cosecha {anio}</h2>
      {!codigo && <p>Cultivos que cambiarían más de {CAMBIO_ESTABLE_PCT}&nbsp;% frente al último rendimiento que aceptó el modelo. {nota}</p>}
      {!puntos.length ? <SinMapa consulta={consulta} vacio={codigo ? `No hay pronósticos para ${sinPunto(DEPARTAMENTOS[codigo])}.` : "Todavía no hay pronósticos cargados para dibujar el mapa."} /> : (
        <>
          <Leyenda tipos={TENDENCIAS} resumen={resumen} />
          {resumen.baja ? (
            <p>
              <strong>En {plural(resumen.baja, "municipio", "municipios")} de {fmtNum(puntos.length, 0)}</strong> bajaría al menos un cultivo.
              {" "}<Link href={`/prioridades${codigo ? `?departamento=${codigo}` : ""}`}>Ver las mayores caídas</Link>
            </p>
          ) : <p>Ningún cultivo bajaría más de {CAMBIO_ESTABLE_PCT}&nbsp;%.</p>}
        </>
      )}
    </>
  );
}

const sinPunto = (nombre) => nombre.replace(/\.$/, "");      // «Bogotá, D.C.» ya trae el suyo

/* La aguja de la brújula: la punta naranja mira al norte. */
const Aguja = () => <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 1.5 16.2 12H7.8z" fill="var(--naranja)" /><path d="M12 22.5 7.8 12h8.4z" fill="currentColor" /></svg>;

/* Un texto que cambia con el departamento: se va, y vuelve cuando la cámara ya llegó. */
const Fundido = ({ clave, children }) => <AnimatePresence mode="popLayout" initial={false}><motion.div key={clave} {...SE_FUNDE}>{children}</motion.div></AnimatePresence>;

/* La portada: Colombia en 3D. Al elegir un departamento la cámara vuela hasta él y a los lados aparece lo que más se cosecha. `children`
   es el texto que va mientras se ve todo el país. */
export default function MapaInicio(datos) {
  const [direccion, setDireccion, alAbrir, leer] = useDireccion(DIRECCION), cosechas = useConsulta("/api/departamentos");
  useEffect(() => { delete document.documentElement.dataset.directo; }, []);       // lo puso layout.js; aquí ya se leyó la dirección
  return (
    <>
      <Portada key={alAbrir} {...datos} consultaCosechas={cosechas} direccion={direccion} setDireccion={setDireccion} />
      <Suspense><AlNavegar hacer={leer} /></Suspense>
    </>
  );
}

function Portada({ consulta, consultaCosechas, nota, direccion, setDireccion, children }) {
  const [vista, setVista] = useState("sequia");
  const [medida, setMedida] = useState("area");
  const [pausa, setPausa] = useState(false);
  const [aviso, setAviso] = useState("");
  const mando = useRef({}), portada = useRef(null), aguja = useRef(null), espera = useRef(0), quieto = useQuieto();
  const cosechas = consultaCosechas.datos?.departamentos ?? NINGUNO;
  const { anio, puntos = NINGUNO, sequia } = consulta.datos ?? {};

  const capas = useMemo(() => ({
    sequia: (sequia?.puntos ?? NINGUNO).map((p) => ({ ...p, tipo: p.nivel, detalle: `SPI-3 de ${signed(p.spi_3, 2)}` })),
    pronostico: puntos.map((p) => ({ ...p, tipo: p.bajan ? "baja" : p.suben ? "sube" : "estable", detalle: cosechaDe(p) })),
  }), [sequia, puntos]);
  const lugares = useMemo(() => [...new Map([...capas.pronostico, ...capas.sequia].map((p) => [p.id, p])).values()], [capas]);

  /* Lo elegido sale de la dirección: un departamento, o un municipio, que trae el suyo. */
  const pedido = direccion.municipio?.slice(0, 2) ?? direccion.departamento, codigo = Object.hasOwn(DEPARTAMENTOS, pedido ?? "") ? pedido : null;
  const lugar = codigo && lugares.find((p) => p.id === direccion.municipio), municipio = lugar?.id ?? null;
  const elegido = lugar && { id: municipio, nombre: lugar.municipio, lluvia: capas.sequia.find((p) => p.id === municipio), cosecha: capas.pronostico.find((p) => p.id === municipio) };
  useTitulo(elegido ? nombreDe({ municipio: elegido.nombre, departamento: DEPARTAMENTOS[codigo] }) : DEPARTAMENTOS[codigo]);
  const donde = DEPARTAMENTOS[codigo] ?? "Colombia", deAqui = (capa) => (codigo ? capa.filter((p) => p.id.startsWith(codigo)) : capa);
  const cosecha = cosechas.find((d) => d.id === codigo), productos = cosecha ? losPrimeros(cosecha, medida) : NINGUNO, mitad = PRODUCTOS / 2;

  /* Un enlace a algo que no existe lo dice y deja lo que sí existe: el departamento de ese municipio o todo el país. */
  const perdido = pedido && !codigo ? (direccion.municipio ? "un municipio" : "un departamento") : direccion.municipio && consulta.datos && !lugar ? "un municipio" : "";
  useEffect(() => {
    if (!perdido) return;
    setAviso(`${enlaceSinDatos([perdido], "datos")} Elige uno en la lista.`);
    setDireccion({ departamento: codigo ?? "" }, "replaceState");
  }, [perdido]);

  /* `valor` es un departamento, un municipio o "", que es todo el país. De un municipio a otro del mismo departamento no se agrega una
     entrada al historial. Lo que se eligió se lee arriba: si la página está bajada, sube; y el foco, que puede estar en algo que se va,
     pasa a la lista. */
  const ir = (valor) => {
    if (valor === (municipio ?? codigo ?? "")) return;
    const suyo = valor.slice(0, 2);
    setAviso("");
    setDireccion(valor.length === 5 ? { municipio: valor } : { departamento: valor }, valor.length === 5 && municipio && suyo === codigo ? "replaceState" : "pushState");
    if (portada.current.contains(document.activeElement)) portada.current.querySelector(".selector-boton").focus({ preventScroll: true });
    if (portada.current.getBoundingClientRect().top < -24) window.scrollTo({ top: 0, behavior: quieto ? "instant" : "smooth" });
  };
  /* Escape vuelve del municipio al departamento y de ahí al país. Si hay una lista, el menú o la explicación de un término, los cierra a ellos. */
  useEffect(() => {
    if (!codigo) return;
    const alPulsar = (e) => { if (e.key === "Escape" && portada.current.getBoundingClientRect().bottom > 0 && !document.querySelector("[aria-expanded=true], [role=tooltip]:not([hidden])")) ir(municipio ? codigo : ""); };
    window.addEventListener("keydown", alPulsar, true);
    return () => window.removeEventListener("keydown", alPulsar, true);
  }, [codigo, municipio]);
  /* Lo que va a verse si la persona elige ese departamento: su relieve con detalle y las fotos de sus productos. */
  const asomar = (suyo) => {
    clearTimeout(espera.current);
    if (navigator.connection?.saveData) return;
    espera.current = setTimeout(() => {
      mando.current.adelantar(suyo);
      const d = cosechas.find((x) => x.id === suyo);
      for (const p of d ? losPrimeros(d, medida) : []) { const { foto } = cultivoVisual(p.nombre); if (foto) new Image().src = foto; }
    }, ESPERA_MS);
  };
  useEffect(() => () => clearTimeout(espera.current), []);

  const visibles = deAqui(capas[vista]), resumen = contar(vista === "sequia" ? NIVELES : TENDENCIAS, visibles), cuantos = plural(visibles.length, "municipio", "municipios");
  const etiqueta = !visibles.length ? `Mapa en relieve de ${donde}` : vista === "sequia"
    ? `Mapa en relieve de ${donde} con la lluvia de ${cuantos} en ${mesDe(sequia.anio, sequia.mes)}: ${resumen.extrema} en sequía extrema, ${resumen.sequia} en sequía moderada o severa, ${resumen.normal} con lluvia normal y ${resumen.lluvia} con más lluvia de la habitual`
    : `Mapa en relieve de ${donde} con ${cuantos}: en ${resumen.baja} bajaría al menos un cultivo`;
  const nombres = (d, n) => enLista(losPrimeros(d, "area").slice(0, n).map((p) => p.nombre.split(",")[0]));
  const rotuloDe = (c) => {
    const d = cosechas.find((x) => x.id === c);
    return [DEPARTAMENTOS[c], d && (d.cultivos ? nombres(d, 3) : "Sin cosechas en la EVA")];
  };
  const { exageracion, ampliada = 1 } = mapa.departamentos[codigo] ?? mapa, veces = Math.round(exageracion / ampliada);

  return (
    <section ref={portada} className="portada" data-departamento={codigo ?? undefined} data-pausa={pausa || undefined}>
      <div className="marco">
        <div className="portada-texto">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div key={donde} {...LLEGA}>
              {codigo
                ? <Ficha codigo={codigo} cosechas={consultaCosechas} hayPronosticos={Boolean(cosecha?.principales.some((c) => c.con_pronostico)) || deAqui(capas.pronostico).length > 0} elegido={elegido} anio={anio} onQuitar={() => ir(codigo)} />
                : children}
            </motion.div>
          </AnimatePresence>
          <motion.div layout="position" className="elegir">
            <AnimatePresence initial={false}>
              {codigo && (
                <motion.button type="button" className="volver-pais" onClick={() => ir("")} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                  <Icon.arrow className="atras" /> Todo el país
                </motion.button>
              )}
            </AnimatePresence>
            <Elegir cosechas={cosechas} lugares={lugares} valor={municipio ?? codigo} onCambio={ir} onAsomar={asomar} />
          </motion.div>
          {aviso && <AvisoEnlace>{aviso}</AvisoEnlace>}
          <p className="solo-lector" role="status">{elegido ? `${sinPunto(elegido.nombre)}. ${estadoDe(elegido, anio).filter(Boolean).join(" ")}` : codigo && `${sinPunto(donde)}. ${productos.length ? `Lo que más se cosecha: ${nombres(cosecha, PRODUCTOS)}.` : ""}`}</p>
        </div>

        <Mapa3D mapa={mapa} puntos={capas[vista]} departamento={codigo} municipio={municipio} etiqueta={etiqueta} pausa={pausa} mando={mando}
          rotuloDe={rotuloDe} onDepartamento={ir} onMunicipio={(p) => ir(p.id)} onAsomar={asomar} alGirar={(grados) => aguja.current?.style.setProperty("rotate", `${grados.toFixed(1)}deg`)} />

        {productos.length > 0 && (
          <>
            <motion.div key={codigo} className="productos-orden" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.3, duration: 0.5 } }}>
              <h2>Lo que más se cosecha</h2>
              <Segmentos etiqueta="Cómo ordenar los productos" valor={medida} opciones={Object.entries(MEDIDAS).map(([k, m]) => [k, m.nombre])} onCambio={setMedida} />
            </motion.div>
            {[["izquierda", 0], ["derecha", mitad]].map(([lado, desde]) => (
              <ProductosDepartamento key={lado} departamento={{ id: codigo, nombre: donde }} medida={medida} productos={productos.slice(desde, desde + mitad)} mayor={productos[0][MEDIDAS[medida].campo]} lado={lado} desde={desde} />
            ))}
          </>
        )}

        <Pestanas className="hero-panel" activa={vista} onCambio={setVista}>
          <Tabs etiqueta="Qué muestran los puntos del mapa" opciones={VISTAS} />
          <Panel id="sequia" fijo><Fundido clave={donde}><Sequia consulta={consulta} puntos={deAqui(capas.sequia)} codigo={codigo} /></Fundido></Panel>
          <Panel id="pronostico" fijo><Fundido clave={donde}><Pronostico consulta={consulta} puntos={deAqui(capas.pronostico)} nota={nota} codigo={codigo} /></Fundido></Panel>
        </Pestanas>

        <div className="mandos">
          <div role="group" aria-label="Girar el mapa">
            <button type="button" onClick={() => mando.current.girar(24)} aria-label="Girar a la izquierda"><Icon.girarIzquierda size={20} /></button>
            {quieto === false && <button type="button" onClick={() => setPausa(!pausa)} aria-label={pausa ? "Seguir moviendo el mapa" : "Pausar el movimiento"}>{pausa ? <Icon.play size={20} /> : <Icon.pausa size={20} />}</button>}
            <button type="button" onClick={() => mando.current.girar(-24)} aria-label="Girar a la derecha"><Icon.girarDerecha size={20} /></button>
            <button type="button" onClick={() => mando.current.alFrente()} aria-label="Dejar el mapa como al comienzo"><span ref={aguja}><Aguja /></span></button>
          </div>
          <Fundido clave={donde}><p>
            {!codigo ? <span className="solo-3d">Toca un departamento para verlo de cerca. </span> : cosecha?.cultivos > 0 && `Producción: EVA ${consultaCosechas.datos.anio}, de la UPRA. `}
            Altura exagerada {veces} {veces === 1 ? "vez" : "veces"}. <Link href="/metodologia#relieve">Cómo se hizo</Link>
          </p></Fundido>
        </div>
      </div>
    </section>
  );
}
