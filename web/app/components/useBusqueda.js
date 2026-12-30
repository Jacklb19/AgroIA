"use client";
import { useEffect, useRef, useState } from "react";

const ESPERA_MS = 300;     // para consultar cuando se deja de escribir, no con cada letra

/* Campo de búsqueda que vive en la dirección como ?buscar=. Lo escrito pasa a la dirección tras una pausa; si la dirección
   cambia por otro lado, el campo la sigue. */
export default function useBusqueda(enDireccion = "", filtrar) {
  const [texto, setTexto] = useState(enDireccion);
  const enviado = useRef(enDireccion), espera = useRef(null);
  useEffect(() => {
    if (enDireccion === enviado.current) return;
    enviado.current = enDireccion;
    setTexto(enDireccion);
  }, [enDireccion]);
  useEffect(() => () => clearTimeout(espera.current), []);
  const escribir = (valor) => {
    setTexto(valor);
    clearTimeout(espera.current);
    espera.current = setTimeout(() => { enviado.current = valor.trim(); filtrar({ buscar: enviado.current }); }, ESPERA_MS);
  };
  return [texto, escribir];
}
