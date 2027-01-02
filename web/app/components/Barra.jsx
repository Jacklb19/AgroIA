"use client";
import { useEffect, useRef } from "react";
import { animate, motion, useInView, useReducedMotion } from "motion/react";

/* Barras, rangos y cifras que se animan al aparecer. Son el dibujo de una cifra que va escrita al lado: no se anuncian. */

const AL_VERSE = { once: true, amount: 0.4 };
const brillar = ({ target }) => { target.dataset.vista = "si"; };
const crece = (turno) => ({ type: "spring", stiffness: 70, damping: 18, delay: 0.1 + turno * 0.06 });
const CAMBIA = { type: "spring", stiffness: 120, damping: 22 };
const porciento = (v) => `${Math.max(0, Math.min(1, v)) * 100}%`;

/* Se llena de izquierda a derecha, con un brillo que la recorre una vez cuando se ve. `parte` va de 0 a 1, y con 0 no se dibuja nada; `color` es
   una propiedad o un color. */
export function Barra({ parte, color, turno = 0, clase = "" }) {
  return (
    <span className={`barra ${clase}`} style={{ "--color": color }} aria-hidden="true">
      {parte > 0 && <motion.span initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={AL_VERSE} onViewportEnter={brillar} animate={{ width: porciento(parte) }} transition={{ scaleX: crece(turno), width: CAMBIA }} />}
    </span>
  );
}

/* Sale del centro: hacia la izquierda si `parte` (de −1 a 1) es negativa y hacia la derecha si es positiva. */
export function BarraCentro({ parte, color, turno = 0 }) {
  return (
    <span className="barra barra-centro" style={{ "--color": color }} aria-hidden="true">
      {Boolean(parte) && <motion.span data-lado={parte < 0 ? "menos" : "mas"} style={{ width: porciento(Math.abs(parte) / 2) }} initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={AL_VERSE} onViewportEnter={brillar} transition={crece(turno)} />}
    </span>
  );
}

/* Un total repartido: `partes` es [[clave, cantidad, color]]. Cada parte crece después de la anterior. */
export function BarraPartes({ partes }) {
  return (
    <span className="barra-partes" aria-hidden="true">
      {partes.filter(([, n]) => n > 0).map(([clave, n, color], i) => (
        <motion.span key={clave} style={{ "--color": color }} initial={{ scaleX: 0, flexGrow: n }} whileInView={{ scaleX: 1 }} viewport={AL_VERSE} animate={{ flexGrow: n }} transition={{ scaleX: { duration: 0.5, delay: 0.1 + i * 0.22 }, flexGrow: CAMBIA }} />
      ))}
    </span>
  );
}

const JUNTAS = 0.16;       // parte del ancho que necesitan dos cifras para no pisarse

/* Un rango a escala, con sus dos extremos y el valor esperado. `formato` escribe cada valor. */
export function Rango({ low, mid, high, formato }) {
  const desde = Math.max(0, low * 0.8), largo = high * 1.08 - desde;
  const parte = (v) => (largo ? (v - desde) / largo : 0.5), en = (v) => porciento(parte(v));      // si todo vale cero no hay escala: va en el medio
  const aparte = Math.max(0, JUNTAS - (parte(high) - parte(low))) / 2;      // si el rango es angosto, sus cifras se separan
  /* Cada cifra va sobre su lugar, sin pasarse de los lados: `medio` es la mitad de lo que ocupa. */
  const sitio = (v, mas = 0) => { const medio = `${formato(v).length / 2}ch`; return { left: `clamp(${medio}, ${(parte(v) + mas) * 100}%, 100% - ${medio})` }; };
  return (
    <span className="rango" aria-hidden="true">
      <motion.i style={{ left: en(low), right: `calc(100% - ${en(high)})` }} initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={AL_VERSE} transition={crece(1)} />
      <b style={sitio(low, -aparte)}>{formato(low)}</b>
      <b style={sitio(high, aparte)}>{formato(high)}</b>
      <motion.span className="perilla" initial={{ left: en(low) }} whileInView={{ left: en(mid) }} viewport={AL_VERSE} transition={crece(3)} />
      <motion.b className="centro" style={sitio(mid)} initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={AL_VERSE} transition={{ duration: 0.5, delay: 0.5 }}>{formato(mid)}</motion.b>
    </span>
  );
}

/* Una cifra que cuenta hasta su valor cuando aparece y va de una a otra cuando cambia. `formato` recibe el número. */
export function Cifra({ valor, formato }) {
  const nodo = useRef(null), antes = useRef(null);
  const visible = useInView(nodo, { once: true }), quieto = useReducedMotion();
  useEffect(() => {
    if (valor == null || !visible) return;
    const desde = antes.current ?? 0, donde = nodo.current;      // al salir de la página, `nodo` queda vacío antes de que la cuenta pare
    const escribir = (v) => { donde.textContent = formato(v); };
    antes.current = valor;
    if (quieto || desde === valor) return escribir(valor);
    const cuenta = animate(desde, valor, { duration: 0.9, ease: [0.16, 1, 0.3, 1], onUpdate: escribir, onComplete: () => escribir(valor) });
    return () => cuenta.stop();
  }, [valor, visible, quieto]);
  return <span ref={nodo}>{formato(valor)}</span>;
}
