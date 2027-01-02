/* Las consultas viven en la dirección, para que recargar, compartir o volver muestre lo mismo. */
import { enLista } from "./lecturas.js";

/* Valores de la dirección con esos nombres; los que faltan o están vacíos no aparecen. */
export const leerDireccion = (direccion, claves) => Object.fromEntries(claves.map((k) => [k, direccion.get(k)]).filter(([, v]) => v));

/* Pone esos valores en la dirección sin recargar. "pushState" añade una entrada al historial; "replaceState" cambia la actual. */
export function ponerDireccion(valores = {}, metodo = "replaceState") {
  const nueva = new URLSearchParams(Object.entries(valores).filter(([, v]) => v));
  window.history[metodo](null, "", nueva.size ? `?${nueva}` : window.location.pathname);
}

/* Aviso de que un enlace pide algo que no está en las listas: (["un municipio"]) → "El enlace no corresponde a…" */
export const enlaceSinDatos = (cosas, datos) => `El enlace no corresponde a ${enLista(cosas)} con ${datos}.`;
export const enlaceSinPronostico = (cosas) => enlaceSinDatos(cosas, "pronóstico");
