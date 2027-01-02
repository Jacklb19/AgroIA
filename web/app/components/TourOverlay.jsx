"use client";
import { useEffect, useRef, useState } from "react";

const PAD = 10;                                          // lo que el resalte deja alrededor de cada elemento
const MENU = 88;                                         // lo que tapa el menú fijo: scroll-padding-top de estilos/base.css
const entre = (min, v, max) => Math.max(min, Math.min(v, max));
/* Lo que cabe en la pantalla. En una ventana baja, como un teléfono acostado, el globo es una franja (estilos/paginas.css) y va más cerca.
   Si es baja o angosta, no cabe al lado de lo que explica: va debajo o encima. */
function espacio() {
  const { innerWidth: w, innerHeight: h } = window, baja = matchMedia("(max-height: 540px)").matches;
  return { w, h, apilado: baja || w <= 900, borde: baja ? 8 : 16, lejos: PAD + (baja ? 8 : 22) };
}

/* Dónde va el globo, según lo que mide, respecto al elemento resaltado: siempre dentro de la pantalla. */
function posicion({ rect, ancho, alto }, placement) {
  const { w, h, apilado, borde, lejos } = espacio();
  const lado = apilado ? (rect.top > h / 2 ? "top" : "bottom") : placement;
  if (lado === "right" || lado === "left") {
    const top = entre(borde, rect.top + rect.height / 2 - alto / 2, h - alto - borde);
    return lado === "right" ? { top, left: rect.right + lejos } : { top, right: w - rect.left + lejos };
  }
  const left = entre(16, rect.left, w - ancho - 16);
  return lado === "top"
    ? { bottom: entre(borde, h - rect.top + lejos, h - alto - borde), left }
    : { top: entre(borde, rect.bottom + lejos, h - alto - borde), left };
}

/* Guía paso a paso: resalta cada elemento (refs) y lo explica en un globo. Es un <dialog> modal: el navegador retiene el
   foco dentro, lo cierra con Escape y al cerrar devuelve el foco a donde estaba. */
export default function TourOverlay({ steps, refs, onClose }) {
  const [step, setStep] = useState(0);
  const [medidas, setMedidas] = useState(null);
  const rect = medidas?.rect;
  const dialogo = useRef(null);
  const globo = useRef(null);
  const siguiente = useRef(null);
  const current = steps[step];
  const isLast = step === steps.length - 1;
  const cerrar = () => dialogo.current.close();

  useEffect(() => {
    dialogo.current.showModal();
    siguiente.current.focus();     // si no, el foco inicial cae en «Saltar»
  }, []);

  useEffect(() => {
    let el, ancho, alto;
    const medir = () => setMedidas({ rect: el.getBoundingClientRect(), ancho: globo.current.offsetWidth, alto: globo.current.offsetHeight });
    const colocar = () => {
      const { w, h, apilado, borde, lejos } = espacio(), todo = refs[current.refKey].current;
      [ancho, alto] = [w, h];
      /* Si lo que se explica y el globo no caben uno debajo del otro, se resalta solo lo principal. */
      const caben = MENU + todo.offsetHeight + lejos + globo.current.offsetHeight + borde <= h;
      el = (apilado && !caben && todo.querySelector("[data-principal]")) || todo;
      /* Se alinea por arriba para que el globo quepa debajo, o si no cabe en la pantalla: arriba está lo que importa. */
      el.scrollIntoView({ block: apilado || el.offsetHeight > h - MENU ? "start" : "center" });
      medir();
    };
    /* Al girar el teléfono o cambiar mucho el alto se coloca de nuevo. Un cambio pequeño es el navegador que esconde su barra: mover la
       página estorbaría. */
    const alCambiar = () => (window.innerWidth === ancho && Math.abs(window.innerHeight - alto) < 140 ? medir() : colocar());
    colocar();
    window.addEventListener("resize", alCambiar);
    window.addEventListener("scroll", medir, true);
    return () => {
      window.removeEventListener("resize", alCambiar);
      window.removeEventListener("scroll", medir, true);
    };
  }, [step]);

  return (
    <dialog ref={dialogo} className="tour" aria-modal="true" aria-labelledby="tour-titulo" onClose={onClose}
      onClick={(e) => e.target === dialogo.current && cerrar()}>
      {rect && (
        <div className="tour-spotlight" style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} />
      )}
      <div className="tour-tooltip" ref={globo} style={medidas ? posicion(medidas, current.placement) : undefined}>
        <div className="tour-dots" aria-hidden="true">
          {steps.map((s, i) => <i key={s.refKey} className={i === step ? "active" : i < step ? "done" : ""} />)}
        </div>
        <div aria-live="polite">
          <p className="tour-paso">Paso {step + 1} de {steps.length}</p>
          <h2 id="tour-titulo" className="tour-tt-title">{current.title}</h2>
          <p className="tour-tt-desc">{current.desc}</p>
        </div>
        <div className="tour-tt-actions">
          <button type="button" className="tour-skip" onClick={cerrar}>Saltar</button>
          {step > 0 && <button type="button" className="tour-prev" onClick={() => setStep(step - 1)}>Atrás</button>}
          <button type="button" className="tour-next" ref={siguiente} onClick={() => (isLast ? cerrar() : setStep(step + 1))}>
            {isLast ? "Entendido" : "Siguiente"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
