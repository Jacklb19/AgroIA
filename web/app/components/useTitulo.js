"use client";
import { useEffect } from "react";

/* Título de la pestaña cuando depende de lo que se cargó, para distinguir varias abiertas. Los demás van en `metadata`. */
export default function useTitulo(titulo) {
  useEffect(() => { document.title = `${titulo} · Alpa`; }, [titulo]);
}
