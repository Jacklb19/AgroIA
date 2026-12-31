"use client";
import { Icon } from "./icons";

/* Encabezado de sección: título y bajada. */
export function SectionHead({ title, children }) {
  return <div className="section-head"><h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

/* Cabeza de una página, con su único h1 y, si se da, una foto de `public/fotos`. */
export function Cabeza({ title, foto, children }) {
  return (
    <div className="section-head cabeza">
      {foto && <img src={`/fotos/${foto}.webp`} alt="" width="1920" height="1280" />}
      <div><h1>{title}</h1>{children && <p>{children}</p>}</div>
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

/* Lista desplegable de un filtro. Un valor que no está entre las opciones se ve como «todos». */
export function Filtro({ id, etiqueta, todos, valor, opciones, onCambio }) {
  return (
    <div className="field">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} value={opciones.some(([v]) => String(v) === valor) ? valor : ""} onChange={(e) => onCambio(e.target.value)}>
        <option value="">{todos}</option>
        {opciones.map(([v, nombre]) => <option key={v} value={v}>{nombre}</option>)}
      </select>
    </div>
  );
}

/* Enlace que descarga una tabla en CSV, con el mismo filtro que se ve. */
export function Descarga({ href, children = "Descargar para Excel (CSV)" }) {
  return <a href={href} download className="btn-outline descarga"><Icon.download /> {children}</a>;
}

/* Los datos de una gráfica en una tabla, para leerlos sin verla. La primera columna es el encabezado de cada fila. */
export function TablaDatos({ titulo, columnas, filas }) {
  return (
    <details className="datos-tabla">
      <summary>Ver los datos en una tabla</summary>
      <div className="table-scroll" tabIndex={0} role="group" aria-label={`Tabla de datos: ${titulo}`}>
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
