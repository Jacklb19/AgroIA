/* La foto y el color de un cultivo. Si no hay foto, los dos son null. */
import COLORES from "./coloresCultivos.js";

const claveDe = (nombre) => nombre.split(",")[0].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, "-");
const fotoDe = (clave) => (COLORES[clave] ? `/cultivos/${clave}.webp` : null);
const enPequeno = (foto) => foto && foto.replace(/[^/]+$/, "mini/$&");

/* Por el nombre de la EVA. `mini` es la misma foto en 128 px, para filas y listas. */
export function cultivoVisual(nombre) {
  const clave = claveDe(nombre), foto = fotoDe(clave);
  return { foto, mini: enPequeno(foto), color: COLORES[clave] ?? null };
}

/* Los productos de las centrales mayoristas llevan la variedad en el nombre: aquí está cuál foto le toca a cada uno. */
const DE_PRODUCTO = {
  "arveja-verde-en-vaina": "arveja", "cebolla-junca": "cebolla-de-rama", "chocolo-mazorca": "maiz", "lechuga-batavia": "lechuga", "limon-comun": "limon",
  "limon-tahiti": "limon", "mango-tommy": "mango", "manzana-royal-gala": "manzana", "mora-de-castilla": "mora", "papa-negra": "papa", "papaya-maradol": "papaya",
  "platano-harton-verde": "platano",
};
/* De los que no tenemos foto se ve una canasta. */
export const fotoDeProducto = (nombre) => fotoDe(DE_PRODUCTO[claveDe(nombre)] ?? claveDe(nombre)) ?? "/objetos/canasta.webp";
export const miniDeProducto = (nombre) => enPequeno(fotoDeProducto(nombre));
