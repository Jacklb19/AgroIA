import { ANIO_MAX } from "../api.js";
import { consultar } from "../db.js";
import { log } from "../log.js";
import { ANIO_PROXIMO, RENDIMIENTO_REAL, TECHO_CREIBLE, VERSION_ACTIVA, titulo } from "../modelo.js";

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

/* Año de los pronósticos: el próximo sin cifra oficial, como en las páginas, o el más cercano al pedido. Un pedido de un año
   ya publicado no cuenta: el modelo de lenguaje a veces lo inventa. */
const ANIO = (pedido = "NULL", escenario = "Neutral") => `
  elegido AS (
    SELECT anio FROM pred_pronostico
    WHERE id_version = ${VERSION_ACTIVA} AND tipo = 'pronostico' AND escenario = '${escenario}'
    GROUP BY anio ORDER BY ABS(anio - GREATEST(${pedido}::int, ${ANIO_PROXIMO})) LIMIT 1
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
               v.metricas_json->'referencias' AS precision_de_metodos_simples, v.metricas_json->'validacion' AS validacion
        FROM (SELECT COUNT(DISTINCT id_municipio)::int AS municipios, COUNT(DISTINCT id_cultivo)::int AS cultivos,
                     COUNT(DISTINCT (id_municipio, id_cultivo))::int AS combinaciones, ARRAY_AGG(DISTINCT anio) AS anios_pronosticados
              FROM pred_pronostico p WHERE ${DE_LA_VERSION}) p
        CROSS JOIN (SELECT MIN(t.anio) || '-' || MAX(t.anio) AS periodo
                    FROM fact_produccion_agricola f JOIN dim_tiempo t USING (id_tiempo)) f
        LEFT JOIN model_version v ON v.id_version = ${VERSION_ACTIVA}`);
      return { ...r, nota: "Para medir la precisión, el modelo se entrenó solo con los años anteriores al que pronostica. No es una prueba completamente ciega: los resultados del último año de prueba estaban a la vista mientras se comparaban diseños. mae es el error medio en t/ha." };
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
               ROUND(c.temperatura_media_c::numeric, 1)::float8 AS temperatura_media_c, c.clase_spi AS estado_ultimos_3_meses
        FROM fact_clima_municipio c JOIN dim_tiempo t USING (id_tiempo)
        WHERE c.id_municipio = $1 ORDER BY t.fecha DESC LIMIT 6`, [m.id_municipio])]);
      return {
        municipio: m.nombre_municipio, departamento: m.nombre_departamento,
        clima_actual: actual,
        clima_mensual: meses,
        nota: meses.length
          ? "El clima mensual es histórico y se estima con satélite y normales del IDEAM: no lo presentes como el clima de hoy ni como medido en el lugar. El estado compara la lluvia de tres meses con la normal."
          : "No hay clima mensual cargado para este municipio.",
      };
    }),
  },
  {
    name: "buscar_precios",
    description: "Precio mayorista de los productos de un cultivo en las centrales de abastos (pesos por kilo), con el de hace un año.",
    input_schema: esquema({ cultivo }, ["cultivo"]),
    async ejecutar(args) {
      const nombre = clave(args.cultivo);
      if (!nombre) return sinDatos("Falta el cultivo.");
      const filas = await consultar(`
        WITH ${CULTIVO(1)}, precio AS (
          SELECT r.nombre_producto AS producto, t.fecha, AVG(p.precio_promedio_cop_kg) AS cop, COUNT(DISTINCT p.id_central)::int AS mercados
          FROM fact_precios_mayoristas p JOIN dim_producto_mayorista r USING (id_producto) JOIN dim_tiempo t USING (id_tiempo)
          WHERE r.id_cultivo IN (SELECT id_cultivo FROM cult) GROUP BY 1, 2
        )
        SELECT a.producto, to_char(a.fecha, 'YYYY-MM') AS mes, ROUND(a.cop)::float8 AS precio_promedio_cop_kg, a.mercados,
               ROUND(h.cop)::float8 AS hace_un_anio_cop_kg
        FROM precio a LEFT JOIN precio h ON h.producto = a.producto AND h.fecha = a.fecha - INTERVAL '1 year'
        WHERE a.fecha = (SELECT MAX(fecha) FROM precio) ORDER BY a.mercados DESC, a.producto LIMIT 10`, [nombre]);
      return filas.length
        ? { precios: filas, nota: "Precio al que se vende en las centrales de abastos (SIPSA, DANE). No es lo que recibe quien produce en la finca." }
        : sinDatos("No hay precios mayoristas para ese cultivo.");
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
