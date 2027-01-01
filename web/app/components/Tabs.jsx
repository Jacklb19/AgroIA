"use client";
import * as Radix from "@radix-ui/react-tabs";

/* Pestañas de Radix: se recorren con las flechas, Inicio y Fin, y solo se arma el panel que se ve.
     <Pestanas activa={id} onCambio={fn}><Tabs etiqueta="…" opciones={[{ id, label, icon }]} /><Panel id="…">…</Panel></Pestanas> */
export function Pestanas({ activa, onCambio, ...resto }) {
  return <Radix.Root value={activa} onValueChange={onCambio} {...resto} />;
}

export function Tabs({ etiqueta, opciones }) {
  return (
    <Radix.List className="tabs" aria-label={etiqueta}>
      {opciones.map((o) => <Radix.Trigger key={o.id} value={o.id} className="tab"><o.icon size={16} /> {o.label}</Radix.Trigger>)}
    </Radix.List>
  );
}

export function Panel({ id, children }) {
  return <Radix.Content value={id}>{children}</Radix.Content>;
}
