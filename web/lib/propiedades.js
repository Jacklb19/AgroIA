/* Lee app/estilos/propiedades.css: cada propiedad con su valor y su uso, bajo el título «== Grupo ==» que le corresponde. */
export function leerPropiedades(css) {
  const grupos = [];
  for (const linea of css.slice(css.indexOf(":root"), css.indexOf("@media")).split("\n")) {
    const titulo = linea.match(/== (.+?) ==/);
    if (titulo) grupos.push({ nombre: titulo[1], propiedades: [] });
    const p = linea.match(/^\s*(--[\w-]+):\s*(.+?);\s*(?:\/\*\s*(.+?)\s*\*\/)?\s*$/);
    if (p) grupos.at(-1).propiedades.push({ nombre: p[1], valor: p[2], uso: p[3] });
  }
  return grupos;
}
