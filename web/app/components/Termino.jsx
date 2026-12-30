"use client";
import { useEffect, useId, useRef, useState } from "react";
import { GLOSARIO } from "@/lib/glosario";

const MARGEN = 12, ESPERA_MS = 150;

/* Palabra técnica que se explica al pasar el cursor, enfocarla con el teclado o tocarla: <Termino id="rango">rango</Termino>.
   La nota va en la capa superior del navegador (popover) para que ninguna tabla la recorte, y el lector de pantalla la lee
   como descripción del botón aunque esté cerrada. */
export default function Termino({ id, children }) {
  const { termino, definicion } = GLOSARIO[id];
  const [abierto, setAbierto] = useState(false);
  const caja = useRef(null), boton = useRef(null), nota = useRef(null), cierre = useRef(0);
  const idNota = useId();

  useEffect(() => {
    if (!abierto) return;
    const ventana = nota.current;
    /* Debajo de la palabra o, si no cabe, encima; nunca fuera de la pantalla. */
    const colocar = () => {
      const r = boton.current.getBoundingClientRect(), { clientWidth: ancho, clientHeight: alto } = document.documentElement;
      const debajo = r.bottom + 6 + ventana.offsetHeight <= alto - MARGEN || r.top < ventana.offsetHeight + 6 + MARGEN;
      ventana.style.left = `${Math.max(MARGEN, Math.min(r.left, ancho - ventana.offsetWidth - MARGEN))}px`;
      ventana.style.top = `${debajo ? r.bottom + 6 : r.top - 6 - ventana.offsetHeight}px`;
    };
    const tecla = (e) => { if (e.key === "Escape") setAbierto(false); };
    const fuera = (e) => { if (!caja.current.contains(e.target)) setAbierto(false); };
    ventana.showPopover?.();
    colocar();
    document.addEventListener("keydown", tecla);
    document.addEventListener("pointerdown", fuera);
    window.addEventListener("scroll", colocar, { capture: true, passive: true });
    window.addEventListener("resize", colocar);
    return () => {
      document.removeEventListener("keydown", tecla);
      document.removeEventListener("pointerdown", fuera);
      window.removeEventListener("scroll", colocar, { capture: true });
      window.removeEventListener("resize", colocar);
      if (ventana.isConnected) ventana.hidePopover?.();
    };
  }, [abierto]);
  useEffect(() => () => clearTimeout(cierre.current), []);

  const abrir = () => { clearTimeout(cierre.current); setAbierto(true); };
  /* La espera deja llevar el cursor de la palabra a la nota. */
  const salir = () => {
    cierre.current = setTimeout(() => { if (document.activeElement !== boton.current) setAbierto(false); }, ESPERA_MS);
  };
  return (
    <span ref={caja} onMouseEnter={abrir} onMouseLeave={salir}>
      <button ref={boton} type="button" className="termino" aria-describedby={idNota} onClick={abrir} onFocus={abrir} onBlur={() => setAbierto(false)}>
        {children ?? termino}
      </button>
      <span ref={nota} id={idNota} role="tooltip" popover="manual" hidden={!abierto} className="termino-nota"><strong>{termino}</strong> {definicion}</span>
    </span>
  );
}
