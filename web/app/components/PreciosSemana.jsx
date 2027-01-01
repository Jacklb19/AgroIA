"use client";
import { useRef } from "react";
import Link from "next/link";
import { fechaDe } from "./lecturas";
import { Boletin, Cambio, EnlaceSerie } from "./precios";
import { useAvance, useQuieto, useSecuencia } from "./secuencia";
import useConsulta from "./useConsulta";
import { cop } from "@/lib/format";

const VISIBLES = 4, CUADROS = 46;     // los fotogramas de la mazorca (arte/mazorca/fotogramas.py): el 0 es abierta y el último, cerrada

/* Un producto que cambia en todo el país llenaría la lista: de cada uno queda el mercado donde más cambió. */
const unoPorProducto = (cambios) => cambios.filter((c, i) => cambios.findIndex((x) => x.producto.nombre === c.producto.nombre) === i).slice(0, VISIBLES);

function Filas({ titulo, vacio, cambios }) {
  return (
    <>
      <h3>{titulo}</h3>
      {!cambios.length && <p>{vacio}</p>}
      <ol className="precios-filas">
        {cambios.map((c) => (
          <li key={`${c.producto.nombre}-${c.mercado.nombre}`} className="ficha">
            <span><strong><EnlaceSerie {...c} /></strong><small>{c.mercado.nombre}</small></span>
            <span><strong><Cambio cambio={c} /></strong><small>de {cop(c.anterior)} a {cop(c.precio)} por kilo</small></span>
          </li>
        ))}
      </ol>
    </>
  );
}

/* La mazorca baja por la lista y se abre con la página; en el teléfono se abre mientras cruza la pantalla. La imagen fija es para
   quien pidió menos movimiento. */
function Mazorca({ bloque }) {
  const caja = useRef(null), lienzo = useRef(null), quieto = useQuieto();
  const ir = useSecuencia(lienzo, { ruta: "/mazorca", total: CUADROS, fijo: quieto });
  useAvance(bloque, (avance) => ir((1 - avance) * (CUADROS - 1)), quieto, caja);
  return <div ref={caja} className="mazorca" aria-hidden="true">{quieto !== false && <img src="/mazorca/000.webp" alt="" width="600" height="900" loading="lazy" className="maqueta-base" />}<canvas ref={lienzo} /></div>;
}

/* Lo que más cambió de precio en la última semana, en Inicio. Es un complemento: si no hay precios o fallan, no aparece. */
export default function PreciosSemana() {
  const bloque = useRef(null);
  const { informe, actualizacion } = useConsulta("/api/precios/informe").datos ?? {};
  const { subidas = [], bajadas = [] } = informe?.semana ?? {};
  if (!subidas.length && !bajadas.length) return null;
  return (
    <section ref={bloque} className="precios-semana" aria-labelledby="precios-semana">
      <div className="marco">
        <h2 id="precios-semana"><span>Los precios</span> <span>de la semana</span></h2>
        <Mazorca bloque={bloque} />
        <div className="precios-intro">
          <Boletin actualizacion={actualizacion} />
          <p>
            Precio por kilo en las centrales mayoristas, entre los mercados que reportaron el {fechaDe(informe.fecha)}. No es el que recibe quien produce. De cada producto sale el mercado donde más cambió. Fuente: SIPSA, DANE.
          </p>
          <Link href="/precios" className="boton">Ver todos los precios</Link>
        </div>
        <div className="precios-lista">
          <Filas titulo="Subieron" vacio="Ningún precio subió." cambios={unoPorProducto(subidas)} />
          <Filas titulo="Bajaron" vacio="Ningún precio bajó." cambios={unoPorProducto(bajadas)} />
        </div>
      </div>
    </section>
  );
}
