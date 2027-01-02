"use client";
import { useEffect, useRef, useState } from "react";

/* Pide JSON a la API; con `cuerpo` envía un POST. Si falla lanza un error con un mensaje que se puede mostrar: el
   motivo que dio la API o qué pasó. */
export async function pedir(url, { signal, cuerpo } = {}) {
  const envio = cuerpo && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) };
  let respuesta;
  try {
    respuesta = await fetch(url, { signal, ...envio });
  } catch {
    throw new Error("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
  }
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok || datos === null) {
    throw new Error(datos?.error || "El servidor no pudo responder. Inténtalo de nuevo en unos minutos.");
  }
  return datos;
}

/* Última respuesta de cada consulta con `recordar`, mientras la pestaña siga abierta. */
const memoria = new Map();
export const recordada = (url) => memoria.get(url);

/* Consulta la API al mostrar el componente y cada vez que cambian la dirección o el cuerpo; cancela la petición que ya
   no hace falta. Mientras espera no hay `datos` ni `error`. Sin `url` no consulta. Con `recordar`, mientras espera (o si
   falla) da la respuesta anterior: al volver a la página se pinta de inmediato y el navegador recupera el lugar. */
export default function useConsulta(url, cuerpo, { recordar = false } = {}) {
  const [intento, setIntento] = useState(0);
  const [resultado, setResultado] = useState({});
  const clave = url ? JSON.stringify([intento, url, cuerpo]) : null;

  useEffect(() => {
    if (!clave || (resultado.clave === clave && resultado.datos)) return;     // lo que ya llegó no se pide otra vez
    const control = new AbortController();
    const terminar = (r) => {
      if (control.signal.aborted) return;
      if (recordar && r.datos) memoria.set(url, r.datos);
      setResultado({ clave, ...r });
    };
    pedir(url, { signal: control.signal, cuerpo }).then((datos) => terminar({ datos }), (err) => terminar({ error: err.message }));
    return () => {
      control.abort();
      setResultado((r) => (r.error ? {} : r));     // un error no se guarda: si se vuelve a pedir, se espera la respuesta nueva
    };
  }, [clave]);

  const { datos, error } = clave && resultado.clave === clave ? resultado : {};
  return { datos: datos ?? (recordar ? recordada(url) : undefined), error, reintentar: () => setIntento((n) => n + 1) };
}

/* Los datos de una consulta o, mientras llegan los nuevos, los de la anterior: así la página no salta al cambiar un filtro. */
export function useAnterior({ datos, error }) {
  const anterior = useRef(null);
  useEffect(() => { if (datos) anterior.current = datos; });
  return datos || (error ? null : anterior.current);
}
