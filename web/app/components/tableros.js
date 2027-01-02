/* Informe de Power BI de «Explorar datos»: todo lo que se cambia al publicarlo está aquí.

   `url` es la dirección que da Power BI en Archivo → Insertar informe → Publicar en la web (https://app.powerbi.com/view?r=…).
   Mientras esté vacía, la página dice que está en preparación y muestra qué va a traer. `urlTelefono` es la del informe
   AlpaTelefono, con las mismas páginas en vertical; mientras esté vacía, en un teléfono se pide girarlo. */
export const TABLERO = {
  url: "https://app.powerbi.com/view?r=eyJrIjoiYWE4M2FmNmEtYzJmZC00YWRmLWI5MmEtMWVjODBiOGUwZGI0IiwidCI6IjhkMzY4MzZlLTZiNzUtNGRlNi1iYWI5LTVmNGIxNzc1NDI3ZiIsImMiOjR9",
  urlTelefono: "",
  paginas: [
    {
      nombre: "Resumen", pregunta: "¿Cómo está el agro del país y qué se espera?",
      descripcion: "Las cifras principales en una sola página.",
    },
    {
      nombre: "Pronóstico", pregunta: "¿Dónde se espera que suba o baje el rendimiento?",
      descripcion: "Rendimiento esperado por municipio y cultivo, con su rango.",
    },
    {
      nombre: "Producción", pregunta: "¿Qué se cosecha en cada lugar y cómo ha cambiado?",
      descripcion: "Área, producción y rendimiento de las cosechas registradas.",
    },
    {
      nombre: "Clima y sequía", pregunta: "¿Dónde ha llovido más o menos de lo normal?",
      descripcion: "Lluvia, temperatura, sequía y fase de El\u00a0Niño o La\u00a0Niña.",
    },
    {
      nombre: "Precios diarios", pregunta: "¿A cuánto está un producto y cómo viene cambiando?",
      descripcion: "Precio de cada día en las centrales mayoristas.",
    },
    {
      nombre: "Mercado", pregunta: "¿Qué productos cambiaron más de precio y cuánto llega a cada mercado?",
      descripcion: "Precio de cada mes, precio por mercado, toneladas que entran y lo que más cambió en un año.",
    },
    {
      nombre: "Insumos", pregunta: "¿Cuánto cuesta producir en cada departamento?",
      descripcion: "Precio en pesos de insumos, jornales y arriendos, su cambio en un año y los índices de la UPRA.",
    },
    {
      nombre: "Suelo y censo", pregunta: "¿Qué tan apto es el suelo y en qué se usa?",
      descripcion: "Aptitud del suelo y uso de la tierra según el censo de 2014.",
    },
    {
      nombre: "Calidad del modelo", pregunta: "¿Cuánto se puede confiar en el pronóstico?",
      descripcion: "Error medido en años que el modelo no conocía.",
    },
    {
      nombre: "Ficha del municipio", pregunta: "¿Qué se sabe de mi municipio?",
      descripcion: "Producción, clima, suelo y pronóstico de un municipio en una página.",
    },
    {
      nombre: "Fuentes", pregunta: "¿De dónde sale cada cifra y de cuándo es?",
      descripcion: "Entidad, periodo y fecha de cada conjunto de datos.",
    },
  ],
};
