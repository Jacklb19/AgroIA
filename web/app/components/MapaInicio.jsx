"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PILOTO } from "./contenido";
import { Icon } from "./icons";
import { mesDe, plural } from "./lecturas";
import { marcar, nombreDeCuadro, rodear, useQuieto, useSecuencia } from "./secuencia";
import { Panel, Tabs } from "./Tabs";
import Termino from "./Termino";
import { Estado } from "./ui";
import { fmtNum, signed } from "@/lib/format";
import { TIPOS, buscarMunicipio, nombreDe, proyectar, ubicar } from "@/lib/maqueta";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";
import giro from "@/public/relieve/giro.json";     // lo escribe arte/relieve/empacar.py

const VISTAS = [{ id: "sequia", label: "Sequía", icon: Icon.drop }, { id: "pronostico", label: "Pronóstico", icon: Icon.trend }];
const NIVELES = [["extrema", "Sequía extrema"], ["sequia", "Moderada o severa"], ["normal", "Normal"], ["lluvia", "Más lluvia"]];
const TENDENCIAS = [["baja", "Algún cultivo baja"], ["sube", "Alguno sube y ninguno baja"], ["estable", "Sin cambios claros"]];
const EN_PALABRAS = { extrema: "sequía extrema", sequia: "sequía moderada o severa", normal: "lluvia normal", lluvia: "más lluvia de la habitual" };

const RUTA = "/relieve/giro", CUADROS = giro.m.length, CENTRO = (CUADROS - 1) / 2;
const VAIVEN = CENTRO * 0.55;      // cuánto se mueve sola hacia cada lado
const EXAGERACION = Math.round(giro.alto * 111_320);     // unidades por metro × metros de un grado
const vistaDe = (cuadro) => {
  const grados = Math.round((cuadro - CENTRO) * (60 / (CUADROS - 1)));     // el giro va de −30° a 30°
  return `Vista desde el sur${grados ? `, ${Math.abs(grados)} grados hacia el ${grados < 0 ? "occidente" : "oriente"}` : ""}`;
};

/* Qué pasa con los cultivos de un municipio, en una frase. */
function cosechaDe({ cultivos, bajan, suben }) {
  const total = plural(cultivos, "cultivo", "cultivos"), mas = `más de ${CAMBIO_ESTABLE_PCT}\u00a0%`;
  if (!bajan && !suben) return `ninguno de sus ${total} cambiaría ${mas}`;
  const partes = [bajan && `${fmtNum(bajan, 0)} ${bajan === 1 ? "bajaría" : "bajarían"}`, suben && `${fmtNum(suben, 0)} ${suben === 1 ? "subiría" : "subirían"}`];
  return `de sus ${total}, ${partes.filter(Boolean).join(" y ")} ${mas}`;
}

/* El relieve de Colombia con un punto por municipio. Gira al arrastrarlo o con el control deslizante; quieto si la persona
   pidió menos movimiento. */
function Maqueta({ puntos, etiqueta, elegido, onElegir, children }) {
  const lienzo = useRef(null), rotulo = useRef(null), control = useRef(null);
  const giroActual = useRef({ meta: CENTRO, va: CENTRO, tomado: false, desde: null, aparece: 0, reloj: 0, despertar: () => {} });
  const quieto = useQuieto();
  const [cerca, setCerca] = useState(null);
  const [pausa, setPausa] = useState(false);

  /* Por tipo, con los menos llamativos debajo. */
  const grupos = useMemo(() => Object.keys(TIPOS)
    .sort((a, b) => Boolean(TIPOS[b].fondo) - Boolean(TIPOS[a].fondo))
    .map((tipo) => [tipo, puntos.filter((p) => p.tipo === tipo).map((p) => [p, ubicar(p, giro)])]), [puntos]);
  const senalado = cerca ?? elegido;
  const enPantalla = useRef([]);

  const ir = useSecuencia(lienzo, {
    ruta: RUTA, total: CUADROS, m: giro.m, fijo: quieto === null ? null : false,
    desde: quieto ? CENTRO : Math.floor(CENTRO - VAIVEN), hasta: quieto ? CENTRO : Math.ceil(CENTRO + VAIVEN),
    pintar(ctx, m, caja) {
      const talla = caja.escala * Math.min(1.2, Math.max(0.78, caja.ancho / caja.escala / 820));
      /* Los puntos aparecen de norte a sur la primera vez. */
      const hasta = 9 - giroActual.current.aparece * 19;
      enPantalla.current = [];
      let marca = null;
      for (const [tipo, lista] of grupos) {
        const lugares = [];
        for (const [p, xyz] of lista) {
          if (xyz[1] < hasta) continue;
          const [u, v] = proyectar(m, xyz);
          const x = caja.x + u * caja.ancho, y = caja.y + v * caja.alto;
          lugares.push([x, y]);
          enPantalla.current.push([x / caja.escala, y / caja.escala, p]);
          if (p.id === senalado?.id) marca = [x, y, p];
        }
        marcar(ctx, tipo, lugares, TIPOS[tipo].r * talla);
      }
      rotulo.current.hidden = !marca;
      if (!marca) return;
      const [x, y, p] = marca;
      rodear(ctx, x, y, 9 * talla, 2.5 * caja.escala);
      marcar(ctx, p.tipo, [[x, y]], 5 * talla);
      /* El rótulo va a la derecha del punto. Si no cabe en la portada se corre y sube, para no taparlo; si arriba se sale o pisa
         el texto, va debajo. */
      const portada = lienzo.current.closest(".portada");
      const zona = lienzo.current.getBoundingClientRect(), borde = portada.getBoundingClientRect(), texto = portada.querySelector(".portada-texto").getBoundingClientRect();
      const { offsetWidth: w, offsetHeight: h } = rotulo.current;
      const derecha = x / caja.escala + 16, tope = borde.right - zona.left - w - 8;
      const izquierda = Math.max(borde.left - zona.left + 8, Math.min(derecha, tope));
      const encima = y / caja.escala - h + (derecha > tope ? -14 : 3);
      const libre = (zona.left + izquierda < texto.right ? texto.bottom : borde.top) - zona.top + 8;
      const arriba = encima < libre ? y / caja.escala + 16 : encima;
      rotulo.current.style.transform = `translate(${Math.round(izquierda)}px, ${Math.round(arriba)}px)`;
    },
  });

  const decirVista = (cuadro) => {
    control.current.value = Math.round(cuadro);
    control.current.setAttribute("aria-valuetext", vistaDe(cuadro));
  };

  /* Una sola animación para la aparición, el vaivén y la inercia. Descansa cuando la maqueta no se ve o ya está quieta, y en el
     teléfono el vaivén va a la mitad de cuadros por segundo. */
  useEffect(() => {
    if (quieto === null) return;
    const g = giroActual.current;
    if (quieto) { g.aparece = 1; ir(g.va); return; }
    const intervalo = window.innerWidth < 700 ? 30 : 12;
    let cuadro = 0, visible = false, antes = 0;
    const seguir = () => { cuadro = visible ? requestAnimationFrame(paso) : 0; };
    const paso = (ahora) => {
      if (antes && ahora - antes < (g.desde ? 12 : intervalo)) return seguir();
      const pasaron = ahora - (antes || ahora), dt = Math.min(50, pasaron);
      antes = ahora;
      if (puntos.length) g.aparece = Math.min(1, g.aparece + pasaron / 1500);
      if (!g.tomado) { g.reloj += dt; g.meta = CENTRO + Math.sin(g.reloj / 5200) * VAIVEN; }
      g.va += (g.meta - g.va) * Math.min(1, dt / (g.tomado ? 130 : 900));     // al soltarla vuelve despacio a su vaivén
      const llego = g.tomado && g.aparece === 1 && Math.abs(g.meta - g.va) < 0.01;
      if (llego) g.va = g.meta;
      ir(g.va);
      if (document.activeElement !== control.current) decirVista(g.va);
      if (llego) cuadro = 0;
      else seguir();
    };
    g.despertar = () => { if (!cuadro) { antes = 0; seguir(); } };
    const mira = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) g.despertar(); });
    mira.observe(lienzo.current);
    return () => { visible = false; g.despertar = () => {}; cancelAnimationFrame(cuadro); mira.disconnect(); };
  }, [quieto, puntos.length, ir]);

  const girarA = (cuadro) => {
    const g = giroActual.current;
    g.tomado = true;
    setPausa(true);
    g.meta = Math.min(CUADROS - 1, Math.max(0, cuadro));
    decirVista(g.meta);
    if (quieto) { g.va = g.meta; ir(g.va); }
    else g.despertar();
  };
  const pausar = () => {
    const g = giroActual.current;
    g.tomado = !pausa;
    if (pausa) g.reloj = Math.asin(Math.max(-1, Math.min(1, (g.va - CENTRO) / VAIVEN))) * 5200;
    else g.meta = g.va;
    setPausa(!pausa);
    g.despertar();
  };
  const masCerca = (e) => {
    const { left, top } = lienzo.current.getBoundingClientRect();
    const x = e.clientX - left, y = e.clientY - top;
    let mejor = null, d = 14;
    for (const [a, b, p] of enPantalla.current) { const h = Math.hypot(a - x, b - y); if (h < d) { d = h; mejor = p; } }
    return mejor;
  };
  const mover = (e) => {
    const { desde } = giroActual.current;
    if (!desde) return void (e.pointerType === "mouse" && setCerca(masCerca(e)));
    if (Math.abs(e.clientX - desde.x) > 4) desde.arrastra = true;
    if (desde.arrastra) girarA(desde.cuadro - ((e.clientX - desde.x) / lienzo.current.clientWidth) * CUADROS * 1.4);
  };
  const soltar = (e) => {
    const { desde } = giroActual.current;
    giroActual.current.desde = null;
    if (desde && !desde.arrastra) { const p = masCerca(e); if (p) onElegir(p); }
  };

  return (
    <div className="maqueta">
      <div className="maqueta-vista">
        <img src={`${RUTA}/${nombreDeCuadro(Math.round(CENTRO))}`} alt="" width="960" height="960" fetchPriority="high" className="maqueta-base" />
        <canvas id="maqueta" ref={lienzo} role="img" aria-label={etiqueta}
          onPointerDown={(e) => { giroActual.current.desde = { x: e.clientX, cuadro: giroActual.current.va }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={mover} onPointerUp={soltar} onPointerCancel={() => { giroActual.current.desde = null; }} onPointerLeave={() => setCerca(null)} />
        <p ref={rotulo} className="rotulo" hidden aria-hidden="true">
          {senalado && <><strong>{nombreDe(senalado)}</strong> {senalado.detalle}</>}
        </p>
      </div>
      <div className="mandos">
        {children}
        <div className="maqueta-giro" role="group" aria-label="Girar la maqueta">
          <label>
            Girar
            <input ref={control} type="range" min="0" max={CUADROS - 1} defaultValue={Math.round(CENTRO)} aria-valuetext={vistaDe(CENTRO)} onChange={(e) => girarA(Number(e.target.value))} />
          </label>
          {quieto === false && <button type="button" onClick={pausar}>{pausa ? "Seguir girando" : "Pausar"}</button>}
          <p>Altura exagerada {EXAGERACION} veces. Las islas van cerca y ampliadas. <Link href="/metodologia#relieve">Cómo se hizo</Link></p>
        </div>
      </div>
    </div>
  );
}

/* Busca un municipio y dice cómo está. Es lo mismo que muestra la maqueta, en palabras. */
function Buscador({ texto, onTexto, elegido, opciones, total, sequia, pronostico, anio }) {
  const respuesta = useRef(null), lista = useRef(null);
  const de = (capa) => elegido && capa.find((p) => p.id === elegido.id);
  const lluvia = de(sequia), cosecha = de(pronostico);
  const pendiente = !elegido && texto.trim().length > 1;
  /* Si hay varios, Entrar lleva a la lista: no se elige uno por la persona. */
  const buscar = (e) => {
    e.preventDefault();
    lista.current?.querySelector("button").focus();
  };
  const elegir = (p) => {
    onTexto(nombreDe(p));
    respuesta.current.focus();
  };
  return (
    <form className="buscar-municipio" role="search" onSubmit={buscar}>
      <label htmlFor="buscar-municipio">Busca tu municipio</label>
      <input id="buscar-municipio" value={texto} placeholder="Por ejemplo, Saldaña" autoComplete="off" enterKeyHint="search" onChange={(e) => onTexto(e.target.value)} />
      <p ref={respuesta} role="status" tabIndex={-1}>
        {elegido ? (
          <>
            <strong>{nombreDe(elegido).replace(/\.$/, "")}.</strong>{" "}
            {lluvia && `Tiene ${EN_PALABRAS[lluvia.nivel]} (SPI-3 de ${signed(lluvia.spi_3, 2)}). `}
            {cosecha ? `En ${anio}, ${cosechaDe(cosecha)}. ` : "No tiene pronóstico de cosecha. "}
            {cosecha && <Link href={`/prediccion?municipio=${cosecha.id}`}>Ver sus pronósticos</Link>}
          </>
        ) : !pendiente ? "Escribe al menos dos letras." : total > opciones.length ? `${fmtNum(total, 0)} municipios coinciden. Escribe más letras o elige uno:` : total ? "¿Cuál de estos?" : "No hay un municipio con ese nombre en los datos."}
      </p>
      {pendiente && opciones.length > 0 && (
        <ul ref={lista}>{opciones.map((p) => <li key={p.id}><button type="button" onClick={() => elegir(p)}>{nombreDe(p)}</button></li>)}</ul>
      )}
    </form>
  );
}

function Leyenda({ tipos, resumen }) {
  return (
    <div className="stack-legend">
      {tipos.map(([k, nombre]) => <span key={k}><i className={`forma-${TIPOS[k].forma}`} style={{ background: TIPOS[k].color }} /> {nombre} <strong>{fmtNum(resumen[k], 0)}</strong></span>)}
    </div>
  );
}

const SinMapa = ({ consulta, vacio }) => (consulta.datos ? <p>{vacio}</p> : <Estado consulta={consulta} cargando="Cargando los municipios…" fallo="El mapa no está disponible." />);

function Sequia({ consulta }) {
  const datos = consulta.datos?.sequia;
  const secos = datos && datos.resumen.extrema + datos.resumen.sequia;
  return (
    <>
      <h2>{datos ? `Sequía en ${mesDe(datos.anio, datos.mes)}` : "Sequía por municipio"}</h2>
      <p>
        Lluvia de los últimos tres meses frente a la habitual (<Termino id="spi">SPI-3</Termino>, con datos de CHIRPS). Es lluvia observada, no un pronóstico.
      </p>
      {!datos ? <SinMapa consulta={consulta} vacio="Todavía no hay datos de lluvia para dibujar el mapa." /> : (
        <>
          <Leyenda tipos={NIVELES} resumen={datos.resumen} />
          <p>
            <strong>{plural(secos, "municipio", "municipios")} de {fmtNum(datos.resumen.total, 0)}</strong> {secos === 1 ? "está" : "están"} en sequía.
            {" "}<Link href="/prioridades?lista=sequia">Ver sus cultivos</Link>
          </p>
        </>
      )}
    </>
  );
}

function Pronostico({ consulta, puntos, nota }) {
  const { anio } = consulta.datos ?? {};
  const resumen = Object.fromEntries(TENDENCIAS.map(([k]) => [k, puntos.filter((p) => p.tipo === k).length]));
  return (
    <>
      <h2>Pronóstico de cosecha {anio}</h2>
      <p>Cultivos que cambiarían más de {CAMBIO_ESTABLE_PCT} % frente al último rendimiento que aceptó el modelo. {nota}</p>
      {!puntos.length ? <SinMapa consulta={consulta} vacio="Todavía no hay pronósticos cargados para dibujar el mapa." /> : (
        <>
          <Leyenda tipos={TENDENCIAS} resumen={resumen} />
          <p>
            <strong>En {plural(resumen.baja, "municipio", "municipios")} de {fmtNum(puntos.length, 0)}</strong> bajaría al menos un cultivo.
            {" "}<Link href="/prioridades">Ver las mayores caídas</Link>
          </p>
        </>
      )}
    </>
  );
}

const NINGUNO = [];

/* Abre en sequía, que es lo que distingue a un municipio de otro; el cambio esperado del rendimiento está al lado. */
export default function MapaInicio({ consulta, nota }) {
  const [vista, setVista] = useState("sequia");
  const [tocado, setTocado] = useState(null);
  const [texto, setTexto] = useState("");
  const { anio, puntos = NINGUNO, sequia } = consulta.datos ?? {};

  const capas = useMemo(() => ({
    sequia: (sequia?.puntos ?? NINGUNO).map((p) => ({ ...p, tipo: p.nivel, detalle: `SPI-3 de ${signed(p.spi_3, 2)}` })),
    pronostico: puntos.map((p) => ({ ...p, tipo: p.bajan ? "baja" : p.suben ? "sube" : "estable", detalle: cosechaDe(p) })),
  }), [sequia, puntos]);
  const lugares = useMemo(() => [...new Map([...capas.pronostico, ...capas.sequia].map((p) => [p.id, p])).values()], [capas]);
  const busqueda = useMemo(() => buscarMunicipio(lugares, texto), [lugares, texto]);
  const etiquetas = {
    sequia: sequia ? `Mapa de Colombia con la lluvia de ${sequia.resumen.total} municipios en ${mesDe(sequia.anio, sequia.mes)}: ${sequia.resumen.extrema} en sequía extrema, ${sequia.resumen.sequia} en sequía moderada o severa, ${sequia.resumen.normal} con lluvia normal y ${sequia.resumen.lluvia} con más lluvia de la habitual` : null,
    pronostico: puntos.length ? `Mapa de Colombia con ${puntos.length} municipios: en ${capas.pronostico.filter((p) => p.tipo === "baja").length} bajaría al menos un cultivo` : null,
  };
  /* Lo que se escribe manda: mientras no coincida con un municipio, no se señala ninguno. */
  const elegido = texto.trim() ? busqueda.elegido : tocado ?? lugares.find((p) => p.id === PILOTO.municipio) ?? null;
  const enVista = elegido && (capas[vista].find((p) => p.id === elegido.id) ?? null);
  const tocar = (p) => { setTocado(p); setTexto(""); };

  return (
    <>
      <Maqueta puntos={capas[vista]} etiqueta={etiquetas[vista] ?? "Maqueta del relieve de Colombia"} elegido={enVista} onElegir={tocar}>
        {consulta.datos && <Buscador texto={texto} onTexto={setTexto} elegido={elegido} opciones={busqueda.opciones} total={busqueda.total} sequia={capas.sequia} pronostico={capas.pronostico} anio={anio} />}
      </Maqueta>
      <div className="hero-panel">
        <Tabs grupo="mapa" etiqueta="Qué muestra la maqueta" opciones={VISTAS} activa={vista} onCambio={setVista} />
        <Panel grupo="mapa" id="sequia" activa={vista}>{vista === "sequia" && <Sequia consulta={consulta} />}</Panel>
        <Panel grupo="mapa" id="pronostico" activa={vista}>{vista === "pronostico" && <Pronostico consulta={consulta} puntos={capas.pronostico} nota={nota} />}</Panel>
      </div>
    </>
  );
}
