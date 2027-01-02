/* Las palabras técnicas de la página, explicadas igual en todas partes: al tocarlas (Termino.jsx) y en la lista de
   «Cómo funciona». Sin cifras medidas: esas salen de la base de datos. */
export const GLOSARIO = {
  t_ha: { termino: "t/ha", definicion: "Toneladas por hectárea: cuánto se produjo en cada hectárea cosechada. Es la medida del rendimiento." },
  rango: { termino: "Rango estimado", definicion: "Valores entre los que esperamos que quede la cifra real. Cuanto más ancho, menos seguro es el pronóstico." },
  referencia: {
    termino: "Rendimiento de referencia",
    definicion: "El último rendimiento observado que aceptó el modelo. Con él se compara el pronóstico para saber si se espera una caída.",
  },
  corte: { termino: "Fecha de corte", definicion: "Hasta cuándo llegan los datos del pronóstico: nada publicado después entró en el cálculo." },
  error_medio: { termino: "Error medio", definicion: "Cuánto se equivoca el modelo en promedio, por encima o por debajo. Cuanto más bajo, mejor." },
  rmse: {
    termino: "Error grande (RMSE)",
    definicion: "Otra forma de promediar los errores, que da más peso a los más grandes. Si es mucho mayor que el error medio, el modelo a veces falla por bastante.",
  },
  confianza: {
    termino: "Confianza del pronóstico de precios",
    definicion: "Qué tanto acierta más el modelo que suponer que el precio no cambia. Con confianza baja no acierta más, y por eso repetimos el último precio.",
  },
  oni: {
    termino: "ONI",
    definicion: "Índice de la NOAA que mide cuánto se aparta de lo normal la temperatura del mar en el Pacífico. Si pasa varios meses en +0,5 o más, hay El\u00a0Niño; en −0,5 o menos, La\u00a0Niña.",
  },
  spi: {
    termino: "SPI-3",
    definicion: "Compara la lluvia de tres meses con la habitual de esa época en ese lugar. Cero es lo normal; un valor negativo indica menos lluvia, y uno positivo, más.",
  },
  eva: { termino: "EVA", definicion: "Evaluaciones Agropecuarias Municipales: el reporte oficial de área, producción y rendimiento de cada cultivo en cada municipio." },
  sipsa: {
    termino: "SIPSA",
    definicion: "Sistema de Información de Precios y Abastecimiento del Sector Agropecuario, del DANE: precios de los alimentos en las centrales mayoristas y de los insumos.",
  },
  divipola: { termino: "DIVIPOLA", definicion: "Código oficial del DANE que identifica cada departamento y municipio, para no confundir los que se llaman igual." },
};
