"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "./icons";
import { useQuieto } from "./secuencia";

/* Encabezado de sección: título y bajada. */
export function SectionHead({ title, children }) {
  return <div className="section-head"><h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

/* Una de las fotos de `public/fotos`; de cada una hay otra de 960 px en `chicas/`. `ancho` es lo que ocupa en una pantalla grande.
   En el teléfono se declara menos ancho del real para que baje la pequeña: no se nota y pesa mucho menos. */
const ANCHOS = { apuntes: 1600, caminante: 1920, espigas: 1920, tormenta: 1920 };
export function Foto({ foto, ancho = "50vw", alt = "", ...resto }) {
  return (
    <img sizes={`(max-width: 640px) 320px, (max-width: 1100px) 100vw, ${ancho}`} srcSet={`/fotos/chicas/${foto}.webp 960w, /fotos/${foto}.webp ${ANCHOS[foto] ?? 1280}w`}
      src={`/fotos/${foto}.webp`} alt={alt} width="1920" height="1280" {...resto} />
  );
}

/* Cabeza de una página, con su único h1. `foto` es una de `public/fotos`; `objeto`, la dirección de una figura recortada, y `volver`, el enlace a la lista de donde se viene:
   [dirección, texto]. Va siempre primero en la página, porque el menú es transparente encima de ella. */
export function Cabeza({ title, foto, objeto, volver, children }) {
  return (
    <div className="section-head cabeza">
      {foto && <Foto foto={foto} ancho="40vw" />}
      {objeto && <img className="cabeza-objeto" src={objeto} alt="" width="360" height="360" />}
      <div>
        {volver && <Link href={volver[0]} className="link-arrow small volver"><Icon.arrow className="atras" /> {volver[1]}</Link>}
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}

/* Línea de fuente legible, en lugar de nombres de tablas. */
export function Source({ children }) {
  return <div className="source-line">Fuente: {children}</div>;
}

export function RiskBadge({ nivel, label }) {
  return <span className={`badge-risk ${nivel}`}>{label}</span>;
}

/* Lo que ocupa el lugar de los datos mientras se cargan o si la consulta falla (ver useConsulta). El fallo se anuncia,
   dice el motivo y se puede reintentar. */
export function Estado({ consulta: { error, reintentar }, cargando, fallo }) {
  if (error) return <Fallo reintentar={reintentar}>{fallo} {error}</Fallo>;
  return (
    <div className="cargando" role="status">
      <span>{cargando}</span>
      <i /><i /><i />
    </div>
  );
}

export function Fallo({ children, reintentar }) {
  return (
    <div className="notice-bar" role="alert">
      <Icon.alert size={16} />
      <span>{children}</span>
      <button type="button" className="btn-link" onClick={reintentar}><Icon.refresh /> Reintentar</button>
    </div>
  );
}

/* Un enlace pidió algo que no existe: se dice qué y se sigue con lo que sí hay. */
export function AvisoEnlace({ children }) {
  return <p className="notice-bar info" role="alert"><Icon.info size={16} /> <span>{children}</span></p>;
}

/* Los filtros de una lista. En el teléfono se recogen detrás de un botón que dice cuántos están puestos, y debajo se lee cuáles: así la
   lista empieza en la primera pantalla. `primero` es lo que se ve siempre, como la caja de búsqueda; `puestos`, el valor de cada filtro con
   sus opciones, y `hallados`, lo que queda con ellos («18 precios»). El último botón los cierra y lleva a `#resultados`. */
export function Filtros({ primero, puestos, hallados, className = "", children, ...resto }) {
  const [abierto, setAbierto] = useState(false), id = useId(), quieto = useQuieto();
  const dados = puestos.filter(([valor]) => valor);
  const nombres = dados.map(([valor, opciones]) => opciones.find(([v]) => String(v) === valor)?.[1]).filter(Boolean);
  const verlos = () => {
    flushSync(() => setAbierto(false));
    const lista = document.getElementById("resultados");
    lista.focus({ preventScroll: true });
    lista.scrollIntoView({ behavior: quieto ? "instant" : "smooth" });
  };
  return (
    <div className={`card prior-filtros ${className}`} {...resto}>
      {primero}
      <button type="button" className="btn-outline filtrar" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto(!abierto)}>
        <Icon.filtro /> Filtrar{dados.length > 0 && ` (${dados.length})`} <Icon.chevron className="filtrar-signo" size={16} />
      </button>
      {nombres.length > 0 && <p className="filtros-puestos">{nombres.join("\u00a0· ")}</p>}
      <div id={id} className="filtros-resto">
        {children}
        <button type="button" className="btn-primary filtros-ver" onClick={verlos}>{hallados ? `Ver ${hallados}` : "Ver los resultados"}</button>
      </div>
    </div>
  );
}

/* Enlace que descarga una tabla en CSV, con el mismo filtro que se ve. */
export function Descarga({ href, children = "Descargar para Excel (CSV)" }) {
  return <a href={href} download className="btn-outline descarga"><Icon.download /> <span>{children}</span></a>;
}

/* Los datos de una gráfica en una tabla, para leerlos sin verla. La primera columna es el encabezado de cada fila. */
export function TablaDatos({ titulo, columnas, filas }) {
  const [corrida, setCorrida] = useState(false);
  return (
    <details className="datos-tabla">
      <summary>Ver los datos en una tabla</summary>
      <div className={`table-scroll ${corrida ? "corrida" : ""}`} onScroll={(e) => setCorrida(e.currentTarget.scrollLeft > 0)} tabIndex={0} role="group" aria-label={`Tabla de datos: ${titulo}`}>
        <table className="data-table compact">
          <caption className="solo-lector">{titulo}</caption>
          <thead><tr>{columnas.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            {filas.map(([encabezado, ...valores], i) => (
              <tr key={i}><th scope="row">{encabezado}</th>{valores.map((v, j) => <td key={j} className="num">{v}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
