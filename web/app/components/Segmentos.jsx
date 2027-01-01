"use client";
import { useId } from "react";
import { motion } from "motion/react";

/* El fondo de la opción elegida: se desliza de una a otra dentro de su `grupo`. Solo se mueve cuando cambia la `elegida`; si lo que
   cambia de lugar es el grupo entero, va con él. */
export const Pildora = ({ grupo, elegida }) => <motion.span layoutId={grupo} layoutDependency={elegida} className="pildora" transition={{ type: "spring", stiffness: 480, damping: 38 }} />;

/* Dos o tres opciones a la vista, de las que se elige una. `opciones` es [[valor, nombre]]. */
export default function Segmentos({ etiqueta, valor, opciones, onCambio, clase = "" }) {
  const grupo = useId();
  return (
    <fieldset className={`segmentos ${clase}`}>
      <legend className="solo-lector">{etiqueta}</legend>
      {opciones.map(([v, nombre]) => (
        <label key={v} data-activo={v === valor || undefined}>
          <input type="radio" name={grupo} value={v} checked={v === valor} onChange={() => onCambio(v)} />
          {v === valor && <Pildora grupo={grupo} elegida={valor} />}
          <span>{nombre}</span>
        </label>
      ))}
    </fieldset>
  );
}
