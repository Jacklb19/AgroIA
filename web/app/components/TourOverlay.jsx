"use client";
import { useEffect, useRef, useState } from "react";

const PAD = 10;                                          // lo que el resalte deja alrededor de cada elemento
const MENU = 88;                                         // lo que tapa el menú fijo: scroll-padding-top de estilos/base.css
const entre = (min, v, max) => Math.max(min, Math.min(v, max));
/* En un teléfono acostado el globo es una franja baja (estilos/paginas.css), va más cerca y solo se resalta lo principal. */
const acostado = () => matchMedia("(max-width: 900px) and (max-height: 480px)").matches;

/* Dónde va el globo, según lo que mide, respecto al elemento resaltado: siempre dentro de la pantalla. */
function posicion({ rect, ancho, alto }, placement) {
  const { innerWidth: w, innerHeight: h } = window;
  const lado = w <= 900 ? (rect.top > h / 2 ? "top" : "bottom") : placement;
  const borde = acostado() ? 8 : 16, lejos = PAD + (acostado() ? 8 : 22);
  if (lado === "right" || lado === "left") {
    const top = entre(borde, rect.top + rect.height / 2 - alto / 2, h - alto - borde);
    return lado === "right" ? { top, left: rect.right + lejos } : { top, right: w - rect.left + lejos };
  }
  const left = entre(borde, rect.left, w - ancho - borde);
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
    let el;
    const medir = () => setMedidas({ rect: el.getBoundingClientRect(), ancho: globo.current.offsetWidth, alto: globo.current.offsetHeight });
    const colocar = () => {
      const todo = refs[current.refKey].current;
      el = (acostado() && todo.querySelector("[data-principal]")) || todo;
      /* En el teléfono se alinea por arriba, para que el globo quepa debajo. También si no cabe en la pantalla: arriba está lo principal. */
      el.scrollIntoView({ block: window.innerWidth <= 900 || el.offsetHeight > window.innerHeight - MENU ? "start" : "center" });
      medir();
    };
    colocar();
    window.addEventListener("resize", colocar);     // también al girar el teléfono
    window.addEventListener("scroll", medir, true);
    return () => {
      window.removeEventListener("resize", colocar);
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
