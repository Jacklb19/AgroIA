"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "./icons";
import { diaCorto, fechaDe, numero } from "./lecturas";
import { miniDeProducto } from "@/lib/cultivos";
import { cop } from "@/lib/format";

/* Piezas comunes de las páginas de precios. */

const SECCIONES = [["/precios", "Productos", " en las centrales"], ["/precios/insumos", "Insumos", ", jornales y arriendos"]];

/* Cambia entre las dos listas de la sección Precios. En el teléfono los nombres van cortos, para que quepan en un renglón. */
export function SeccionesPrecios() {
  const actual = usePathname();
  return (
    <nav className="secciones" aria-label="Qué precios ver">
      {SECCIONES.map(([href, nombre, resto]) => (
        <Link key={href} href={href} aria-current={href === actual ? "page" : undefined}><span>{nombre}<span className="resto">{resto}</span></span></Link>
      ))}
    </nav>
  );
}

export const rutaSerie = (producto, mercado) => `/precios/serie?${new URLSearchParams({ producto, mercado })}`;

export const rutaInsumo = (insumo, departamento) => `/precios/insumos/serie?${new URLSearchParams({ insumo, ...(departamento && { departamento }) })}`;

/* Enlace a la serie de un producto en un mercado. Un informe viejo puede nombrar uno que ya no está: ahí queda el texto. */
export function EnlaceSerie({ producto, mercado, children = producto.nombre }) {
  if (producto.id == null || mercado.id == null) return children;
  return <Link href={rutaSerie(producto.id, mercado.id)} className="enlace-serie">{children}</Link>;
}

/* La foto de un producto, al lado de su nombre. */
export const FotoProducto = ({ producto, lado = 40, pronta }) => <img className="foto-producto" src={miniDeProducto(producto.nombre)} alt="" width={lado} height={lado} loading={pronta ? "eager" : "lazy"} />;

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
      {conFecha && <small>desde el <span className="junto">{diaCorto(fecha)}</span></small>}
    </>
  );
}

export const rangoDelDia = ({ minimo, maximo }) => (minimo == null || maximo == null || minimo === maximo ? null : `entre ${cop(minimo)} y ${cop(maximo)}`);

/* Una lista larga empieza por los primeros y un botón muestra los demás. Devuelve [los que se ven, el botón]. */
export function useRecortada(lista, visibles, cosas) {
  const [todos, setTodos] = useState(false);
  return [todos ? lista : lista.slice(0, visibles), lista.length > visibles && (
    <button type="button" className="btn-link ver-otros" aria-expanded={todos} onClick={() => setTodos(!todos)}>
      {todos ? "Ver menos" : `Ver los ${lista.length} ${cosas}`}
    </button>
  )];
}

/* El mismo precio en otros lugares: [{ id, nombre, href, detalle, precio, mes }], ya en orden. `aqui` es { id, precio, mes } del lugar
   que se está viendo, si hay uno: sale de la lista y los demás dicen cuánto se diferencian. Si `mes` no es el mismo, no se comparan. */
export function Comparacion({ lugares, aqui, cosas, vacio }) {
  const otros = lugares.filter((l) => l.id !== aqui?.id);
  const [aLaVista, boton] = useRecortada(otros, 8, cosas);
  if (!otros.length) return <p className="panel-empty">{vacio}</p>;
  const diferencia = ({ precio, mes }) => aqui && mes === aqui.mes && (precio === aqui.precio ? "igual que aquí" : `${cop(Math.abs(precio - aqui.precio))} ${precio > aqui.precio ? "más" : "menos"} que aquí`);
  return (
    <div className="card-body">
      <ol className="movimientos">
        {aLaVista.map((l) => (
          <li key={l.id}>
            <span><Link href={l.href} className="enlace-serie">{l.nombre}</Link><small>{l.detalle}</small></span>
            <span className="movimiento"><strong className="precio">{cop(l.precio)}</strong>{diferencia(l) && <small>{diferencia(l)}</small>}</span>
          </li>
        ))}
      </ol>
      {boton}
    </div>
  );
}

/* La demo sin servidor de base de datos lleva una historia más corta: se dice, para que no parezca que no hay más. */
export function Recorte({ meses }) {
  return meses ? <>Esta versión de la página solo guarda los últimos {meses} meses.</> : null;
}

export function Aviso({ children }) {
  return <p className="notice-bar info"><Icon.alert size={16} /><span>{children}</span></p>;
}

/* De cuándo son los precios; si el boletín está atrasado, también qué hacer. */
export function Boletin({ actualizacion }) {
  if (!actualizacion?.atrasado) return null;
  return <Aviso>El último boletín cargado es del {fechaDe(actualizacion.fecha)} y ya pasaron {actualizacion.dias_habiles} días hábiles. Confirma el precio antes de decidir.</Aviso>;
}
