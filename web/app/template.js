"use client";
import { useEffect } from "react";

let yaHuboUna = false;

/* Cada página entra con un movimiento corto cuando se llega desde otra. La primera se ve de una vez. */
export default function Template({ children }) {
  const entra = yaHuboUna;
  useEffect(() => { yaHuboUna = true; }, []);
  return <div className={entra ? "pagina entra" : "pagina"}>{children}</div>;
}
