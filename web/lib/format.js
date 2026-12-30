/* Utilidades de formato compartidas por las páginas (es-CO). */

export function fmtCompact(n) {
  if (n == null || Number.isNaN(Number(n))) return "—";
  const v = Number(n);
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " M";
  if (v >= 10_000)    return Math.round(v / 1_000).toLocaleString("es-CO") + " mil";
  return v.toLocaleString("es-CO");
}

export function fmtNum(n, dec = 1) {
  if (n == null || Number.isNaN(Number(n))) return "—";
  return Number(n).toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

/* Pesos sin centavos: $2.200 */
export const cop = (v) => (v == null ? "—" : `$${Math.round(v).toLocaleString("es-CO")}`);

export function signed(n, dec = 1) {
  if (n == null) return "—";
  return `${n >= 0 ? "+" : "−"}${fmtNum(Math.abs(n), dec)}`;
}
