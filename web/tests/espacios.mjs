/* Las fechas y las cifras de la página llevan espacios fijos, y un periodo de años una marca que no se ve, para no partirse en dos
   renglones. Eso tiene su prueba; las demás las leen como texto corriente. */
export const corriente = (v) => {
  if (typeof v === "string") return v.replaceAll("\u00a0", " ").replaceAll("\u2060", "");
  if (Array.isArray(v)) return v.map(corriente);
  return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([clave, x]) => [clave, corriente(x)])) : v;
};
