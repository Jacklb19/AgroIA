/* La foto y el color de un cultivo. Si no hay foto, los dos son null. */
import COLORES from "./coloresCultivos.js";

const claveDe = (nombre) => nombre.split(",")[0].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, "-");
const fotoDe = (clave) => (COLORES[clave] ? `/cultivos/${clave}.webp` : null);

/* Por el nombre de la EVA. */
export function cultivoVisual(nombre) {
  const clave = claveDe(nombre);
  return { foto: fotoDe(clave), color: COLORES[clave] ?? null };
}

/* Los productos de las centrales mayoristas llevan la variedad en el nombre: aquí está cuál foto le toca a cada uno. */
const DE_PRODUCTO = {
  "arveja-verde-en-vaina": "arveja", "cebolla-junca": "cebolla-de-rama", "chocolo-mazorca": "maiz", "lechuga-batavia": "lechuga", "limon-comun": "limon",
  "limon-tahiti": "limon", "mango-tommy": "mango", "manzana-royal-gala": "manzana", "mora-de-castilla": "mora", "papa-negra": "papa", "papaya-maradol": "papaya",
  "platano-harton-verde": "platano",
};
/* De los que no tenemos foto se ve una canasta. */
export const fotoDeProducto = (nombre) => fotoDe(DE_PRODUCTO[claveDe(nombre)] ?? claveDe(nombre)) ?? "/objetos/canasta.webp";
