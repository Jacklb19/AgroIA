"use client";
import { Barra } from "../Barra";
import { tHa } from "@/lib/format";

/* Una barra por fila. `items` es [{ l: nombre, v: valor }]. */
export default function HBars({ items }) {
  const mayor = Math.max(...items.map((i) => i.v), 0.001);
  return (
    <div className="hbars">
      {items.map(({ l, v }, i) => (
        <div key={l} className="hbar">
          <span className="hbar-lbl" title={l}>{l}</span>
          <Barra parte={v / mayor} turno={i} />
          <span className="hbar-val">{tHa(v)}</span>
        </div>
      ))}
    </div>
  );
}
