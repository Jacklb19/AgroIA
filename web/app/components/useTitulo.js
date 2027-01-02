"use client";
import { useLayoutEffect } from "react";
import { TITULO } from "./contenido";

/* Título de la pestaña cuando depende de lo que se cargó, para distinguir varias abiertas; sin `titulo`, el de Inicio. Los demás van en `metadata`.
   Al navegar, Next.js puede poner el de `metadata` después que este: se vigila y se repone. Deja de vigilar en el mismo
   cambio en que se sale de la página, para no pisar el título de la siguiente. */
export default function useTitulo(titulo) {
  useLayoutEffect(() => {
    const completo = titulo ? `${titulo} · Alpa` : TITULO;
    const poner = () => { if (document.title !== completo) document.title = completo; };
    poner();
    const vigia = new MutationObserver(poner);
    vigia.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => vigia.disconnect();
  }, [titulo]);
}
