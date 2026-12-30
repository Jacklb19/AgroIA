"use client";
import Link from "next/link";
import { Icon } from "./icons";
import { diaCorto, fechaDe, numero } from "./lecturas";
import { cop } from "@/lib/format";

/* Piezas comunes de las páginas de precios de cada día. */

export const rutaSerie = (producto, mercado) => `/precios/serie?${new URLSearchParams({ producto, mercado })}`;

/* Enlace a la serie de un producto en un mercado. Un informe viejo puede nombrar uno que ya no está: ahí queda el texto. */
export function EnlaceSerie({ producto, mercado, children = producto.nombre }) {
  if (producto.id == null || mercado.id == null) return children;
  return <Link href={rutaSerie(producto.id, mercado.id)} className="enlace-serie">{children}</Link>;
}

/* Cuánto cambió un precio. Subir no es bueno ni malo, depende de si se compra o se vende: por eso no lleva color. */
export function Cambio({ cambio, conFecha = false }) {
  if (!cambio) return <span className="muted">Sin dato</span>;
  const { pct, fecha } = cambio;
  return (
    <>
      <span className="cambio">
        {pct === 0 ? "Igual" : (
          <><span aria-hidden="true">{pct > 0 ? "▲" : "▼"}</span> <span className="solo-lector">{pct > 0 ? "Subió" : "Bajó"} </span>{numero(Math.abs(pct))} %</>
        )}
      </span>
      {conFecha && <small>desde el {diaCorto(fecha)}</small>}
    </>
  );
}

export const rangoDelDia = ({ minimo, maximo }) => (minimo == null || maximo == null || minimo === maximo ? null : `entre ${cop(minimo)} y ${cop(maximo)}`);

/* De cuándo son los precios; si el boletín está atrasado, también qué hacer. */
export function Boletin({ actualizacion }) {
  if (!actualizacion?.atrasado) return null;
  return (
    <p className="notice-bar info">
      <Icon.alert size={16} />
      <span>El último boletín cargado es del {fechaDe(actualizacion.fecha)} y ya pasaron {actualizacion.dias_habiles} días hábiles. Confirma el precio antes de decidir.</span>
    </p>
  );
}
