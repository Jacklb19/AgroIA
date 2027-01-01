"use client";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { leerDireccion, ponerDireccion } from "./direccion";

/* Valores de la dirección para una página que se arma de antemano: se leen antes de pintarla. `nombres` dice cuáles, y quien los pide revisa
   que existan. Devuelve [valores, cambiar, alAbrir, leer]. Cambiarlos agrega una entrada al historial, o cambia la actual con
   "replaceState", y volver atrás los devuelve. `alAbrir` es la dirección con que se abrió: puesta como `key`, lo que ella pide se arma de
   nuevo y se ve de una vez, en lugar de verse cómo cambia. `leer` es para <AlNavegar />. */
export default function useDireccion(nombres) {
  const [valores, setValores] = useState({}), [alAbrir, setAlAbrir] = useState("");
  const leer = useCallback(() => {
    const nuevos = leerDireccion(new URLSearchParams(window.location.search), nombres);
    setValores((antes) => (JSON.stringify(antes) === JSON.stringify(nuevos) ? antes : nuevos));
  }, [nombres]);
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
