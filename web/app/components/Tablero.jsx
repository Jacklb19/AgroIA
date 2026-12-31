"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { TABLERO } from "./tableros";

const TARDA_MS = 15_000;

/* El informe se carga solo al abrir la pestaña. En un teléfono vertical no se carga, porque no se alcanza a leer: queda el
   enlace, y aparece al girarlo. */
function Informe({ url }) {
  const [visible, setVisible] = useState(false);
  const [estado, setEstado] = useState("cargando");     // "cargando" → "tarda" → "listo"
  useEffect(() => {
    const ancha = window.matchMedia("(min-width: 641px)");
    const revisar = () => { if (ancha.matches) setVisible(true); };
    revisar();
    ancha.addEventListener("change", revisar);
    return () => ancha.removeEventListener("change", revisar);
  }, []);
  useEffect(() => {
    if (!visible) return;
    const espera = setTimeout(() => setEstado((e) => (e === "listo" ? e : "tarda")), TARDA_MS);
    return () => clearTimeout(espera);
  }, [visible]);
  return (
    <>
      <p className="tablero-telefono">Gira el teléfono para verlo aquí: el informe se lee mejor con la pantalla horizontal.</p>
      <div className="tablero-marco">
        {estado !== "listo" && (
          <div className="tablero-espera" role="status">
            <div className="lupa spin"><Icon.refresh size={24} /></div>
            {estado === "tarda" ? "Está tardando más de lo normal. Prueba a abrirlo en otra pestaña." : "Cargando el informe de Power BI…"}
          </div>
        )}
        {visible && <iframe title="Informe de Alpa en Power BI" className={estado === "listo" ? "" : "cargando"} src={url} allowFullScreen onLoad={() => setEstado("listo")} />}
      </div>
    </>
  );
}

export default function Tablero() {
  const { url, paginas } = TABLERO;
  return (
    <div className="fade-in">
      <div className="card tablero">
        <div className="tablero-head">
          <h2>Informe interactivo en Power BI</h2>
          {url && <a href={url} target="_blank" rel="noopener noreferrer" className="btn-outline"><Icon.maximize /> Abrir en otra pestaña</a>}
        </div>
        <p className="body-text">
          {url
            ? "Los datos de Alpa en un solo informe, para filtrar y cruzar por tu cuenta. Se cambia de página con el menú de la izquierda."
            : "Lo estamos preparando con los mismos datos de esta página. Cuando se publique, lo podrás abrir aquí."}
        </p>
        {url && <Informe url={url} />}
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
