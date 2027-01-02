"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { TABLERO } from "./tableros";

const TARDA_MS = 15_000;

/* Si la pantalla es angosta, como la de un teléfono vertical. Es null hasta que el navegador lo dice. */
function useAngosta() {
  const [angosta, setAngosta] = useState(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const revisar = () => setAngosta(media.matches);
    revisar();
    media.addEventListener("change", revisar);
    return () => media.removeEventListener("change", revisar);
  }, []);
  return angosta;
}

/* El informe se carga solo al abrir la pestaña. */
function Informe({ url, vertical }) {
  const [estado, setEstado] = useState("cargando");     // "cargando" → "tarda" → "listo"
  useEffect(() => {
    const espera = setTimeout(() => setEstado((e) => (e === "listo" ? e : "tarda")), TARDA_MS);
    return () => clearTimeout(espera);
  }, []);
  return (
    <div className={`tablero-marco${vertical ? " vertical" : ""}`}>
      {estado !== "listo" && (
        <div className="tablero-espera" role="status">
          <div className="lupa spin"><Icon.refresh size={24} /></div>
          {estado === "tarda" ? "Está tardando más de lo normal. Prueba a abrirlo en otra pestaña." : "Cargando el informe de Power BI…"}
        </div>
      )}
      <iframe title="Informe de Alpa en Power BI" className={estado === "listo" ? "" : "cargando"} src={url} allowFullScreen onLoad={() => setEstado("listo")} />
    </div>
  );
}

export default function Tablero() {
  const { url, urlTelefono, paginas } = TABLERO;
  const angosta = useAngosta();
  const vertical = Boolean(angosta && urlTelefono);
  const direccion = vertical ? urlTelefono : url;
  return (
    <div className="fade-in">
      <div className="card tablero">
        <div className="tablero-head">
          <h2>Informe interactivo en Power BI</h2>
          {url && <a href={direccion} target="_blank" rel="noopener noreferrer" className="btn-outline"><Icon.maximize /> Abrir en otra pestaña</a>}
        </div>
        <p className="body-text">
          {url
            ? `Los datos de Alpa en un solo informe, para filtrar y cruzar por tu cuenta. Se cambia de página con ${vertical ? "el botón Menú" : "el menú de la izquierda"}.`
            : "Lo estamos preparando con los mismos datos de esta página. Cuando se publique, lo podrás abrir aquí."}
        </p>
        {/* Sin la versión vertical, en un teléfono no se alcanza a leer: queda el enlace, y el informe aparece al girarlo. */}
        {url && angosta && !vertical && <p className="tablero-telefono">Gira el teléfono para verlo aquí: el informe se lee mejor con la pantalla horizontal.</p>}
        {url && angosta === null && <div className="tablero-marco" />}
        {url && (angosta === false || vertical) && <Informe key={direccion} url={direccion} vertical={vertical} />}
      </div>
      <h2 className="tablero-titulo">{url ? "Qué trae cada página" : "Qué va a traer"}</h2>
      <ol className="tablero-paginas">
        {paginas.map((p) => (
          <li key={p.nombre}>
            <h3>{p.nombre}</h3>
            <p className="tablero-pregunta">{p.pregunta}</p>
            <p>{p.descripcion}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
