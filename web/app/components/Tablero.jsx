"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { TABLERO } from "./tableros";

const TARDA_MS = 15_000;

/* El informe pesa y viene de otro sitio: se carga solo cuando se pide, y siempre se puede abrir aparte. */
function Informe({ url }) {
  const [abierto, setAbierto] = useState(false);
  const [estado, setEstado] = useState("cargando");     // "cargando" → "tarda" → "listo"
  const enlace = useRef(null);
  useEffect(() => {
    if (!abierto) return;
    enlace.current.focus();     // el botón que tenía el foco desaparece al abrir
    const espera = setTimeout(() => setEstado((e) => (e === "listo" ? e : "tarda")), TARDA_MS);
    return () => clearTimeout(espera);
  }, [abierto]);
  return (
    <>
      <div className="tablero-acciones">
        {!abierto && <button type="button" className="btn-primary" onClick={() => setAbierto(true)}><Icon.play /> Cargar el informe aquí</button>}
        <a ref={enlace} href={url} target="_blank" rel="noopener noreferrer" className="btn-outline"><Icon.maximize /> Abrir en otra pestaña</a>
      </div>
      <p className="tablero-telefono">En el teléfono se lee mejor en otra pestaña y con la pantalla horizontal.</p>
      {abierto && (
        <div className="tablero-marco">
          {estado !== "listo" && (
            <div className="tablero-espera" role="status">
              <div className="lupa spin"><Icon.refresh size={24} /></div>
              {estado === "tarda" ? "Está tardando más de lo normal. Prueba a abrirlo en otra pestaña." : "Cargando el informe de Power BI…"}
            </div>
          )}
          <iframe title="Informe de Alpa en Power BI" className={estado === "listo" ? "" : "cargando"} src={url} allowFullScreen onLoad={() => setEstado("listo")} />
        </div>
      )}
    </>
  );
}

export default function Tablero() {
  const { url, paginas } = TABLERO;
  return (
    <div className="fade-in">
      <div className="card tablero">
        <h2>Informe interactivo en Power BI</h2>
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
