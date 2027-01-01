"use client";
import { useEffect, useRef, useState } from "react";
import { useQuieto } from "./secuencia";
import { nombreDe } from "@/lib/buscar";
import { lugarDelRotulo } from "@/lib/mapa3d";

/* Por qué no se ve en 3D. */
const SIN_MAPA = {
  "sin-3d": "Este navegador no puede dibujar el mapa en 3D. La lista de departamentos sí funciona.",
  "sin-red": "No pudimos cargar el mapa en 3D. La lista de departamentos sí funciona.",
};

/* Si el equipo no puede dibujar en 3D, no se descarga nada de eso. */
function puedeDibujar() {
  const prueba = document.createElement("canvas").getContext("webgl2");
  prueba?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(prueba);
}

/* Si la imagen falló antes de que arrancara el código, `onError` ya no avisa: se mira al montarla. */
const sinSigno = (img) => { if (img?.complete && !img.naturalWidth) img.hidden = true; };

/* El mapa 3D de Colombia con un punto por municipio. Se gira arrastrando; al tocar un departamento, `onDepartamento(codigo)`; con uno
   elegido, tocar un punto suyo llama a `onMunicipio(punto)`. `rotuloDe(codigo)` da el nombre y una línea para cuando el cursor pasa.
   Mientras carga, o si no se puede ver en 3D, queda una imagen del mismo mapa. `mapa` es mapa.json y `mando` recibe girar(grados),
   alFrente(), que lo deja como al comienzo, y adelantar(codigo), que va pidiendo el detalle de un departamento. `onAsomar(codigo)` avisa
   que el cursor está sobre uno y `alGirar(grados)`, hacia dónde queda el norte. */
export default function Mapa3D({ mapa, puntos, departamento, municipio, etiqueta, pausa, rotuloDe, onDepartamento, onMunicipio, onAsomar, alGirar, mando }) {
  const escena = useRef(null), lienzo = useRef(null), rotulo = useRef(null), motor = useRef(null);
  const quieto = useQuieto();
  const [estado, setEstado] = useState("cargando");        // cargando, listo o por qué no hay mapa
  const [bajo, setBajo] = useState(null);                  // departamento o municipio bajo el cursor
  const vivo = useRef({});
  vivo.current = { ...vivo.current, puntos, departamento, municipio, bajo, alGirar };
  const sobre = vivo.current.sobre ??= { desde: null, raton: null, mirando: 0 };
  /* La imagen de lo que se pide ver. Con el 3D listo ya no cambia: se desvanece. */
  const cartel = useRef(null);
  if (estado !== "listo") cartel.current = departamento ?? "pais";

  /* El rótulo sigue al municipio señalado o, sobre un departamento, al cursor. */
  const seguir = (lugarDe, rumbo) => {
    const { bajo: b, municipio: m, departamento: d, huecos } = vivo.current, lugar = b?.codigo ? sobre.raton : lugarDe(b?.id ?? m), r = rotulo.current;
    vivo.current.alGirar(rumbo);
    if (!lugar || !r) return;
    /* Con un departamento elegido, a los lados están sus productos: el rótulo no sale del hueco que dejan. En pleno vuelo el punto puede
       venir de afuera. */
    const suyo = huecos.departamento, todo = { x: 8, y: 8, ancho: lienzo.current.clientWidth - 16, alto: lienzo.current.clientHeight - 16 };
    const dentro = d && lugar[0] >= suyo.x && lugar[0] <= suyo.x + suyo.ancho;
    const [izquierda, arriba] = lugarDelRotulo(lugar, { ancho: r.offsetWidth, alto: r.offsetHeight }, dentro ? suyo : todo);
    r.style.visibility = "visible";
    r.style.transform = `translate(${izquierda}px, ${arriba}px)`;
  };

  useEffect(() => {
    if (quieto === null) return;
    if (!puedeDibujar()) return setEstado("sin-3d");
    setEstado("cargando");
    let cerrado = false, medir, mira;
    (async () => {
      const { crearMapa } = await import("./escena3d");
      if (cerrado) return;
      const m = await crearMapa(lienzo.current, { mapa, quieto, fondo: getComputedStyle(escena.current).getPropertyValue("--campo-claro"), alDibujar: seguir });
      if (cerrado) return m.cerrar();
      motor.current = m;
      const acomodar = () => {
        const caja = escena.current.getBoundingClientRect();
        const hueco = (cual) => { const r = escena.current.querySelector(`[data-hueco=${cual}]`).getBoundingClientRect(); return { x: r.left - caja.left, y: r.top - caja.top, ancho: r.width, alto: r.height }; };
        vivo.current.huecos = { pais: hueco("pais"), departamento: hueco("departamento") };
        m.acomodar(vivo.current.huecos);
      };
      acomodar();
      if (vivo.current.departamento) await m.elegir(vivo.current.departamento, true);
      if (cerrado) return;
      medir = new ResizeObserver(acomodar);
      medir.observe(escena.current);
      mira = new IntersectionObserver(([e]) => m.ver(e.isIntersecting));
      mira.observe(escena.current);
      setEstado("listo");
    })().catch(() => { if (!cerrado) setEstado("sin-red"); });
    return () => { cerrado = true; medir?.disconnect(); mira?.disconnect(); motor.current?.cerrar(); motor.current = null; };
  }, [quieto]);

  useEffect(() => { if (estado === "listo") motor.current?.municipios(puntos); }, [puntos, estado]);
  useEffect(() => { if (estado === "listo") { setBajo(null); motor.current?.elegir(departamento); } }, [departamento, estado]);
  useEffect(() => { motor.current?.mecer(!pausa); }, [pausa, estado]);
  useEffect(() => { motor.current?.marcar(bajo?.id ?? municipio); }, [municipio, bajo, puntos, estado]);
  useEffect(() => { mando.current = { girar: (grados) => motor.current?.girar(grados, 0), alFrente: () => motor.current?.alFrente(), adelantar: (codigo) => motor.current?.adelantar(codigo) }; }, []);
  useEffect(() => { if (bajo?.codigo) onAsomar(bajo.codigo); }, [bajo]);

  const lugar = (e) => { const { left, top } = lienzo.current.getBoundingClientRect(); return [e.clientX - left, e.clientY - top]; };
  const masCerca = ([x, y], radio) => { const id = motor.current.cerca(x, y, radio); return puntos.find((p) => p.id === id); };
  const senalar = (e) => {
    if (sobre.mirando) return;
    sobre.mirando = requestAnimationFrame(() => {
      sobre.mirando = 0;
      if (!motor.current) return;
      sobre.raton = lugar(e);
      const punto = masCerca(sobre.raton, 16);
      const codigo = motor.current.mirar(...sobre.raton);
      const nuevo = punto ?? (codigo && codigo !== vivo.current.departamento ? { codigo } : null);
      setBajo((antes) => (antes?.id === nuevo?.id && antes?.codigo === nuevo?.codigo ? antes : nuevo));
      if (nuevo?.codigo) motor.current.redibujar();
    });
  };
  const mover = (e) => {
    const { desde } = sobre;
    if (!desde) return void (e.pointerType === "mouse" && senalar(e));
    const dx = e.clientX - desde.x, dy = e.clientY - desde.y;
    if (Math.hypot(dx, dy) > 5) desde.arrastra = true;
    if (!desde.arrastra) return;
    motor.current?.girar((e.clientX - desde.px) * 0.28, e.pointerType === "mouse" ? (e.clientY - desde.py) * 0.16 : 0);
    Object.assign(desde, { px: e.clientX, py: e.clientY });
  };
  const soltar = (e) => {
    const { desde } = sobre;
    sobre.desde = null;
    if (!desde || desde.arrastra || !motor.current) return;
    const donde = lugar(e), punto = masCerca(donde, e.pointerType === "mouse" ? 16 : 26);
    if (punto) return onMunicipio(punto);
    const codigo = motor.current.mirar(...donde);
    if (e.pointerType !== "mouse") motor.current.mirar();
    if (codigo && codigo !== departamento) onDepartamento(codigo);
  };
  const salir = () => { cancelAnimationFrame(sobre.mirando); sobre.mirando = 0; motor.current?.mirar(); setBajo(null); };

  const marcado = puntos.find((p) => p.id === municipio);
  const dice = bajo?.codigo ? rotuloDe(bajo.codigo) : bajo ? [nombreDe(bajo), bajo.detalle] : marcado && [nombreDe(marcado), marcado.detalle];
  return (
    <div ref={escena} className="mapa3d" data-estado={estado}>
      {["pais", "departamento"].map((cual) => (
        <div key={cual} data-hueco={cual}>{(cartel.current === "pais") === (cual === "pais") && <img key={cartel.current} src={`/mapa3d/portadas/${cartel.current}.webp`} alt="" fetchPriority="high" ref={sinSigno} onError={(e) => { e.currentTarget.hidden = true; }} />}</div>
      ))}
      <canvas ref={lienzo} id="mapa" role="img" aria-label={etiqueta} data-bajo={bajo ? "si" : undefined}
        onPointerDown={(e) => { if (e.button) return; sobre.desde = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); setBajo(null); }}
        onPointerMove={mover} onPointerUp={soltar} onPointerCancel={() => { sobre.desde = null; }} onPointerLeave={salir} />
      {dice && <p ref={rotulo} className="rotulo" aria-hidden="true"><strong>{dice[0]}</strong> {dice[1]}</p>}
      {SIN_MAPA[estado] && <p className="mapa3d-fallo" role="status">{SIN_MAPA[estado]}</p>}
    </div>
  );
}
