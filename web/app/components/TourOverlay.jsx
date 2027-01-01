"use client";
import { useEffect, useRef, useState } from "react";

const PAD = 10, GAP = 22;
const MENU = 88;                                         // lo que tapa el menú fijo: scroll-padding-top de estilos/base.css
const entre = (min, v, max) => Math.max(min, Math.min(v, max));

/* Dónde va el globo, según lo que mide, respecto al elemento resaltado: siempre dentro de la pantalla. */
function posicion({ rect, ancho, alto }, placement) {
  const { innerWidth: w, innerHeight: h } = window;
  const lado = w < 900 ? (rect.top > h / 2 ? "top" : "bottom") : placement;
  if (lado === "right" || lado === "left") {
    const top = entre(16, rect.top + rect.height / 2 - alto / 2, h - alto - 16);
    return lado === "right" ? { top, left: rect.right + PAD + GAP } : { top, right: w - rect.left + PAD + GAP };
  }
  /* Si no cabe debajo tapa una parte de lo que explica: se pega a la derecha, porque la cifra va a la izquierda. */
  const cabe = lado === "top" || rect.bottom + PAD + GAP + alto + 16 <= h;
  const left = cabe ? entre(16, rect.left, w - ancho - 20) : w - ancho - 20;
  return lado === "top"
    ? { bottom: entre(16, h - rect.top + PAD + GAP, h - alto - 16), left }
    : { top: entre(16, rect.bottom + PAD + GAP, h - alto - 16), left };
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
    const el = refs[current.refKey].current;
    /* En el teléfono se alinea por arriba, para que el globo quepa debajo. También si no cabe en la pantalla: arriba está lo principal. */
    el.scrollIntoView({ block: window.innerWidth < 900 || el.offsetHeight > window.innerHeight - MENU ? "start" : "center" });
    const update = () => setMedidas({ rect: el.getBoundingClientRect(), ancho: globo.current.offsetWidth, alto: globo.current.offsetHeight });
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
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
