"use client";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { leerDireccion, ponerDireccion } from "./direccion";

/* Valores de la dirección para una página que se arma de antemano: se leen antes de pintarla. `formas` dice cómo es cada uno,
   { nombre: /expresión/ }; lo que no cumple se descarta. Devuelve [valores, cambiar, alAbrir, leer]. Cambiarlos agrega una entrada al
   historial, o cambia la actual con "replaceState", y volver atrás los devuelve. `alAbrir` es la dirección con que se abrió: puesta
   como `key`, lo que ella pide se arma de nuevo y se ve de una vez, en lugar de verse cómo cambia. `leer` es para <AlNavegar />. */
export default function useDireccion(formas) {
  const [valores, setValores] = useState({}), [alAbrir, setAlAbrir] = useState("");
  const leer = useCallback(() => {
    const pedidos = leerDireccion(new URLSearchParams(window.location.search), Object.keys(formas));
    const nuevos = Object.fromEntries(Object.entries(pedidos).filter(([k, v]) => formas[k].test(v)));
    setValores((antes) => (JSON.stringify(antes) === JSON.stringify(nuevos) ? antes : nuevos));
  }, [formas]);
  useLayoutEffect(() => {
    leer();
    setAlAbrir(window.location.search);
    window.addEventListener("popstate", leer);
    return () => window.removeEventListener("popstate", leer);
  }, [leer]);
  return [valores, (nuevos, metodo = "pushState") => {
    setValores(nuevos);
    ponerDireccion(nuevos, metodo);
  }, alAbrir, leer];
}

/* Un enlace a la misma página, como el logo, cambia la dirección sin avisar a la ventana: solo lo sabe Next.js. Va dentro de
   <Suspense>, para que el resto de la página se siga armando de antemano. */
export function AlNavegar({ hacer }) {
  const direccion = useSearchParams();
  useEffect(() => { hacer(); }, [direccion, hacer]);
  return null;
}
