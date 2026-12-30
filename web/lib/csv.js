/* CSV para Excel en español: punto y coma entre columnas, coma decimal y la marca BOM, sin la que las tildes salen mal.
   Un texto que empieza como una fórmula lleva un apóstrofo delante: abrir el archivo no debe ejecutar nada. */
const FORMULA = /^\s*[=+\-@]|^[\t\r]/;

function celda(valor) {
  if (valor == null) return "";
  if (typeof valor === "number") return String(valor).replace(".", ",");
  const texto = (FORMULA.test(valor) ? "'" : "") + valor;
  return /[";\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

export const aCsv = (columnas, filas) => `\uFEFF${[columnas, ...filas].map((fila) => fila.map(celda).join(";")).join("\r\n")}\r\n`;

/* Respuesta que el navegador descarga con ese nombre, sin extensión. */
export const descargaCsv = (nombre, columnas, filas) => new Response(aCsv(columnas, filas), {
  headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nombre}.csv"` },
});
