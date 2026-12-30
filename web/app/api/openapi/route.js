/* Descripción OpenAPI de la API pública. El acuerdo del piloto se explica en docs/alpa/contrato-api.md.
   Las pruebas comparan cada respuesta real con estos esquemas: un campo sin describir o de otro tipo las hace fallar. */

const texto    = { type: "string" };
const entero   = { type: "integer" };
const numero   = { type: "number" };
const booleano = { type: "boolean" };
const cierto   = { type: "boolean", const: true };
const falso    = { type: "boolean", const: false };
const nulo     = (tipo) => ({ ...tipo, type: [tipo.type, "null"] });
const lista    = (items) => ({ type: "array", items });
const uno      = (...opciones) => ({ oneOf: opciones });
const oNulo    = (esquema) => uno(esquema, { type: "null" });
const ref      = (nombre) => ({ $ref: `#/components/schemas/${nombre}` });
const json     = (schema) => ({ "application/json": { schema } });

/* Objeto con todos sus campos obligatorios, salvo los que se nombren como opcionales. */
const objeto = (properties, opcionales = []) =>
  ({ type: "object", properties, required: Object.keys(properties).filter((c) => !opcionales.includes(c)) });

const DIVIPOLA = { ...texto, pattern: "^\\d{5}$", example: "73268", description: "Código DIVIPOLA de cinco dígitos, como texto" };
const ANIO     = { ...entero, minimum: 2000, maximum: 2100, example: 2027 };
const DEPTO    = { ...texto, pattern: "^\\d{2}$", example: "73", description: "Código DIVIPOLA del departamento, de dos dígitos, como texto" };
const FECHA    = { ...texto, format: "date" };
const DE_BD    = { ...cierto, description: "La respuesta salió de la base de datos" };

const q = (name, description, schema = texto, required = false) => ({ name, in: "query", required, description, schema });
const cuerpo = (schema) => ({ required: true, content: json(schema) });

const con = (description, schema) => ({ description, content: json(schema) });
const ERROR = {
  "400": con("Entrada inválida: el mensaje dice qué corregir", ref("Error")),
  "413": con("El cuerpo de la petición es demasiado grande", ref("Error")),
  "500": con("Fallo interno", ref("Error")),
  "503": con("PostgreSQL no disponible", ref("Error")),
};
const errores = (...codigos) => Object.fromEntries([...codigos, "500", "503"].map((c) => [c, ERROR[c]]));

const SPEC = {
  openapi: "3.1.0",
  info: {
    title:       "API de Alpa",
    description: "Pronósticos de rendimiento por municipio y cultivo a partir de datos abiertos de Colombia, con su rango, la evidencia que los respalda y la prioridad de revisión. Toda cifra sale de la base de datos; si no hay dato, la respuesta lo dice.",
    version:     "4.0.0",
  },
  servers: [{ url: "/api", description: "Servidor actual" }],
  tags: [
    { name: "Pronóstico", description: "Rendimiento esperado, comparaciones y escenarios" },
    { name: "Datos",      description: "Fuentes, cobertura, precios y clima" },
    { name: "Asistente",  description: "Preguntas en lenguaje natural sobre los mismos datos" },
    { name: "Sistema",    description: "Estado del servicio y versión del modelo" },
  ],
  paths: {
    "/health": { get: { tags: ["Sistema"], summary: "Estado de la web y de PostgreSQL", responses: {
      "200": con("Todo responde", objeto({ ok: cierto, version: { ...texto, description: "Commit desplegado" } })),
      "500": ERROR["500"],
      "503": con("PostgreSQL no disponible", objeto({ ok: falso, version: texto })),
    } } },
    "/modelo": { get: {
      tags: ["Sistema"], summary: "Versión activa del modelo: métricas, procedencia, años con pronóstico y fase de El Niño / La Niña",
      responses: { "200": con("Versión activa, o sin_modelo: true si no hay ninguna", uno(ref("Modelo"), ref("SinModelo"))), ...errores() },
    } },
    "/resumen": { get: { tags: ["Datos"], summary: "Cobertura: municipios, cultivos, combinaciones y años de producción", responses: {
      "200": con("Cifras de cobertura", objeto({
        fromDB: DE_BD, municipios: entero, cultivos: entero, combinaciones: entero,
        anio_desde: nulo(entero), anio_hasta: nulo(entero), registros: entero,
        municipios_sin_pronostico: { ...entero, description: "Municipios del país que no tienen ningún pronóstico" },
        departamentos_sin_pronostico: { ...lista(texto), description: "Departamentos sin ningún municipio con pronóstico" },
      })),
      ...errores(),
    } } },
    "/municipios": { get: { tags: ["Datos"], summary: "Municipios con pronóstico", responses: {
      "200": con("Lista ordenada por nombre", lista(objeto({ id: DIVIPOLA, nombre: texto, departamento: texto }))), ...errores(),
    } } },
    "/cultivos": { get: {
      tags: ["Datos"], summary: "Cultivos con pronóstico; con muni, solo los de ese municipio",
      parameters: [q("muni", "Municipio", DIVIPOLA)],
      responses: { "200": con("Lista ordenada por nombre", lista(ref("Cultivo"))), ...errores("400") },
    } },
    "/prediccion": { post: {
      tags: ["Pronóstico"], summary: "Pronóstico de un municipio, cultivo y año, con rango, escenarios, historia, evidencia y prioridad de revisión",
      requestBody: cuerpo(objeto({ id_municipio: DIVIPOLA, id_cultivo: entero, anio: ANIO })),
      responses: {
        "200": con("Pronóstico, o sin_datos: true si no hay para esa combinación", uno(ref("Prediccion"), ref("SinDatos"))),
        ...errores("400", "413"),
      },
    } },
    "/prioridades": { get: {
      tags: ["Pronóstico"], summary: "Qué pronósticos revisar primero: los que cumplen la regla de prioridad y luego los de mayor caída esperada",
      parameters: [
        q("departamento", "Departamento; si falta, todo el país", DEPTO), q("cultivo", "id_cultivo; si falta, todos", entero),
        q("anio", "Año del pronóstico; si falta, todos", ANIO), q("limite", "Cuántas filas", { ...entero, minimum: 1, maximum: 100, default: 20 }),
      ],
      responses: {
        "200": con("Un pronóstico neutral por fila. Es un orden, no un puntaje: el área y la lluvia reciente son contexto y no lo cambian", objeto({
          fromDB: DE_BD,
          conteo: {
            ...objeto({ revisar: entero, monitorear: entero, sin_evidencia: entero, total: entero }),
            description: "Pronósticos de cada prioridad con ese filtro; los que no tienen evidencia suficiente se cuentan, pero no aparecen en filas",
          },
          filas: lista(objeto({
            municipio: ref("Municipio"), cultivo: ref("Cultivo"), anio: ANIO, yhat: numero, low: numero, high: numero,
            cambio_pct: { ...nulo(numero), description: "Cambio esperado frente a la referencia, en %" },
            ultimo_real: ref("UltimoReal"),
            area: { ...oNulo(objeto({ ha: numero, anio: entero })), description: "Área cosechada más reciente de ese cultivo en el municipio" },
            sequia: {
              ...oNulo(objeto({ spi_3: numero, clase: texto, anio: entero, mes: entero })),
              description: "Lluvia reciente en el último mes cargado (SPI-3: lluvia de tres meses frente a lo normal); clase va de sequía extrema a muy húmedo",
            },
            prioridad_revision: ref("PrioridadRevision"),
          })),
        })),
        ...errores("400"),
      },
    } },
    "/comparativo": { get: {
      tags: ["Pronóstico"], summary: "El mismo cultivo en los municipios del departamento",
      parameters: [q("muni", "Municipio", DIVIPOLA, true), q("cultivo", "id_cultivo", entero, true), q("anio", "Año", ANIO, true)],
      responses: {
        "200": con("Los seis de mayor rendimiento y siempre el municipio consultado", objeto({
          fromDB: DE_BD, departamento: nulo(texto), total: entero, posicion: nulo(entero),
          filas: lista(objeto({
            id: DIVIPOLA, municipio: texto, rendimiento: numero, actual: booleano,
            cambio_pct: { ...nulo(numero), description: "Frente a la referencia de ese municipio, en %" },
            referencia_t_ha: nulo(numero), referencia_anio: nulo(entero), ultimo_real: ref("UltimoReal"),
          })),
        })),
        ...errores("400"),
      },
    } },
    "/cultivo": { get: {
      tags: ["Pronóstico"], summary: "Sin id, los cultivos con pronóstico; con id, la serie nacional, los mejores municipios y los cambios",
      parameters: [q("id", "id_cultivo", entero), q("anio", "Año del pronóstico; si falta, el próximo sin cifra oficial", ANIO)],
      responses: {
        "200": con("Lista de cultivos o detalle de uno", uno(
          lista(objeto({ id: entero, nombre: texto, municipios: entero })),
          objeto({
            fromDB: DE_BD, anio: nulo(entero),
            serie: lista(objeto({
              anio: entero, real: nulo(numero), municipios: entero, backtest: nulo(numero), pronostico: nulo(numero), low: nulo(numero), high: nulo(numero),
            }, ["real", "municipios", "backtest", "pronostico", "low", "high"])),
            top: lista(objeto({ municipio: texto, rendimiento: numero })),
            cambios: objeto({ sube: entero, baja: entero, estable: { ...entero, description: "Cambio de hasta 3 %" }, total: { ...entero, description: "Municipios con pronóstico y referencia" } }),
          }),
        )),
        ...errores("400"),
      },
    } },
    "/mapa": { get: {
      tags: ["Pronóstico"], summary: "Cambio esperado por municipio frente al último rendimiento que aceptó el modelo",
      parameters: [q("anio", "Año del pronóstico; si falta, el próximo sin cifra oficial", ANIO)],
      responses: {
        "200": con("Un punto por municipio", objeto({
          fromDB: DE_BD, anio: nulo(entero),
          puntos: lista(objeto({
            municipio: texto, departamento: texto, lat: numero, lon: numero, cambio: { ...numero, description: "Mediana de sus cultivos, en %" },
            cultivos: entero, tendencia: { ...texto, enum: ["sube", "estable", "baja"], description: "estable: cambio de hasta 3 %" },
          })),
          resumen: objeto({ sube: entero, estable: entero, baja: entero, total: entero }),
        })),
        ...errores("400"),
      },
    } },
    "/recomendacion": { post: {
      tags: ["Pronóstico"], summary: "Orientaciones: aptitud del suelo (UPRA) y lluvia de la región con la fase actual de El Niño / La Niña (NOAA y CHIRPS)",
      requestBody: cuerpo(objeto({ id_municipio: DIVIPOLA, id_cultivo: entero })),
      responses: {
        "200": con("Orientaciones, o sin_datos: true si el cultivo no existe", uno(
          objeto({
            fromDB: DE_BD, cultivo: texto, aptitud: nulo(texto), enso: nulo(texto),
            region: { ...nulo(texto), description: "Región natural; se asigna por departamento completo" },
            recomendaciones: lista(objeto({
              tipo: { ...texto, enum: ["suelo", "clima"] }, alerta: booleano, titulo: texto, detalle: texto, fuente: texto,
            }, ["alerta"])),
          }),
          objeto({ fromDB: DE_BD, sin_datos: cierto, recomendaciones: { ...lista({}), maxItems: 0 } }),
        )),
        ...errores("400", "413"),
      },
    } },
    "/economia": { get: { tags: ["Datos"], summary: "Índice de precios de insumos (IPIA) y precios mayoristas (SIPSA)", responses: {
      "200": con("Índice por mes, último valor de cada insumo y precios mayoristas del último mes", objeto({
        fromDB: DE_BD,
        indice: lista(objeto({ periodo: texto, anio: entero, mes: entero, fertilizantes: nulo(numero), agroquimicos: nulo(numero) })),
        insumos: lista(objeto({
          clave: texto, nombre: texto, grupo: texto, actual: numero, cambio_12m: nulo(numero), desde_maximo: nulo(numero), fecha: FECHA,
        })),
        mayoristas: objeto({
          periodo: nulo(texto), ciudades: lista(texto),
          productos: lista(objeto({ producto: texto, cultivo: { ...nulo(texto), description: "Cultivo de la EVA al que corresponde" }, promedio: nulo(numero), minimo: nulo(numero), maximo: nulo(numero), centrales: entero })),
        }),
      })),
      ...errores(),
    } } },
    "/catalogo": { get: { tags: ["Datos"], summary: "Fuentes abiertas, sus filas y la fecha en que estaban disponibles", responses: {
      "200": con("Fuentes registradas por el ETL y, para el resto, una lista fija. También responde con PostgreSQL caído, con filas en null", lista(objeto({
        id: texto, titulo: texto, entidad: texto, uri: texto,
        filas: { ...nulo(entero), description: "Sin contar datos sintéticos; null si no se sabe" },
        periodo: nulo(texto), fecha_disponible: nulo(FECHA),
      }))),
      "500": ERROR["500"],
    } } },
    "/calidad": { get: { tags: ["Datos"], summary: "Completitud y duplicados de la última extracción de cada fuente", responses: {
      "200": con("Un reporte por fuente", objeto({
        mensaje: { ...texto, description: "Solo si aún no hay reportes" },
        reportes: lista(objeto({
          fuente: texto, uri: texto, filas: nulo(entero), columnas: entero, completitud_media: nulo(numero), duplicados: nulo(entero), extraido_at: FECHA,
        })),
      }, ["mensaje"])),
      ...errores(),
    } } },
    "/clima/actual": { get: {
      tags: ["Datos"], summary: "Clima de hoy en el municipio (Open-Meteo)",
      parameters: [q("id", "Municipio", DIVIPOLA, true)],
      responses: {
        "200": con("Clima en el centro del municipio", objeto({
          municipio: texto, departamento: texto, fuente: texto,
          actual: objeto({ temperatura_c: numero, humedad_pct: numero, precipitacion_mm: numero, viento_kmh: numero, es_de_dia: booleano }),
        }, ["actual"])),
        ...errores("400"),
        "404": con("Municipio sin coordenadas", ref("Error")),
        "502": con("Open-Meteo no respondió", ref("Error")),
      },
    } },
    "/chat": { post: {
      tags: ["Asistente"], summary: "Pregunta al asistente; responde con los datos de la base y no guarda la conversación",
      requestBody: cuerpo(objeto({
        messages: {
          ...lista(objeto({ role: { ...texto, enum: ["user", "assistant"] }, content: texto })),
          description: "Conversación completa; el último mensaje es del usuario y tiene hasta 2000 caracteres",
        },
      })),
      responses: {
        "200": con("Respuesta", objeto({ reply: texto, fuera_de_tema: { ...cierto, description: "La pregunta no es del tema y no se consultó" } }, ["fuera_de_tema"])),
        ...errores("400", "413"),
        "429": con("Límite diario alcanzado o servicio ocupado", objeto({ error: texto, reply: texto, ocupado: cierto }, ["reply", "ocupado"])),
        "502": con("El modelo de lenguaje no respondió", ref("Error")),
        "503": con("Base de datos o asistente no disponible", ref("Error")),
      },
    } },
  },
  components: { schemas: {
    Error: objeto({
      error: texto, fromDB: { ...falso, description: "Solo si falló la base de datos" },
      request_id: { ...texto, description: "Para buscar el fallo en los registros del servidor" },
    }, ["fromDB", "request_id"]),
    Cultivo: objeto({ id: entero, nombre: texto, ciclo: nulo(texto) }),
    Municipio: objeto({ id: DIVIPOLA, nombre: texto, departamento: texto }),
    Fuente: objeto({
      nombre: nulo(texto), fecha_disponible: nulo(FECHA), referencia: nulo(texto),
      fecha_es_consulta: { type: "boolean", description: "true si la fuente no declara versión: la fecha es la del día en que se consultó" },
    }),
    Modelo: objeto({
      fromDB: DE_BD,
      version: objeto({ id: entero, fecha: { ...texto, format: "date-time" }, fecha_corte: nulo(FECHA), fuentes: lista(ref("Fuente")) }),
      metricas: { type: ["object", "null"], description: "Lo que midió el entrenamiento: errores del modelo y de los métodos simples, cobertura del rango e importancia de las variables", additionalProperties: true },
      anios: lista(objeto({ anio: entero, escenarios: lista(texto) })),
      anio_oficial: { ...nulo(entero), description: "Último año con cifras de la EVA" },
      anio_proximo: { ...nulo(entero), description: "Primer año con pronóstico y sin cifra oficial: el que se muestra si no se pide otro" },
      enso: oNulo(objeto({ anio: entero, mes: entero, nombre_mes: texto, fase: nulo(texto), oni: nulo(numero) })),
      modelo_alertas: oNulo(objeto({ exactitud: nulo(numero), recall_alto: nulo(numero) })),
    }),
    SinModelo: objeto({ fromDB: DE_BD, sin_modelo: cierto, error: texto }),
    Escenario: objeto({ escenario: { ...texto, enum: ["Neutral", "El Niño", "La Niña"] }, yhat: numero, low: nulo(numero), high: nulo(numero) }),
    Evidencia: objeto({
      version_modelo: nulo(entero),
      fecha_corte: { ...nulo(FECHA), description: "Fecha de la información más reciente usada; no es el año pronosticado" },
      unidad: { ...texto, const: "t/ha" },
      fuentes: lista(ref("Fuente")),
    }),
    PrioridadRevision: objeto({
      nivel: { ...texto, enum: ["revisar", "monitorear", "sin_evidencia"] },
      motivo: texto,
      referencia_t_ha: { ...nulo(numero), description: "Último rendimiento observado que el modelo aceptó y que ya se conocía en la fecha de corte" },
      referencia_anio: { ...nulo(entero), description: "Año de esa referencia; puede ser de varios años atrás" },
    }),
    UltimoReal: {
      ...oNulo(objeto({ anio: entero, valor: numero })),
      description: "Último rendimiento publicado en la EVA, lo haya usado o no el modelo. Si es posterior a la referencia, no lo usó: el rendimiento o el área parecen un error de reporte",
    },
    Prediccion: objeto({
      fromDB: DE_BD,
      municipio: ref("Municipio"),
      cultivo: ref("Cultivo"),
      anio: ANIO,
      yhat: { ...numero, description: "Rendimiento esperado en t/ha (escenario neutral)" },
      low: { ...nulo(numero), description: "Límite inferior del rango del 90 %" },
      high: { ...nulo(numero), description: "Límite superior del rango del 90 %" },
      escenarios: lista(ref("Escenario")),
      shap: { ...lista(objeto({ feature: texto, shap: numero })), description: "Variables que más pesaron en este pronóstico, en t/ha" },
      historia: lista(objeto({ anio: entero, real: nulo(numero), backtest: nulo(numero) })),
      ultimo_real: ref("UltimoReal"),
      variabilidad: {
        ...oNulo(objeto({ nivel: { ...texto, enum: ["BAJO", "MEDIO", "ALTO"] }, cv: numero, anios: entero })),
        description: "Coeficiente de variación del rendimiento hasta el año de la referencia, en %; null con menos de tres años",
      },
      precision_cultivo: {
        ...oNulo(objeto({ error_relativo: nulo(numero), cobertura: nulo(numero), n: entero })),
        description: "Error mediano y cobertura del rango, en %, solo en los casos de prueba del cultivo en que la cifra cambió frente al año anterior; null con menos de veinte",
      },
      evidencia: ref("Evidencia"),
      prioridad_revision: ref("PrioridadRevision"),
    }),
    SinDatos: objeto({
      fromDB: DE_BD, municipio: ref("Municipio"), cultivo: ref("Cultivo"), anio: ANIO, sin_datos: cierto, motivo: texto,
    }, ["municipio", "cultivo", "anio"]),
  } },
};

export const GET = () => Response.json(SPEC);
