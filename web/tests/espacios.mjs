/* Las fechas y las cifras de la página llevan espacios fijos para no partirse en dos renglones, y eso tiene su prueba.
   Las demás pruebas las leen con espacios corrientes. */
export const corriente = (v) => {
  if (typeof v === "string") return v.replaceAll("\u00a0", " ");
  if (Array.isArray(v)) return v.map(corriente);
  return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([clave, x]) => [clave, corriente(x)])) : v;
};
