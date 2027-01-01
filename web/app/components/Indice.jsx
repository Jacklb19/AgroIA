"use client";
import { useEffect, useRef, useState } from "react";
import { useQuieto } from "./secuencia";

const abrir = (id) => { const parte = document.getElementById(id); if (parte.matches("details")) parte.open = true; };

/* Índice de una página larga: la acompaña al bajar y marca en qué parte va. `partes` es [[id, nombre]], en el orden de la página. */
export default function Indice({ partes }) {
  const fila = useRef(null), quieto = useQuieto();
  const [actual, setActual] = useState(null);

  useEffect(() => {
    let pendiente = 0;
    const mirar = () => {
      pendiente = 0;
      const alFinal = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      const pasadas = alFinal ? partes : partes.filter(([id]) => document.getElementById(id).getBoundingClientRect().top < window.innerHeight * 0.4);
      setActual(pasadas.at(-1)?.[0] ?? null);
    };
    const pedir = () => { pendiente ||= requestAnimationFrame(mirar); };
    pedir();
    window.addEventListener("scroll", pedir, { passive: true });
    return () => { cancelAnimationFrame(pendiente); window.removeEventListener("scroll", pedir); };
  }, [partes]);
  /* En el teléfono no caben todas: la fila se corre para que se vea la parte en que va. */
  useEffect(() => {
    const suya = fila.current.querySelector("[aria-current]");
    fila.current.scrollTo({ left: suya ? suya.offsetLeft - (fila.current.clientWidth - suya.offsetWidth) / 2 : 0, behavior: quieto ? "instant" : "smooth" });
  }, [actual]);

  return (
    <nav className="indice" aria-label="En esta página">
      <div ref={fila}>
        {partes.map(([id, nombre]) => <a key={id} href={`#${id}`} className="chip" aria-current={id === actual ? "true" : undefined} onClick={() => abrir(id)}>{nombre}</a>)}
      </div>
    </nav>
  );
}
