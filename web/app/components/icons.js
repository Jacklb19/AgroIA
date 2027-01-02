/* Íconos de Phosphor en dos tonos, con un nombre por su uso en Alpa (los trazos los escribe scripts/iconos.mjs). Aceptan `size` y cualquier
   propiedad de SVG. El tono suave toma el color de `--tono-icono`, o el del texto. Son decorativos: el texto va al lado. */
import TRAZOS from "./trazos.js";

const TALLAS = { close: 24, menu: 26 };
const icono = (nombre, [tono, trazo]) => function Icono({ size = TALLAS[nombre] ?? 18, className = "", ...resto }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" className={`icono ${className}`} {...resto}>
      {tono && <path d={tono} className="icono-tono" />}
      <path d={trazo} />
    </svg>
  );
};

export const Icon = Object.fromEntries(Object.entries(TRAZOS).map(([nombre, trazos]) => [nombre, icono(nombre, trazos)]));
