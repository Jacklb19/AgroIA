"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { animate, useInView } from "motion/react";
import { Barra } from "./Barra";
import { fechaDe } from "./lecturas";
import { Boletin, Cambio, EnlaceSerie, FotoProducto } from "./precios";
import { useQuieto, useSecuencia } from "./secuencia";
import { cop } from "@/lib/format";

const VISIBLES = 3, CUADROS = 46;     // los fotogramas de la mazorca (arte/mazorca/fotogramas.py): el 0 es abierta y el último, cerrada

/* Lo que más subió y lo que más bajó. Un producto que cambia en todo el país llenaría las dos listas: de cada uno queda solo el mercado donde
   más cambió, haya subido o bajado. */
function losQueMas(subidas, bajadas) {
  const todos = [...subidas, ...bajadas].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  const unicos = todos.filter((c, i) => todos.findIndex((x) => x.producto.nombre === c.producto.nombre) === i);
  return [unicos.filter((c) => c.pct > 0).slice(0, VISIBLES), unicos.filter((c) => c.pct < 0).slice(0, VISIBLES)];
}

/* `mayor` es el cambio más grande de las dos listas: todas las barras van a la misma escala. */
function Filas({ titulo, vacio, cambios, mayor, tono }) {
  return (
    <div className={`ficha ${tono}`} data-aparece>
      <h3>{titulo}</h3>
      {!cambios.length && <p>{vacio}</p>}
      <ol className="precios-filas">
        {cambios.map((c, i) => (
          <li key={`${c.producto.nombre}-${c.mercado.nombre}`}>
            <FotoProducto producto={c.producto} lado={64} />
            <span><strong><EnlaceSerie {...c} /></strong><small>{c.mercado.nombre}</small></span>
            <span><strong><Cambio cambio={c} /></strong><small>de {cop(c.anterior)} a {cop(c.precio)}</small></span>
            <Barra parte={Math.abs(c.pct) / mayor} color="var(--tema)" turno={i} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/* Una mazorca pequeña que se abre una vez, cuando su ficha entra en la pantalla. Con menos movimiento ya está abierta. */
function Mazorca() {
  const lienzo = useRef(null), quieto = useQuieto(), visible = useInView(lienzo, { once: true, amount: 0.5 });
  const ir = useSecuencia(lienzo, { ruta: "/mazorca", total: CUADROS, desde: 0, fijo: quieto });
  useEffect(() => {
    if (quieto !== false) return;
    ir(CUADROS - 1);
    if (!visible) return;
    const abrirse = animate(CUADROS - 1, 0, { duration: 2.2, delay: 0.25, ease: [0.45, 0, 0.15, 1], onUpdate: ir });
    return () => abrirse.stop();
  }, [visible, quieto]);
  return <div className="mazorca" aria-hidden="true">{quieto !== false && <img src="/mazorca/000.webp" alt="" width="440" height="660" loading="lazy" className="maqueta-base" />}<canvas ref={lienzo} /></div>;
}

/* Lo que más cambió de precio en la última semana, en Inicio. Es un complemento: si no hay precios o fallan, no aparece. */
export default function PreciosSemana({ consulta: { datos } }) {
  const { informe, actualizacion } = datos ?? {};
  const { subidas = [], bajadas = [] } = informe?.semana ?? {};
  if (!subidas.length && !bajadas.length) return null;
  const [suben, bajan] = losQueMas(subidas, bajadas), mayor = Math.max(...[...suben, ...bajan].map((c) => Math.abs(c.pct)));
  return (
    <section className="marco precios-semana" aria-labelledby="precios-semana">
      <div className="bento">
        <div className="ficha noche precios-intro">
          <h2 id="precios-semana"><span>Los precios</span> <span>de la semana</span></h2>
          <Boletin actualizacion={actualizacion} />
          <p>Precio por kilo en las centrales mayoristas que reportaron el {fechaDe(informe.fecha)} y cuánto cambió en una semana. No es el que recibe quien produce. De cada producto sale el mercado donde más cambió.</p>
          <p>Fuente: SIPSA, DANE.</p>
          <div className="precios-pie">
            <Link href="/precios" className="boton">Ver todos los precios</Link>
            <Mazorca />
          </div>
        </div>
        <Filas titulo="Subieron" vacio="Ningún precio subió." cambios={suben} mayor={mayor} tono="maiz" />
        <Filas titulo="Bajaron" vacio="Ningún precio bajó." cambios={bajan} mayor={mayor} tono="agua" />
      </div>
    </section>
  );
}
