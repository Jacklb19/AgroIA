"use client";
import { useRef } from "react";

/* Pestañas que se recorren con las flechas, Inicio y Fin. Cada opción es { id, label, icon } y tiene su <Panel>. */
export function Tabs({ grupo, etiqueta, opciones, activa, onCambio }) {
  const botones = useRef({});
  const onKeyDown = (e) => {
    const i = opciones.findIndex((o) => botones.current[o.id] === e.target);     // `activa` puede llegar tarde si vive en la dirección
    const destino = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: opciones.length - 1 }[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    const { id } = opciones[(destino + opciones.length) % opciones.length];
    onCambio(id);
    botones.current[id].focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={etiqueta} onKeyDown={onKeyDown}>
      {opciones.map((o) => (
        <button key={o.id} type="button" role="tab" id={`${grupo}-${o.id}-tab`} aria-controls={`${grupo}-${o.id}`}
          aria-selected={o.id === activa} tabIndex={o.id === activa ? 0 : -1} className={`tab ${o.id === activa ? "active" : ""}`}
          ref={(el) => { botones.current[o.id] = el; }} onClick={() => onCambio(o.id)}>
          <o.icon size={15} /> {o.label}
        </button>
      ))}
    </div>
  );
}

export function Panel({ grupo, id, activa, children }) {
  return (
    <div role="tabpanel" id={`${grupo}-${id}`} aria-labelledby={`${grupo}-${id}-tab`} tabIndex={0} hidden={id !== activa}>
      {children}
    </div>
  );
}
