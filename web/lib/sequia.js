/* La misma regla de sequía en la página, en Power BI y en el video: SPI-3 de −1 o menos. Es la lluvia ya observada en tres
   meses frente a lo normal, no un pronóstico. */
export const SPI_SEQUIA = -1;
export const SPI_EXTREMA = -2;

/* Nivel de un SPI-3; null si no hay dato. */
export function nivelSequia(spi) {
  if (spi == null || !Number.isFinite(Number(spi))) return null;
  return spi <= SPI_EXTREMA ? "extrema" : spi <= SPI_SEQUIA ? "sequia" : spi < 1 ? "normal" : "lluvia";
}

/* Clase de la OMM que corresponde al SPI-3 publicado. La que guarda la base se calculó antes de redondear el índice: un −1,00
   puede venir como «Normal», y en una lista de municipios con sequía eso se contradice. */
export const claseSequia = (spi, clase) =>
  spi <= SPI_EXTREMA ? "Sequía extrema" : spi <= -1.5 ? "Sequía severa" : spi <= SPI_SEQUIA ? "Sequía moderada" : clase;
