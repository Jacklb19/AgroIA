"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PILOTO } from "./contenido";
import { Icon } from "./icons";
import { mesDe, plural } from "./lecturas";
import { marcar, nombreDeCuadro, useQuieto, useSecuencia } from "./secuencia";
import { Panel, Tabs } from "./Tabs";
import Termino from "./Termino";
import { Estado } from "./ui";
import { fmtNum, signed } from "@/lib/format";
import { TIPOS, proyectar, ubicar } from "@/lib/maqueta";
import { CAMBIO_ESTABLE_PCT } from "@/lib/modelo";
import giro from "@/public/relieve/giro.json";     // lo escribe arte/relieve/empacar.py

const VISTAS = [{ id: "sequia", label: "Sequía", icon: Icon.drop }, { id: "pronostico", label: "Pronóstico", icon: Icon.trend }];
const NIVELES = [["extrema", "Sequía extrema"], ["sequia", "Moderada o severa"], ["normal", "Normal"], ["lluvia", "Más lluvia"]];
const TENDENCIAS = [["sube", "Sube"], ["estable", "Estable"], ["baja", "Baja"]];
const EN_PALABRAS = { extrema: "sequía extrema", sequia: "sequía moderada o severa", normal: "lluvia normal", lluvia: "más lluvia de la habitual" };

const RUTA = "/relieve/giro", CUADROS = giro.m.length, CENTRO = (CUADROS - 1) / 2;
const lugar = (p) => `${p.municipio}, ${p.departamento}`;
const llano = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/* El relieve de Colombia con un punto por municipio. Gira al arrastrarlo o con el control deslizante; quieto si la persona
   pidió menos movimiento. */
function Maqueta({ puntos, etiqueta, elegido, onElegir }) {
  const lienzo = useRef(null), rotulo = useRef(null), control = useRef(null);
  const giroActual = useRef({ meta: CENTRO, va: CENTRO, tomado: false, desde: null, aparece: 0, reloj: 0 });
  const quieto = useQuieto();
  const [cerca, setCerca] = useState(null);
  const [pausa, setPausa] = useState(false);

  const colocados = useMemo(() => puntos.map((p) => ({ p, xyz: ubicar(p, giro) })).sort((a, b) => Boolean(TIPOS[b.p.tipo].fondo) - Boolean(TIPOS[a.p.tipo].fondo)), [puntos]);
  const senalado = cerca ?? elegido;
  const enPantalla = useRef([]);

  const ir = useSecuencia(lienzo, {
    ruta: RUTA, total: CUADROS, m: giro.m,
    pintar(ctx, m, caja) {
      const talla = caja.escala * Math.min(1.2, Math.max(0.72, caja.ancho / caja.escala / 820));
      /* Los puntos aparecen de norte a sur la primera vez. */
      const hasta = 9 - giroActual.current.aparece * 19;
      enPantalla.current = [];
      let marca = null;
      for (const { p, xyz } of colocados) {
        if (xyz[1] < hasta) continue;
        const [u, v] = proyectar(m, xyz);
        const x = caja.x + u * caja.ancho, y = caja.y + v * caja.alto;
        enPantalla.current.push([x / caja.escala, y / caja.escala, p]);
        if (senalado && lugar(p) === lugar(senalado)) marca = [x, y, p];
        marcar(ctx, p.tipo, x, y, TIPOS[p.tipo].r * talla);
      }
      rotulo.current.hidden = !marca;
      if (!marca) return;
      const [x, y, p] = marca;
      ctx.beginPath();
      ctx.arc(x, y, 9 * talla, 0, 2 * Math.PI);
      ctx.lineWidth = 2.5 * caja.escala;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      marcar(ctx, p.tipo, x, y, 5 * talla);
      const { clientWidth: ancho } = lienzo.current, { offsetWidth: w } = rotulo.current;
      const izquierda = Math.min(x / caja.escala + 16, ancho - w - 8);
      rotulo.current.style.transform = `translate(${Math.round(izquierda)}px, ${Math.round(y / caja.escala - 54)}px)`;
    },
  });

  /* Una sola animación para la aparición, el vaivén y la inercia; descansa cuando la maqueta no se ve. */
  useEffect(() => {
    const g = giroActual.current;
    if (quieto) { g.aparece = 1; ir(g.va); return; }
    let cuadro = 0, visible = false, antes = 0;
    const paso = (ahora) => {
      const dt = Math.min(50, ahora - (antes || ahora));
      antes = ahora;
      if (puntos.length) g.aparece = Math.min(1, g.aparece + dt / 1500);
      if (!g.tomado) { g.reloj += dt; g.meta = CENTRO + Math.sin(g.reloj / 5200) * CENTRO * 0.55; }
      g.va += (g.meta - g.va) * Math.min(1, dt / 130);
      ir(g.va);
      if (control.current && document.activeElement !== control.current) control.current.value = Math.round(g.va);
      if (visible) cuadro = requestAnimationFrame(paso);
    };
    const mira = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(cuadro);
      visible = e.isIntersecting;
      antes = 0;
      if (visible) cuadro = requestAnimationFrame(paso);
    });
    mira.observe(lienzo.current);
    return () => { visible = false; cancelAnimationFrame(cuadro); mira.disconnect(); };
  }, [quieto, puntos.length, ir]);

  const girarA = (cuadro) => {
    const g = giroActual.current;
    g.tomado = true;
    setPausa(true);
    g.meta = Math.min(CUADROS - 1, Math.max(0, cuadro));
    if (quieto) { g.va = g.meta; ir(g.va); }
  };
  const pausar = () => {
    const g = giroActual.current;
    g.tomado = !pausa;
    if (pausa) g.reloj = Math.asin(Math.max(-1, Math.min(1, (g.va - CENTRO) / (CENTRO * 0.55)))) * 5200;
    setPausa(!pausa);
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
          {senalado && <><strong>{lugar(senalado)}</strong> {senalado.detalle}</>}
        </p>
      </div>
      <div className="maqueta-giro">
        <label>
          Gira la maqueta
          <input ref={control} type="range" min="0" max={CUADROS - 1} defaultValue={Math.round(CENTRO)} onChange={(e) => girarA(Number(e.target.value))} />
        </label>
        {!quieto && <button type="button" onClick={pausar}>{pausa ? "Seguir girando" : "Pausar"}</button>}
      </div>
    </div>
  );
}

/* Busca un municipio y dice cómo está. Es lo mismo que muestra la maqueta, en palabras. */
function Buscador({ sequia, pronostico, anio, elegido, onElegir }) {
  const [texto, setTexto] = useState("");
  const nombres = useMemo(() => new Map([...pronostico, ...sequia].map((p) => [llano(lugar(p)), p])), [sequia, pronostico]);
  const buscar = (valor) => {
    setTexto(valor);
    const p = nombres.get(llano(valor));
    if (p) onElegir(p);
  };
  const de = (lista) => elegido && lista.find((p) => lugar(p) === lugar(elegido));
  const lluvia = de(sequia), cosecha = de(pronostico);
  const sinCoincidencia = texto.trim().length > 2 && ![...nombres.keys()].some((n) => n.includes(llano(texto)));
  return (
    <div className="buscar-municipio">
      <label htmlFor="buscar-municipio">Busca tu municipio</label>
      <input id="buscar-municipio" list="municipios-maqueta" value={texto} placeholder="Por ejemplo, Saldaña" autoComplete="off" onChange={(e) => buscar(e.target.value)} />
      <datalist id="municipios-maqueta">{[...nombres.values()].map((p) => <option key={lugar(p)} value={lugar(p)} />)}</datalist>
      <p role="status">
        {sinCoincidencia ? "No hay un municipio con ese nombre en los datos." : elegido && (
          <>
            <strong>{lugar(elegido)}.</strong>{" "}
            {lluvia && `Tiene ${EN_PALABRAS[lluvia.nivel]} (SPI-3 de ${signed(lluvia.spi_3, 2)}). `}
            {cosecha ? `En sus cultivos se espera un cambio mediano de ${signed(cosecha.cambio)} % en ${anio}. ` : "No tiene pronóstico de cosecha. "}
            {cosecha?.id && <Link href={`/prediccion?municipio=${cosecha.id}`}>Ver sus pronósticos</Link>}
          </>
        )}
      </p>
    </div>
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
        Lluvia de los últimos tres meses frente a la habitual (<Termino id="spi">SPI-3</Termino>). Es lluvia observada, no un pronóstico.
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

function Pronostico({ consulta, nota }) {
  const { anio, resumen } = consulta.datos ?? {};
  const pct = (k) => Math.round((resumen[k] / resumen.total) * 100);
  return (
    <>
      <h2>Pronóstico de cosecha {anio}</h2>
      <p>Cambio mediano de los cultivos de cada municipio frente al último rendimiento que aceptó el modelo. {nota}</p>
      {!resumen?.total ? <SinMapa consulta={consulta} vacio="Todavía no hay pronósticos cargados para dibujar el mapa." /> : (
        <>
          <Leyenda tipos={TENDENCIAS} resumen={resumen} />
          <p>
            {pct("estable") >= 60
              ? `${resumen.estable === resumen.total ? "En todos los municipios" : `En el ${pct("estable")} % de los municipios`} el cambio mediano es pequeño (hasta ±${CAMBIO_ESTABLE_PCT} %).`
              : `El cambio mediano es al alza en el ${pct("sube")} % de los municipios y a la baja en el ${pct("baja")} %.`}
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
  const { anio, resumen, puntos = NINGUNO, sequia } = consulta.datos ?? {};

  const capas = useMemo(() => ({
    sequia: (sequia?.puntos ?? NINGUNO).map((p) => ({ ...p, tipo: p.nivel, detalle: `SPI-3 de ${signed(p.spi_3, 2)}` })),
    pronostico: puntos.map((p) => ({ ...p, tipo: p.tendencia, detalle: p.cambio == null ? "" : `cambio esperado ${signed(p.cambio)} %` })),
  }), [sequia, puntos]);
  const etiquetas = {
    sequia: sequia ? `Mapa de Colombia con la lluvia de ${sequia.resumen.total} municipios en ${mesDe(sequia.anio, sequia.mes)}: ${sequia.resumen.extrema} en sequía extrema, ${sequia.resumen.sequia} en sequía moderada o severa, ${sequia.resumen.normal} con lluvia normal y ${sequia.resumen.lluvia} con más lluvia de la habitual` : null,
    pronostico: resumen?.total ? `Mapa de Colombia con ${resumen.total} municipios: el rendimiento esperado sube en ${resumen.sube}, se mantiene en ${resumen.estable} y baja en ${resumen.baja}` : null,
  };
  const elegido = tocado ?? capas.sequia.find((p) => p.id === PILOTO.municipio) ?? null;
  const enVista = elegido && (capas[vista].find((p) => lugar(p) === lugar(elegido)) ?? null);

  return (
    <>
      <Maqueta puntos={capas[vista]} etiqueta={etiquetas[vista] ?? "Maqueta del relieve de Colombia"} elegido={enVista} onElegir={setTocado} />
      <div className="hero-panel">
        <Tabs grupo="mapa" etiqueta="Qué muestra la maqueta" opciones={VISTAS} activa={vista} onCambio={setVista} />
        <Panel grupo="mapa" id="sequia" activa={vista}>{vista === "sequia" && <Sequia consulta={consulta} />}</Panel>
        <Panel grupo="mapa" id="pronostico" activa={vista}>{vista === "pronostico" && <Pronostico consulta={consulta} nota={nota} />}</Panel>
      </div>
      {consulta.datos && <Buscador sequia={capas.sequia} pronostico={capas.pronostico} anio={anio} elegido={elegido} onElegir={setTocado} />}
    </>
  );
}
