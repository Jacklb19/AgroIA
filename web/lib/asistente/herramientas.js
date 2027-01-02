import { ANIO_MAX, redondear } from "../api.js";
import { consultar } from "../db.js";
import { DEPARTAMENTOS } from "../insumos.js";
import { listaInsumos } from "../insumosBd.js";
import { log } from "../log.js";
import { ANIO_OFICIAL, ANIO_PROXIMO, RENDIMIENTO_REAL, TECHO_CREIBLE, VERSION_ACTIVA, titulo } from "../modelo.js";
import { listaPrecios, seriePrecio } from "../preciosBd.js";
import { SPI_EXTREMA, SPI_SEQUIA, claseSequia } from "../sequia.js";

/* Consultas que el modelo de lenguaje puede pedir. Cada una es de solo lectura, recibe texto escrito por una persona
   (por eso compara nombres sin tildes, mayúsculas ni artículo inicial) y devuelve pocas filas. */

/* "El Espinal" y "ESPINAL" comparten la clave "espinal". */
const clave = (texto) =>
  String(texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/^(el|la|los|las) /, "");
const CLAVE = (columna) =>
  `regexp_replace(trim(regexp_replace(lower(translate(${columna}, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')), '[^a-z0-9]+', ' ', 'g')), '^(el|la|los|las) ', '')`;

/* Municipios que mejor coinciden con "Armenia, Quindío" o "Armenia Quindío". Devuelve varios si empatan. */
async function municipiosLlamados(texto) {
  const partes = String(texto ?? "").split(/[,(]/).map(clave);
  const [nombre, departamento] = partes.filter((p, i) => p && (i === 0 || p !== "colombia"));
  if (!nombre) return [];
  const encontrados = await municipiosDe(nombre, departamento);
  if (encontrados.length || departamento) return encontrados;

  /* Sin coma, el departamento puede venir al final: se prueba con una, dos y tres palabras. */
  const palabras = nombre.split(" ");
  for (let n = 1; n <= 3 && n < palabras.length; n++) {
    const final = palabras.slice(-n).join(" ");
    const r = await municipiosDe(palabras.slice(0, -n).join(" "), final === "colombia" ? null : final);
    if (r.length) return r;
  }
  return [];
}

/* Primero por nombre exacto, luego por palabra completa ("Cali" es Santiago de Cali, no Calima) y al final por una
   parte del nombre. */
function municipiosDe(nombre, departamento) {
  return consultar(`
    WITH m AS (
      SELECT id_municipio, nombre_municipio, nombre_departamento, latitud_centroide AS lat, longitud_centroide AS lon,
             ${CLAVE("nombre_municipio")} AS nombre, ${CLAVE("nombre_departamento")} AS departamento
      FROM dim_municipio
    ), c AS (
      SELECT m.*, RANK() OVER (ORDER BY nombre <> $1, ' ' || nombre || ' ' NOT LIKE '% ' || $1 || ' %', departamento <> $2) AS puesto
      FROM m WHERE nombre LIKE '%' || $1 || '%' AND ($2::text IS NULL OR departamento LIKE '%' || $2 || '%')
    )
    SELECT id_municipio, nombre_municipio, nombre_departamento, lat, lon FROM c
    WHERE puesto = 1 ORDER BY nombre_departamento, nombre_municipio LIMIT 12`, [nombre, departamento || null]);
}

/* Hace la consulta si el texto identifica un solo municipio; si no, le dice al modelo qué preguntar. */
async function conMunicipio(texto, consulta) {
  const encontrados = await municipiosLlamados(texto);
  if (encontrados.length === 1) return consulta(encontrados[0]);
  if (!encontrados.length) return sinDatos("No encontré ese municipio.");
  return {
    varios_municipios: encontrados.map((m) => titulo(`${m.nombre_municipio}, ${m.nombre_departamento}`)),
    mensaje: "Hay varios municipios con ese nombre. Pregunta a cuál se refiere, con su departamento, antes de dar cifras.",
  };
}

/* Cultivo que coincide con $n; con null, todos. "papa" es Papa y no Papaya: gana el nombre exacto y luego el más corto. */
const CULTIVO = (n) => `
  cult AS (
    SELECT id_cultivo, nombre_cultivo FROM dim_cultivo WHERE $${n}::text IS NULL
    UNION ALL
    (SELECT id_cultivo, nombre_cultivo FROM dim_cultivo WHERE ${CLAVE("nombre_cultivo")} LIKE '%' || $${n} || '%'
     ORDER BY ${CLAVE("nombre_cultivo")} = $${n} DESC, LENGTH(nombre_cultivo), id_cultivo LIMIT 1)
  )`;

/* Año de los pronósticos: el mismo con que abren las páginas, o el más cercano al pedido. Un pedido de un año ya publicado no
   cuenta: el modelo de lenguaje a veces lo inventa. */
const ANIO = (pedido = "NULL", escenario = "Neutral") => `
  elegido AS (
    SELECT anio FROM pred_pronostico
    WHERE id_version = ${VERSION_ACTIVA} AND tipo = 'pronostico' AND escenario = '${escenario}'
    GROUP BY anio ORDER BY ABS(anio - CASE WHEN ${pedido}::int > ${ANIO_OFICIAL} THEN ${pedido}::int ELSE ${ANIO_PROXIMO} END) LIMIT 1
  )`;

const PRONOSTICO = `
  c.nombre_cultivo AS cultivo, p.anio,
  ROUND(p.rendimiento_predicho::numeric, 2)::float8 AS rendimiento_esperado_t_ha,
  ROUND(p.limite_inferior::numeric, 2)::float8      AS rango_bajo,
  ROUND(p.limite_superior::numeric, 2)::float8      AS rango_alto`;
const DE_LA_VERSION = `p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico'`;

const limite = (valor, defecto, maximo) => Math.min(Math.max(Number.parseInt(valor, 10) || defecto, 1), maximo);
const sinDatos = (mensaje) => ({ sin_datos: true, mensaje });

const municipio = { type: "string", description: "Nombre del municipio; si hay varios con ese nombre, añade el departamento: \"Armenia, Quindío\"" };
const cultivo = { type: "string", description: "Nombre del cultivo" };
const esquema = (properties, required = []) => ({ type: "object", properties, required });

/* Departamento que coincide con un nombre: { id, nombre }, o null si no hay uno solo. */
async function departamentoLlamado(texto) {
  const nombre = clave(texto);
  if (!nombre) return null;
  const filas = await consultar(`SELECT id_departamento AS id, nombre_departamento AS nombre FROM ${DEPARTAMENTOS} d`);
  const claves = filas.map((d) => ({ id: d.id, nombre: titulo(d.nombre), clave: clave(d.nombre) }));
  const exacto = claves.find((d) => d.clave === nombre);
  const parecidos = claves.filter((d) => ` ${d.clave} `.includes(` ${nombre} `));
  const uno = exacto ?? (parecidos.length === 1 ? parecidos[0] : null);
  return uno && { id: uno.id, nombre: uno.nombre };
}

/* Una persona pregunta por «papas» o «limones» y el DANE escribe «Papa» y «Limón»: si no hay nada, se prueba en singular. Si
   algún nombre trae la palabra completa, solo cuentan esos: quien busca papa no quiere papaya. */
const VACIAS = new Set(["de", "del", "la", "el", "los", "las"]);

async function buscarNombre(texto, consulta, nombreDe) {
  const singular = (p) => p.replace(/(?<=..)s$/, "");
  const palabras = clave(texto).slice(0, 100).split(" ").filter((p) => p && !VACIAS.has(p));
  let parecidas = [];
  for (const forma of [palabras, palabras.map(singular), palabras.map((p) => p.replace(/(?<=..)es$/, ""))]) {
    const { filas } = await consulta(forma.join(" "));
    const completas = filas.filter((f) => {
      const nombre = clave(nombreDe(f)).split(" ").map(singular);
      return forma.every((p) => nombre.includes(singular(p)));
    });
    if (completas.length) return completas;
    if (!parecidas.length) parecidas = filas;
  }
  return parecidas;
}

/* «Mercado de Cali» o «Cali, Colombia» preguntan por Cali; «Colombia» sola, por todo el país. */
const DE_RELLENO = new Set(["colombia", "pais", "mercado", "mercados", "plaza", "central", "abastos", "ciudad"]);

/* Precios de un lugar. Un departamento se busca por su nombre exacto: «Cauca» no es Valle del Cauca. Una ciudad, por todas sus
   palabras en cualquier orden: «Cali, Valle del Cauca» es «Cali, Cavasa». */
async function preciosEn(filas, texto) {
  const departamento = await departamentoLlamado(texto);
  if (departamento) return filas.filter((f) => f.mercado.departamento === departamento.nombre);
  const palabras = clave(texto).replace(/^santiago de /, "").split(" ").filter((p) => p && !VACIAS.has(p) && !DE_RELLENO.has(p));
  return filas.filter((f) => {
    const lugar = new Set(clave(`${f.mercado.nombre} ${f.mercado.departamento ?? ""}`).split(" "));
    return palabras.every((p) => lugar.has(p));
  });
}

const cambioDe = (c) => c && { pct: c.pct, desde: c.fecha ?? c.mes };
const precioCorto = (f) => ({ mercado: f.mercado.nombre, departamento: f.mercado.departamento, precio_cop_kg: f.precio, fecha: f.fecha });

/* Lo que se espera de un precio, con las mismas cifras de su página. */
async function pronosticoDe({ producto, mercado }) {
  const { pronostico } = await seriePrecio(producto.id, mercado.id, 7) ?? {};
  if (!pronostico?.dias.length) return "No hay un pronóstico vigente para este producto en este mercado.";
  const ultimo = pronostico.dias.findLast((d) => !d.sin_cambio) ?? pronostico.dias.at(-1);
  return {
    fecha: ultimo.fecha, precio_esperado_cop_kg: ultimo.precio, rango_bajo: ultimo.low, rango_alto: ultimo.high, confianza: ultimo.confianza,
    ...(ultimo.sin_cambio && { aviso: "El modelo no acierta más que suponer que el precio sigue igual: se repite el último precio. No es un pronóstico de estabilidad." }),
    el_rango_contuvo_el_precio_pct: pronostico.prueba?.dentro_del_rango_pct ?? null,
  };
}

/* Precio promedio del último mes de los productos de un cultivo, y el de hace un año. Trae muchos más productos que el de cada
   día: maíz y arroz solo están aquí. */
function preciosDelMes(nombre) {
  return consultar(`
    WITH ${CULTIVO(1)}, precio AS (
      SELECT r.nombre_producto AS producto, t.fecha, AVG(p.precio_promedio_cop_kg) AS cop, COUNT(DISTINCT p.id_central)::int AS mercados
      FROM fact_precios_mayoristas p JOIN dim_producto_mayorista r USING (id_producto) JOIN dim_tiempo t USING (id_tiempo)
      WHERE r.id_cultivo IN (SELECT id_cultivo FROM cult) GROUP BY 1, 2
    )
    SELECT a.producto, to_char(a.fecha, 'YYYY-MM') AS mes, ROUND(a.cop)::float8 AS precio_promedio_cop_kg, a.mercados,
           ROUND(h.cop)::float8 AS hace_un_anio_cop_kg
    FROM precio a LEFT JOIN precio h ON h.producto = a.producto AND h.fecha = a.fecha - INTERVAL '1 year'
    WHERE a.fecha = (SELECT MAX(fecha) FROM precio) ORDER BY a.mercados DESC, a.producto LIMIT 10`, [nombre]);
}

const NO_ES_DE_LA_FINCA = "Es el precio al que se vende en la central mayorista (SIPSA, DANE), no el que recibe quien produce: dilo siempre, con la fecha de cada precio.";
const MAXIMO_DETALLE = 8, MAXIMO_PRONOSTICOS = 3;

async function climaActual({ lat, lon }) {
  if (lat == null || lon == null) return null;
  const consulta = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: "America/Bogota", forecast_days: "3",
    current: "temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum",
  });
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${consulta}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { current = {}, daily = {} } = await res.json();
    return {
      fuente: "Open-Meteo, en vivo",
      hora: current.time, temperatura_c: current.temperature_2m, humedad_pct: current.relative_humidity_2m,
      lluvia_mm: current.precipitation, viento_kmh: current.wind_speed_10m,
      proximos_dias: (daily.time || []).map((fecha, i) => ({
        fecha, max_c: daily.temperature_2m_max?.[i], min_c: daily.temperature_2m_min?.[i], lluvia_mm: daily.precipitation_sum?.[i],
      })),
    };
  } catch (err) {
    log("aviso", "asistente_clima", { detalle: err.message });
    return null;
  }
}

export const HERRAMIENTAS = [
  {
    name: "buscar_prediccion",
    description: "Rendimiento esperado en un municipio, con su rango probable: de un cultivo o, sin decir cuál, de los ocho con más área. Para un cultivo en todo el país usa top_rendimiento.",
    input_schema: esquema({ municipio, cultivo }, ["municipio"]),
    async ejecutar(args) {
      if (!args.municipio) return sinDatos("Falta el municipio. Para un cultivo en todo el país usa top_rendimiento.");
      return conMunicipio(args.municipio, async (m) => {
        const filas = await consultar(`
          WITH ${CULTIVO(2)}, ${ANIO()}
          SELECT ${PRONOSTICO}, COUNT(*) OVER ()::int AS total
          FROM pred_pronostico p JOIN cult c USING (id_cultivo) JOIN elegido USING (anio)
          WHERE ${DE_LA_VERSION} AND p.escenario = 'Neutral' AND p.id_municipio = $1
          ORDER BY (SELECT SUM(f.area_cosechada_ha) FROM fact_produccion_agricola f
                    WHERE f.id_municipio = p.id_municipio AND f.id_cultivo = p.id_cultivo) DESC NULLS LAST LIMIT 8`,
          [m.id_municipio, clave(args.cultivo) || null]);
        if (!filas.length) return sinDatos("No hay pronóstico para esa combinación de municipio y cultivo.");
        const faltan = filas[0].total - filas.length;
        return {
          municipio: m.nombre_municipio, departamento: m.nombre_departamento,
          pronosticos: filas.map(({ total, ...f }) => f),
          nota: "Rango: donde quedó el valor real 9 de cada 10 veces en los años de prueba."
            + (faltan > 0 ? ` Son los cultivos con más área; hay ${faltan} más con pronóstico.` : ""),
        };
      });
    },
  },
  {
    name: "fase_enso",
    description: "Fase de El Niño / La Niña según el índice ONI de la NOAA, con los últimos doce trimestres móviles.",
    input_schema: esquema({}),
    async ejecutar() {
      const filas = await consultar(`
        SELECT t.anio, LOWER(t.nombre_mes) AS mes, e.fase_enso AS fase, ROUND(AVG(e.indice_oni)::numeric, 2)::float8 AS oni
        FROM fact_alerta_enso e JOIN dim_tiempo t ON t.id_tiempo = e.id_tiempo
        WHERE NOT e.es_sintetico
        GROUP BY t.fecha, t.anio, t.nombre_mes, e.fase_enso ORDER BY t.fecha DESC LIMIT 12`);
      return filas.length
        ? { ultimo_dato: filas[0], anteriores: filas.slice(1), nota: "Desde +0,5 se considera El Niño y desde -0,5 La Niña. Cada valor es el promedio de tres meses. No es una alerta por municipio." }
        : sinDatos("No hay datos del índice ONI.");
    },
  },
  {
    name: "top_rendimiento",
    description: "Municipios con mayor o menor rendimiento esperado para un cultivo.",
    input_schema: esquema({
      cultivo,
      orden: { type: "string", enum: ["DESC", "ASC"], description: "DESC: mejores primero. ASC: menores primero" },
      limite: { type: "integer", description: "Cuántos municipios (por defecto 5, máximo 15)" },
    }, ["cultivo"]),
    async ejecutar(args) {
      const nombre = clave(args.cultivo);
      if (!nombre) return sinDatos("Falta el cultivo: los rendimientos solo se comparan dentro de un mismo cultivo.");
      const filas = await consultar(`
        WITH ${CULTIVO(1)}, ${ANIO()},
        tope AS (
          SELECT ${TECHO_CREIBLE(RENDIMIENTO_REAL)} AS techo
          FROM fact_produccion_agricola f JOIN cult USING (id_cultivo)
        )
        SELECT m.nombre_municipio AS municipio, m.nombre_departamento AS departamento, ${PRONOSTICO}
        FROM pred_pronostico p JOIN dim_municipio m USING (id_municipio) JOIN cult c USING (id_cultivo) JOIN elegido USING (anio), tope
        WHERE ${DE_LA_VERSION} AND p.escenario = 'Neutral' AND p.rendimiento_predicho <= tope.techo
        ORDER BY p.rendimiento_predicho ${args.orden === "ASC" ? "ASC" : "DESC"} LIMIT $2`,
        [nombre, limite(args.limite, 5, 15)]);
      return filas.length
        ? { ranking: filas, nota: "Se excluyen valores muy por encima de lo registrado para el cultivo: suelen venir de errores de reporte." }
        : sinDatos("No hay pronósticos para ese cultivo.");
    },
  },
  {
    name: "resumen_general",
    description: "Cobertura de la plataforma, años de los datos y precisión medida del modelo.",
    input_schema: esquema({}),
    async ejecutar() {
      const [r] = await consultar(`
        SELECT p.*, f.periodo AS anios_produccion_real, v.metricas_json->'modelo' AS precision_modelo,
               v.metricas_json->'referencias' AS precision_de_metodos_simples, v.metricas_json->'validacion' AS validacion,
               v.metricas_json->'a_dos_anios' AS precision_a_dos_anios, v.metricas_json->'anios_datos'->1 AS entrenado_con_cosechas_hasta
        FROM (SELECT COUNT(DISTINCT id_municipio)::int AS municipios, COUNT(DISTINCT id_cultivo)::int AS cultivos,
                     COUNT(DISTINCT (id_municipio, id_cultivo))::int AS combinaciones, ARRAY_AGG(DISTINCT anio) AS anios_pronosticados
              FROM pred_pronostico p WHERE ${DE_LA_VERSION}) p
        CROSS JOIN (SELECT MIN(t.anio) || '-' || MAX(t.anio) AS periodo
                    FROM fact_produccion_agricola f JOIN dim_tiempo t USING (id_tiempo)) f
        LEFT JOIN model_version v ON v.id_version = ${VERSION_ACTIVA}`);
      return { ...r, nota: "precision_modelo y precision_de_metodos_simples son de pronósticos a un año de la última cosecha con que se entrenó el modelo (entrenado_con_cosechas_hasta); los que van a dos años se juzgan con precision_a_dos_anios. Para medir la precisión, el modelo se entrenó solo con los años anteriores al que pronostica. No es una prueba completamente ciega: los resultados del último año de prueba estaban a la vista mientras se comparaban diseños. mae es el error medio en t/ha." };
    },
  },
  {
    name: "buscar_clima",
    description: "Clima de hoy, próximos tres días y clima de los últimos seis meses de un municipio, comparado con lo normal: dice si hubo sequía.",
    input_schema: esquema({ municipio }, ["municipio"]),
    ejecutar: (args) => conMunicipio(args.municipio, async (m) => {
      const [actual, meses] = await Promise.all([climaActual(m), consultar(`
        SELECT t.anio, t.mes, ROUND(c.precipitacion_mm::numeric)::float8 AS lluvia_mm,
               ROUND(c.precipitacion_normal_mm::numeric)::float8 AS lluvia_normal_mm,
               ROUND(c.temperatura_media_c::numeric, 1)::float8 AS temperatura_media_c, c.spi_3, c.clase_spi
        FROM fact_clima_municipio c JOIN dim_tiempo t USING (id_tiempo)
        WHERE c.id_municipio = $1 ORDER BY t.fecha DESC LIMIT 6`, [m.id_municipio])]);
      return {
        municipio: m.nombre_municipio, departamento: m.nombre_departamento,
        clima_actual: actual,
        clima_mensual: meses.map(({ spi_3, clase_spi, ...m }) => ({ ...m, estado_ultimos_3_meses: claseSequia(spi_3, clase_spi) })),
        nota: meses.length
          ? "El clima mensual es histórico y se estima con satélite y normales del IDEAM: no lo presentes como el clima de hoy ni como medido en el lugar. El estado compara la lluvia de tres meses con la normal."
          : "No hay clima mensual cargado para este municipio.",
      };
    }),
  },
  {
    name: "buscar_precios",
    description: "Precio promedio del último mes de los productos de un cultivo en las centrales de abastos, comparado con el de hace un año. Para el precio de estos días usa precio_del_dia.",
    input_schema: esquema({ cultivo }, ["cultivo"]),
    async ejecutar(args) {
      const nombre = clave(args.cultivo);
      if (!nombre) return sinDatos("Falta el cultivo.");
      const filas = await preciosDelMes(nombre);
      return filas.length
        ? { precios: filas, nota: "Precio al que se vende en las centrales de abastos (SIPSA, DANE). No es lo que recibe quien produce en la finca." }
        : sinDatos("No hay precios mayoristas para ese cultivo.");
    },
  },
  {
    name: "precio_del_dia",
    description: "Último precio mayorista de un producto en cada mercado, con su fecha, su cambio y lo que se espera en los próximos días hábiles.",
    input_schema: esquema({
      producto: { type: "string", description: "Producto como lo diría una persona: \"papa criolla\", \"tomate\"" },
      mercado: { type: "string", description: "Ciudad, central o departamento (opcional)" },
    }, ["producto"]),
    async ejecutar(args) {
      if (!clave(args.producto)) return sinDatos("Falta el producto.");
      const filas = await buscarNombre(args.producto, (buscar) => listaPrecios({ buscar, orden: "precio" }), (f) => f.producto.nombre);
      if (!filas.length) {
        const mensuales = await preciosDelMes(clave(args.producto));
        if (mensuales.length) {
          return {
            precios_del_mes: mensuales,
            nota: `Ese producto no está entre los que el DANE reporta cada día: es el promedio del mes, no el precio de hoy. Dilo y menciona el mes. No hay pronóstico de este precio. ${NO_ES_DE_LA_FINCA}`,
          };
        }
        /* «Tomate chonto» no está, pero sí «Tomate»: se ofrece en lugar de decir solo que no. */
        const parecidas = await buscarNombre(clave(args.producto).split(" ")[0], (buscar) => listaPrecios({ buscar }), (f) => f.producto.nombre);
        const nombres = [...new Set(parecidas.map((f) => f.producto.nombre))];
        return {
          ...sinDatos(`No hay precios recientes con ese nombre: solo están los productos que el DANE reporta cada día.${nombres.length ? " Di que ese no está y ofrece los parecidos." : ""}`),
          ...(nombres.length && { productos_parecidos: nombres }),
        };
      }

      const elegidas = clave(args.mercado) ? await preciosEn(filas, args.mercado) : filas;
      if (!elegidas.length) {
        return { ...sinDatos("No encontré ese mercado entre los que reportaron ese producto en los últimos 30 días."), mercados_que_si_lo_reportan: [...new Set(filas.map((f) => f.mercado.nombre))] };
      }
      if (elegidas.length > MAXIMO_DETALLE) {
        const productos = Object.values(Object.groupBy(elegidas, (f) => f.producto.nombre));
        return {
          productos: productos.slice(0, 10).map((fs) => ({
            producto: fs[0].producto.nombre, mercados: fs.length, mas_barato: precioCorto(fs[0]), mas_caro: precioCorto(fs.at(-1)),
          })),
          productos_sin_mostrar: Math.max(0, productos.length - 10),
          nota: `${NO_ES_DE_LA_FINCA} Son el mercado más barato y el más caro de cada producto. Ofrece consultar un producto en un mercado para ver su cambio y su pronóstico.`,
        };
      }
      const pronosticos = await Promise.all(elegidas.slice(0, MAXIMO_PRONOSTICOS).map(pronosticoDe));
      return {
        precios: elegidas.map((f, i) => ({
          producto: f.producto.nombre, ...precioCorto(f), minimo_del_dia: f.minimo, maximo_del_dia: f.maximo,
          cambio_frente_al_dato_anterior: cambioDe(f.cambio_dia), cambio_en_una_semana: cambioDe(f.cambio_semana), cambio_en_un_mes: cambioDe(f.cambio_mes),
          ...(i < MAXIMO_PRONOSTICOS && { pronostico: pronosticos[i] }),
        })),
        nota: `${NO_ES_DE_LA_FINCA} Los pronósticos son de Alpa, a diez días hábiles como máximo; di su rango. Un salto por clima, paros o cierre de vías no se anticipa.${
          elegidas.length > MAXIMO_PRONOSTICOS ? ` Solo se consultó el pronóstico de los ${MAXIMO_PRONOSTICOS} primeros: los demás también pueden tener.` : ""}`,
      };
    },
  },
  {
    name: "precio_insumo",
    description: "Último precio en pesos de un insumo agrícola: fertilizantes, herbicidas, semillas, jornales, arriendos o servicios, en un departamento o en todo el país.",
    input_schema: esquema({
      insumo: { type: "string", description: "Nombre del insumo: \"urea\", \"glifosato\", \"jornal\"" },
      departamento: { type: "string", description: "Departamento (opcional)" },
    }, ["insumo"]),
    async ejecutar(args) {
      if (!clave(args.insumo)) return sinDatos("Falta el insumo.");
      const departamento = clave(args.departamento) ? await departamentoLlamado(args.departamento) : null;
      if (clave(args.departamento) && !departamento) return sinDatos("No encontré ese departamento.");
      /* El DANE llama «material de propagación» a las semillas, y casi ninguna lo dice en su nombre. */
      const semilla = /\bsemillas?\b/.test(clave(args.insumo));
      const nombre = semilla ? clave(args.insumo).replace(/\bsemillas?\b/, " ") : args.insumo;
      const todas = await buscarNombre(nombre, (buscar) => listaInsumos({ buscar, tipo: semilla ? "material de propagación" : null, departamento: departamento?.id ?? null }),
        (f) => `${f.insumo.nombre} ${f.insumo.presentacion ?? ""} ${f.insumo.tipo}`);
      const filas = todas.slice(0, MAXIMO_DETALLE);
      if (!filas.length) return sinDatos(`No hay precios de ese insumo en los últimos doce meses${departamento ? ` en ${departamento.nombre}` : ""}.`);
      return {
        donde: departamento?.nombre ?? "Todo el país",
        insumos: filas.map((f) => ({
          insumo: f.insumo.nombre, presentacion: f.insumo.presentacion, tipo: f.insumo.tipo, mes: f.mes,
          ...(departamento ? { precio_cop: f.minimo, cambio_en_un_anio: cambioDe(f.cambio_anual) }
            : { departamentos_con_precio: f.departamentos, precio_mas_bajo_cop: f.minimo, precio_mas_alto_cop: f.maximo }),
        })),
        insumos_sin_mostrar: todas.length - filas.length,
        nota: "Precio promedio del mes (SIPSA-I, DANE), en pesos de ese mes y sin descontar la inflación. Di siempre el mes y la presentación: no se comparan presentaciones distintas.",
      };
    },
  },
  {
    name: "municipios_en_sequia",
    description: "Cuántos municipios están en sequía y cuáles son los más secos, en el país o en un departamento, según la lluvia de los últimos tres meses.",
    input_schema: esquema({
      departamento: { type: "string", description: "Departamento (opcional)" },
      limite: { type: "integer", description: "Cuántos municipios nombrar (por defecto 10, máximo 20)" },
    }),
    async ejecutar(args) {
      const departamento = clave(args.departamento) ? await departamentoLlamado(args.departamento) : null;
      if (clave(args.departamento) && !departamento) return sinDatos("No encontré ese departamento.");
      const [r] = await consultar(`
        WITH u AS (SELECT t.id_tiempo, t.anio, t.mes FROM dim_tiempo t
                   WHERE EXISTS (SELECT 1 FROM fact_clima_municipio c WHERE c.id_tiempo = t.id_tiempo) ORDER BY t.fecha DESC LIMIT 1),
        x AS (SELECT m.id_municipio, m.nombre_municipio, m.nombre_departamento, s.spi_3, s.clase_spi, u.anio, u.mes
              FROM u JOIN fact_clima_municipio s ON s.id_tiempo = u.id_tiempo JOIN dim_municipio m ON m.id_municipio = s.id_municipio
              WHERE $1::text IS NULL OR m.id_departamento = $1)
        SELECT MIN(anio) AS anio, MIN(mes) AS mes, COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE spi_3 <= ${SPI_SEQUIA}))::int AS en_sequia,
               (COUNT(*) FILTER (WHERE spi_3 <= ${SPI_EXTREMA}))::int AS en_sequia_extrema,
               (SELECT json_agg(s ORDER BY s.spi_3, s.id_municipio) FROM (
                  SELECT * FROM x WHERE spi_3 <= ${SPI_SEQUIA} ORDER BY spi_3, id_municipio LIMIT $2) s) AS secos
        FROM x`, [departamento?.id ?? null, limite(args.limite, 10, 20)]);
      if (!r.total) return sinDatos("No hay datos de lluvia por municipio.");
      return {
        donde: departamento?.nombre ?? "Todo el país", mes_del_dato: `${r.anio}-${String(r.mes).padStart(2, "0")}`,
        municipios_con_dato: r.total, en_sequia: r.en_sequia, de_ellos_en_sequia_extrema: r.en_sequia_extrema,
        mas_secos: (r.secos ?? []).map((m) => ({
          municipio: titulo(m.nombre_municipio), departamento: titulo(m.nombre_departamento), spi_3: redondear(m.spi_3), estado: claseSequia(m.spi_3, m.clase_spi),
        })),
        nota: "Hay sequía con un SPI-3 de -1 o menos: en tres meses llovió mucho menos de lo normal para esa época. Se estima con satélite (CHIRPS) y es lluvia ya observada: no es una alerta ni un pronóstico de pérdida de cosechas. Di el mes del dato.",
      };
    },
  },
  {
    name: "comparar_municipios",
    description: "Rendimiento esperado de dos a cinco municipios, cultivo por cultivo.",
    input_schema: esquema({
      municipios: { type: "array", items: { type: "string" }, description: "De dos a cinco nombres de municipio" },
      cultivo: { ...cultivo, description: "Cultivo a comparar (opcional)" },
    }, ["municipios"]),
    async ejecutar(args) {
      const nombres = (Array.isArray(args.municipios) ? args.municipios : []).slice(0, 5);
      if (nombres.length < 2) return sinDatos("Se necesitan al menos dos municipios para comparar.");
      const encontrados = await Promise.all(nombres.map(async (nombre) => ({ nombre, ...await conMunicipio(nombre, (m) => ({ id: m.id_municipio })) })));
      const dudosos = encontrados.filter((e) => !e.id);
      if (dudosos.length) return { sin_comparar: dudosos };

      /* Solo sirven los cultivos que tienen al menos dos de los municipios pedidos. */
      const filas = await consultar(`
        WITH ${CULTIVO(2)}, ${ANIO()}, comunes AS (
          SELECT m.nombre_municipio AS municipio, m.nombre_departamento AS departamento, ${PRONOSTICO},
                 COUNT(*) OVER (PARTITION BY p.id_cultivo) AS cuantos
          FROM pred_pronostico p JOIN dim_municipio m USING (id_municipio) JOIN cult c USING (id_cultivo) JOIN elegido USING (anio)
          WHERE ${DE_LA_VERSION} AND p.escenario = 'Neutral' AND p.id_municipio = ANY($1)
        )
        SELECT municipio, departamento, cultivo, anio, rendimiento_esperado_t_ha, rango_bajo, rango_alto
        FROM comunes WHERE cuantos > 1 ORDER BY cuantos DESC, cultivo, rendimiento_esperado_t_ha DESC`,
        [encontrados.map((e) => e.id), clave(args.cultivo) || null]);
      if (!filas.length) return sinDatos("Esos municipios no tienen pronósticos de un mismo cultivo para comparar.");

      /* Cultivos completos, hasta unas veinte filas. */
      const cultivos = [...new Set(filas.map((f) => f.cultivo))];
      const mostrados = new Set(cultivos.slice(0, Math.floor(20 / nombres.length)));
      return {
        comparacion: filas.filter((f) => mostrados.has(f.cultivo)),
        cultivos_sin_mostrar: cultivos.filter((c) => !mostrados.has(c)).length,
        nota: "Compara municipios dentro de un mismo cultivo. Si hay cultivos sin mostrar, dilo y ofrece comparar uno en particular.",
      };
    },
  },
  {
    name: "proyectar_escenario",
    description: "Pronóstico de un municipio y cultivo en un año normal, con El Niño y con La Niña.",
    input_schema: esquema({
      municipio, cultivo,
      anio: { type: "integer", description: "Año de cosecha; solo si el usuario lo menciona" },
    }, ["municipio", "cultivo"]),
    async ejecutar(args) {
      const nombre = clave(args.cultivo);
      if (!args.municipio || !nombre) return sinDatos("Faltan el municipio y el cultivo.");
      const anio = Math.min(Number.parseInt(args.anio, 10) || 0, ANIO_MAX) || null;
      return conMunicipio(args.municipio, async (m) => {
        const filas = await consultar(`
          WITH ${CULTIVO(2)}, ${ANIO("$3", "El Niño")}
          SELECT p.escenario, ${PRONOSTICO}
          FROM pred_pronostico p JOIN cult c USING (id_cultivo) JOIN elegido USING (anio)
          WHERE ${DE_LA_VERSION} AND p.id_municipio = $1 ORDER BY p.escenario`,
          [m.id_municipio, nombre, anio]);
        if (!filas.length) return sinDatos("No hay pronóstico para esa combinación de municipio y cultivo.");
        const usado = filas[0].anio;
        const otroAnio = anio > usado ? `No hay pronóstico para el año pedido; el más cercano es ${usado}. Dilo antes de dar las cifras. ` : "";
        return {
          municipio: m.nombre_municipio, departamento: m.nombre_departamento, escenarios: filas,
          nota: `${otroAnio}Pronóstico para la cosecha de ${usado}. Menciona ese año en la respuesta.`,
        };
      });
    },
  },
  {
    name: "recomendar_cultivo",
    description: "Cultivos con más área cosechada en un municipio, con su rendimiento, su variación entre años, el pronóstico y la aptitud del suelo.",
    input_schema: esquema({ municipio, limite: { type: "integer", description: "Cuántos cultivos (por defecto 5, máximo 8)" } }, ["municipio"]),
    ejecutar: (args) => conMunicipio(args.municipio, async (m) => {
      const filas = await consultar(`
        WITH ${ANIO()}, hist AS (
          SELECT f.id_cultivo, SUM(f.area_cosechada_ha) / COUNT(DISTINCT t.anio) AS area, MIN(t.anio) || '-' || MAX(t.anio) AS periodo,
                 AVG(${RENDIMIENTO_REAL}) AS promedio, STDDEV(${RENDIMIENTO_REAL}) AS desviacion
          FROM fact_produccion_agricola f JOIN dim_tiempo t USING (id_tiempo)
          WHERE f.id_municipio = $1 GROUP BY f.id_cultivo
        )
        SELECT c.nombre_cultivo AS cultivo, c.tipo_ciclo AS ciclo,
               h.periodo, ROUND(h.area::numeric)::float8 AS hectareas_cosechadas_por_anio,
               ROUND(h.promedio::numeric, 2)::float8 AS rendimiento_promedio_t_ha,
               ROUND((h.desviacion / NULLIF(h.promedio, 0) * 100)::numeric)::float8 AS variacion_entre_anios_pct,
               p.anio AS anio_pronostico, ROUND(p.rendimiento_predicho::numeric, 2)::float8 AS pronostico_t_ha,
               COALESCE(a.clase_aptitud, 'sin dato') AS aptitud_suelo_upra, a.alcance AS aptitud_evaluada_para
        FROM hist h
        JOIN dim_cultivo c USING (id_cultivo)
        LEFT JOIN pred_pronostico p ON ${DE_LA_VERSION} AND p.escenario = 'Neutral' AND p.anio = (SELECT anio FROM elegido)
             AND p.id_municipio = $1 AND p.id_cultivo = h.id_cultivo
        LEFT JOIN fact_aptitud_suelo a ON a.id_municipio = $1 AND a.id_cultivo = h.id_cultivo
        ORDER BY h.area DESC NULLS LAST LIMIT $2`,
        [m.id_municipio, limite(args.limite, 5, 8)]);
      if (!filas.length) return sinDatos("No hay registros de producción para ese municipio.");
      return {
        municipio: m.nombre_municipio, departamento: m.nombre_departamento, cultivos_principales: filas,
        nota: "Ordenados por lo que más se cosecha allí; las hectáreas son el promedio por año del periodo. No recomiendes un cultivo por tener más t/ha que otro: cada uno tiene su escala. Guíate por lo que más se siembra, la estabilidad y la aptitud del suelo si hay dato. La aptitud vale solo para la variedad o el sistema evaluado: dilo si no es todo el cultivo.",
      };
    }),
  },
];

const POR_NOMBRE = new Map(HERRAMIENTAS.map((h) => [h.name, h]));

/* Ejecuta una herramienta y devuelve su resultado como texto. Un fallo se cuenta al modelo sin detalles internos. */
export async function ejecutar(nombre, args) {
  const herramienta = POR_NOMBRE.get(nombre);
  try {
    return JSON.stringify(herramienta ? await herramienta.ejecutar(args ?? {}) : { error: "Esa herramienta no existe." });
  } catch (err) {
    log("error", "asistente_herramienta", { herramienta: nombre, codigo: err.code, detalle: err.message });
    return JSON.stringify({ error: "No se pudo consultar la base de datos en este momento." });
  }
}
