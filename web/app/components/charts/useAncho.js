"use client";
import { useCallback, useState } from "react";

/* Mide el ancho real del contenedor para dibujar el SVG en píxeles reales (texto legible y alto constante en cualquier pantalla).
   Mientras el contenedor está escondido mide cero, y se queda el último ancho que tuvo. */
export default function useAncho(inicial = 640) {
  const [ancho, setAncho] = useState(inicial);
  const ref = useCallback((contenedor) => {
    if (!contenedor) return;
    const medidas = new ResizeObserver(([{ contentRect: { width } }]) => { if (width) setAncho(Math.max(260, Math.round(width))); });
    medidas.observe(contenedor);
    return () => medidas.disconnect();
  }, []);
  return [ref, ancho];
}
