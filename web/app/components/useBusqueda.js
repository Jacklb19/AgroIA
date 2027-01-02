"use client";
import { useEffect, useRef, useState } from "react";

const ESPERA_MS = 300;     // para consultar cuando se deja de escribir, no con cada letra

/* Campo de búsqueda que vive en la dirección como ?buscar=. Lo escrito pasa a la dirección tras una pausa, y lo que se elige de una lista
   (`yaMismo`), enseguida. Si la búsqueda cambia por otro lado, el campo la sigue y lo que se escribía se descarta. */
export default function useBusqueda(enDireccion = "", filtrar) {
  const [texto, setTexto] = useState(enDireccion);
  const enviado = useRef(enDireccion), espera = useRef(null);
  useEffect(() => {
    if (enDireccion === enviado.current) return;
    clearTimeout(espera.current);
    enviado.current = enDireccion;
    setTexto(enDireccion);
  }, [enDireccion]);
  useEffect(() => () => clearTimeout(espera.current), []);
  const escribir = (valor, yaMismo = false) => {
    const enviar = () => { enviado.current = valor.trim(); filtrar({ buscar: enviado.current }); };
    setTexto(valor);
    clearTimeout(espera.current);
    if (yaMismo) enviar();
    else espera.current = setTimeout(enviar, ESPERA_MS);
  };
  return [texto, escribir];
}
