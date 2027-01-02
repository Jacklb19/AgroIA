"use client";
import { createContext, use, useId } from "react";
import * as Radix from "@radix-ui/react-tabs";
import { Pildora } from "./Segmentos";

const Activa = createContext(null);

/* Pestañas de Radix: se recorren con las flechas, Inicio y Fin, y solo se arma el panel que se ve. Con `fijo`, un panel queda armado aunque no
   se vea: así puede guardar su lugar.
     <Pestanas activa={id} onCambio={fn}><Tabs etiqueta="…" opciones={[{ id, label, icon }]} /><Panel id="…">…</Panel></Pestanas> */
export function Pestanas({ activa, onCambio, ...resto }) {
  return <Activa value={activa}><Radix.Root value={activa} onValueChange={onCambio} {...resto} /></Activa>;
}

export function Tabs({ etiqueta, opciones }) {
  const activa = use(Activa), grupo = useId();
  return (
    <Radix.List className="tabs" aria-label={etiqueta}>
      {opciones.map((o) => (
        <Radix.Trigger key={o.id} value={o.id} className="tab">
          {o.id === activa && <Pildora grupo={grupo} elegida={activa} />}
          <o.icon size={18} /> {o.label}
        </Radix.Trigger>
      ))}
    </Radix.List>
  );
}

export function Panel({ id, fijo, children }) {
  return <Radix.Content value={id} className="panel" forceMount={fijo || undefined}>{children}</Radix.Content>;
}
