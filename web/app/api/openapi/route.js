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
const DIA_PRECIO = { ...FECHA, example: "2026-12-29" };
const MES      = { ...texto, pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-11" };
const RECORTE  = { ...nulo(entero), description: "Meses de historia que lleva la copia incluida en el despliegue; null si se lee la base completa" };
const DE_BD    = { ...cierto, description: "La respuesta salió de la base de datos" };

const q = (name, description, schema = texto, required = false) => ({ name, in: "query", required, description, schema });
const cuerpo = (schema) => ({ required: true, content: json(schema) });

const con = (description, schema) => ({ description, content: json(schema) });
/* La misma lista en un archivo para Excel: punto y coma entre columnas y coma decimal. */
const conCsv = (description, schema) => ({ description, content: { ...json(schema), "text/csv": { schema: texto } } });
const FORMATO = q("formato", "csv: descarga la tabla en un archivo que Excel abre en español", { ...texto, enum: ["json", "csv"], default: "json" });
const ERROR = {
  "400": con("Entrada inválida: el mensaje dice qué corregir", ref("Error")),
  "404": con("Con formato=csv, no hay precios con los que hacer el archivo", ref("Error")),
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
    { name: "Precios",    description: "Precio por kilo de cada día en las centrales mayoristas, que no es el que recibe quien produce, y precio de los insumos en pesos" },
    { name: "Datos",      description: "Fuentes, cobertura, precios de cada mes y clima" },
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
        asistente: { type: "boolean", description: "Si el asistente puede responder: necesita la clave de un modelo de lenguaje" },
      })),
      ...errores(),
    } } },
    "/departamentos": { get: { tags: ["Datos"], summary: "Qué se cosecha más en cada departamento, según el último año de la EVA", responses: {
      "200": con("Los 33 departamentos por nombre, con sus primeros cultivos por área y por toneladas", objeto({
        fromDB: DE_BD, anio: nulo(entero),
        departamentos: lista(objeto({
          id: DEPTO, nombre: texto, municipios: { ...entero, description: "Municipios que reportaron alguna cosecha ese año" },
          cultivos: { ...entero, description: "Cultivos con área cosechada ese año; 0 si la EVA no trae ninguno" },
          area_ha: nulo(numero), toneladas: nulo(numero),
          principales: { ...lista(objeto({
            id: entero, nombre: texto, area_ha: nulo(numero), toneladas: nulo(numero), municipios: entero,
            con_pronostico: { ...entero, description: "Municipios del departamento con pronóstico de ese cultivo" }, lugar_area: entero, lugar_toneladas: entero,
          })), description: "Los que están entre los seis primeros por área o entre los seis primeros por toneladas, ordenados por área" },
        })),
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
        q("anio", "Año del pronóstico; si falta, todos. Con lista=sequia, el próximo sin cifra oficial", ANIO),
        q("area_min", "Área cosechada mínima en hectáreas, según la última cifra de ese cultivo en el municipio", { ...entero, minimum: 1, maximum: 1000000 }),
        q("lista", "prioridad: la regla de revisión y la mayor caída esperada. sequia: cultivos en municipios con SPI-3 de −1 o menos en el último mes, primero la sequía extrema y después por área", { ...texto, enum: ["prioridad", "sequia"], default: "prioridad" }),
        q("limite", "Cuántas filas; el CSV las trae todas", { ...entero, minimum: 1, maximum: 100, default: 20 }), FORMATO,
      ],
      responses: {
        "200": conCsv("Un pronóstico neutral por fila. Es un orden, no un puntaje. En la lista de prioridad, el área y la lluvia reciente son contexto y no lo cambian; en la de sequía son el orden, y es lluvia observada, no un pronóstico de pérdida", objeto({
          fromDB: DE_BD,
          conteo: {
            ...objeto({ revisar: entero, monitorear: entero, sin_evidencia: entero, total: entero }),
            description: "Pronósticos de cada prioridad con ese filtro; los que no tienen evidencia suficiente se cuentan, pero no aparecen en filas",
          },
          lluvia_hasta: { ...oNulo(objeto({ anio: entero, mes: entero })), description: "Último mes con lluvia cargada; null si no hay, y entonces no se sabe qué municipios tienen sequía" },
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
      tags: ["Pronóstico"], summary: "Por municipio: cambio esperado frente al último rendimiento que aceptó el modelo, y sequía del último mes con datos",
      parameters: [q("anio", "Año del pronóstico; si falta, el próximo sin cifra oficial", ANIO)],
      responses: {
        "200": con("Un punto por municipio", objeto({
          fromDB: DE_BD, anio: nulo(entero),
          puntos: lista(objeto({
            id: DIVIPOLA, municipio: texto, departamento: texto, lat: numero, lon: numero, cambio: { ...numero, description: "Mediana de sus cultivos, en %" },
            cultivos: { ...entero, description: "Cultivos con pronóstico" },
            bajan: { ...entero, description: "Cultivos que bajan más de 3 %" }, suben: { ...entero, description: "Cultivos que suben más de 3 %" },
            tendencia: { ...texto, enum: ["sube", "estable", "baja"], description: "estable: cambio de hasta 3 %" },
          })),
          resumen: objeto({ sube: entero, estable: entero, baja: entero, total: entero }),
          sequia: {
            ...oNulo(objeto({
              anio: entero, mes: entero,
              puntos: lista(objeto({
                id: DIVIPOLA, municipio: texto, departamento: texto, lat: numero, lon: numero, spi_3: numero,
                nivel: { ...texto, enum: ["extrema", "sequia", "normal", "lluvia"] },
              })),
              resumen: objeto({ extrema: entero, sequia: entero, normal: entero, lluvia: entero, total: entero }),
            })),
            description: "Lluvia de tres meses frente a lo normal (SPI-3) en todos los municipios. extrema: −2 o menos; sequia: más de −2 y hasta −1; lluvia: 1 o más. Es lluvia observada, no un pronóstico. null si no hay datos",
          },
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
    "/precios": { get: {
      tags: ["Precios"], summary: "Último precio mayorista de cada producto en cada mercado, con su cambio frente al dato anterior, la semana y el mes",
      parameters: [
        q("buscar", "Palabras del nombre del producto, sin importar tildes ni mayúsculas", { ...texto, maxLength: 100 }), q("grupo", "Grupo de productos, como sale en /precios/filtros", { ...texto, maxLength: 100 }),
        q("departamento", "Departamento del mercado", DEPTO), q("mercado", "Id del mercado", entero), q("producto", "Id del producto", entero),
        q("orden", "producto: por nombre. sube y baja: lo que más cambió en la semana. precio: el más bajo primero", { ...texto, enum: ["producto", "sube", "baja", "precio"], default: "producto" }),
        q("limite", "Cuántas filas; el CSV las trae todas", { ...entero, minimum: 1, maximum: 200, default: 30 }), FORMATO,
      ],
      responses: {
        "200": conCsv("Productos con precio en los 30 días anteriores al último boletín. Sin datos, las listas quedan vacías", objeto({
          fromDB: DE_BD, actualizacion: ref("Actualizacion"),
          conteo: { ...objeto({ precios: entero, productos: entero, mercados: entero }), description: "Todo lo que cumple el filtro, no solo las filas que se entregan" },
          filas: lista(ref("Precio")),
        })),
        ...errores("400"),
      },
    } },
    "/precios/filtros": { get: { tags: ["Precios"], summary: "Productos, grupos, departamentos y mercados con precios recientes", responses: {
      "200": con("Listas ordenadas por nombre", objeto({
        fromDB: DE_BD, productos: lista(texto), grupos: lista(texto), departamentos: lista(ref("Departamento")),
        mercados: lista(objeto({ id: entero, nombre: texto, departamento: nulo(DEPTO) })),
      })),
      ...errores(),
    } } },
    "/precios/serie": { get: {
      tags: ["Precios"], summary: "Un producto en un mercado: último precio, historia y pronóstico de los próximos diez días hábiles",
      parameters: [
        q("producto", "Id del producto", entero, true), q("mercado", "Id del mercado", entero, true),
        q("dias", "Días de historia, contados desde el último precio", { ...entero, minimum: 7, maximum: 4000, default: 90 }), FORMATO,
      ],
      responses: {
        "200": conCsv("La serie, o sin_datos: true si ese mercado no reporta ese producto", uno(
          objeto({
            fromDB: DE_BD, ultimo: ref("Precio"), actualizacion: ref("Actualizacion"),
            dias_sin_reportar: { ...entero, minimum: 0, description: "Días entre el último precio de esta serie y el último boletín; 0 si salió en él" },
            desde: { ...DIA_PRECIO, description: "Primer precio que hay de esa serie" }, recorte_meses: RECORTE,
            serie: lista(objeto({ fecha: DIA_PRECIO, precio: numero, minimo: nulo(numero), maximo: nulo(numero) })),
            pronostico: { ...oNulo(ref("PronosticoPrecio")), description: "null si a la serie le faltan días con precio, o precios recientes, para pronosticarla" },
          }),
          objeto({ fromDB: DE_BD, sin_datos: cierto, motivo: texto }),
        )),
        ...errores("400", "404"),
      },
    } },
    "/insumos": { get: {
      tags: ["Precios"], summary: "Último precio en pesos de cada insumo, jornal, arriendo o servicio agrícola",
      parameters: [
        q("buscar", "Palabras del nombre, la presentación o el tipo, sin importar tildes ni mayúsculas", { ...texto, maxLength: 100 }), q("tipo", "Tipo de insumo, como sale en /insumos/filtros", { ...texto, maxLength: 100 }),
        q("departamento", "Departamento; si falta, el más bajo y el más alto entre todos", DEPTO),
        q("limite", "Cuántas filas; el CSV las trae todas", { ...entero, minimum: 1, maximum: 200, default: 30 }), FORMATO,
      ],
      responses: {
        "200": conCsv("Insumos con precio en los doce meses anteriores al último dato. Sin datos, filas queda vacío", objeto({
          fromDB: DE_BD, ultimo_mes: nulo(MES), conteo: { ...entero, description: "Todos los que cumplen el filtro, no solo las filas que se entregan" },
          filas: lista(objeto({
            insumo: ref("Insumo"), mes: MES, departamentos: { ...entero, description: "Cuántos lo reportaron ese mes" }, minimo: numero, maximo: numero,
            cambio_anual: ref("CambioAnual"),
          })),
        })),
        ...errores("400"),
      },
    } },
    "/insumos/filtros": { get: { tags: ["Precios"], summary: "Tipos de insumo y departamentos con precios recientes", responses: {
      "200": con("Listas ordenadas por nombre", objeto({ fromDB: DE_BD, tipos: lista(texto), departamentos: lista(ref("Departamento")) })),
      ...errores(),
    } } },
    "/insumos/serie": { get: {
      tags: ["Precios"], summary: "Un insumo: su historia mensual en un departamento y su último precio en cada uno",
      parameters: [q("insumo", "Id del insumo", entero, true), q("departamento", "Departamento; si falta, solo la comparación. El CSV sin departamento trae la historia de todos", DEPTO), FORMATO],
      responses: {
        "200": conCsv("La historia y la comparación, o sin_datos: true si no hay precios de ese insumo", uno(
          objeto({
            fromDB: DE_BD, insumo: ref("Insumo"), departamentos: { ...lista(ref("Departamento")), description: "Los que lo han reportado alguna vez" },
            ultimo: { ...oNulo(objeto({ departamento: ref("Departamento"), mes: MES, precio: numero, marcas: entero, cambio_anual: ref("CambioAnual") })), description: "null sin departamento, o si ese no lo reporta" },
            recorte_meses: RECORTE,
            serie: lista(objeto({ mes: MES, precio: numero, marcas: { ...entero, description: "Cuántas marcas promedia ese precio" } })),
            comparacion: { ...lista(objeto({ departamento: ref("Departamento"), mes: MES, precio: numero, marcas: entero })), description: "Del más barato al más caro, con el último precio de los doce meses anteriores" },
          }),
          objeto({ fromDB: DE_BD, sin_datos: cierto, motivo: texto }),
        )),
        ...errores("400", "404"),
      },
    } },
    "/precios/informe": { get: {
      tags: ["Precios"], summary: "Informe de un día: lo que más cambió, dónde está más barato y qué precios conviene confirmar",
      parameters: [q("fecha", "Día del informe; si falta, el más reciente", DIA_PRECIO)],
      responses: {
        "200": con("El informe, o informe: null si ese día no hay", objeto({
          fromDB: DE_BD, actualizacion: ref("Actualizacion"), fechas: { ...lista(DIA_PRECIO), description: "Los últimos treinta días con informe" },
          informe: oNulo(objeto({
            fecha: DIA_PRECIO,
            cobertura: objeto({ precios: nulo(entero), mercados: nulo(entero), mercados_activos: nulo(entero) }),
            dia: ref("Movimientos"), semana: ref("Movimientos"),
            diferencias: { ...lista(objeto({ producto: ref("Nombrado"), mercados: entero, barato: ref("Extremo"), caro: ref("Extremo") })), description: "El mismo producto, el mismo día, en distintos mercados" },
            departamentos: lista(objeto({
              departamento: texto, precios: entero, suben: entero, bajan: entero,
              cambio_dia_pct: { ...nulo(numero), description: "Mediana, en %" }, cambio_semana_pct: { ...nulo(numero), description: "Mediana, en %" },
            })),
            por_confirmar: {
              ...lista(objeto({ producto: ref("Nombrado"), mercado: ref("Mercado"), precio: numero, promedio_45d: nulo(numero) })),
              description: "Todos los precios que se alejan del promedio de los 45 días anteriores en su mercado más de lo que suelen variar, del más inusual al menos: puede ser un cambio real o un error de reporte. promedio_45d es null en los informes que no lo guardaron",
            },
          })),
        })),
        ...errores("400"),
      },
    } },
    "/catalogo": { get: { tags: ["Datos"], summary: "Fuentes abiertas, sus filas y la fecha en que estaban disponibles", responses: {
      "200": con("Fuentes registradas por el ETL y, para el resto, una lista fija. También responde con PostgreSQL caído, con filas en null", lista(objeto({
        id: texto, titulo: texto, entidad: texto, uri: texto,
        filas: { ...nulo(entero), description: "Sin contar datos sintéticos; null si no se sabe" },
        periodo: nulo(texto), fecha_disponible: nulo(FECHA),
      }))),
      "500": ERROR["500"],
    } } },
    "/estado": { get: { tags: ["Datos"], summary: "De cuándo es el último dato de cada fuente y si está atrasada", responses: {
      "200": con("Fuentes registradas por el ETL; vacío si la base no las registra", objeto({
        fromDB: booleano,
        atrasadas: { ...entero, description: "Cuántas fuentes ya deberían tener un dato más nuevo" },
        fuentes: lista(objeto({
          id: texto, titulo: texto, entidad: texto, uri: texto, periodo: nulo(texto),
          dato_hasta: { ...nulo(FECHA), description: "Último día que cubren los datos; null si la fuente no lo dice" },
          consultada: { ...nulo(FECHA), description: "Última vez que Alpa consultó la fuente" },
          frecuencia: { enum: ["diaria", "mensual", "anual", "unica", null], description: "Cada cuánto llega un dato nuevo; «unica» no se repite y null cambia sin fecha fija" },
          estado: { enum: ["al_dia", "atrasada", null], description: "null si no hay una fecha contra la cual compararla" },
        })),
      })),
      ...errores(),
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
      anio_proximo: { ...nulo(entero), description: "Año que se muestra si no se pide otro: el que está en curso o, si no tiene pronóstico, el más cercano sin cifra oficial" },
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
    Nombrado: objeto({ id: { ...nulo(entero), description: "null si el nombre ya no está en las tablas" }, nombre: texto }),
    Mercado: objeto({ id: nulo(entero), nombre: texto, departamento: nulo(texto) }),
    Extremo: objeto({ mercado: ref("Mercado"), precio: numero }),
    Departamento: objeto({ id: DEPTO, nombre: texto }),
    Insumo: objeto({ id: entero, nombre: texto, presentacion: { ...nulo(texto), description: "Lo que se compra por ese precio; null en jornales, arriendos y servicios" }, tipo: texto }),
    CambioAnual: { ...oNulo(objeto({ pct: numero, mes: MES })), description: "Frente al mismo mes del año anterior; null sin ese dato o sin departamento" },
    Actualizacion: {
      ...oNulo(objeto({
        fecha: { ...DIA_PRECIO, description: "Día del último boletín cargado, de cualquier producto y mercado" }, dias_habiles: { ...entero, description: "Días de lunes a viernes desde entonces, sin descontar festivos" },
        atrasado: { ...booleano, description: "true si pasaron más de tres" },
      })),
      description: "De cuándo son los precios; null si no hay",
    },
    CambioPrecio: {
      ...oNulo(objeto({ pct: numero, fecha: { ...DIA_PRECIO, description: "Día del precio con el que se compara" } })),
      description: "Cambio en %; null si no hay un precio de esos días con qué comparar",
    },
    Precio: objeto({
      producto: objeto({ id: entero, nombre: texto, grupo: nulo(texto) }), mercado: ref("Mercado"),
      fecha: DIA_PRECIO, precio: { ...numero, description: "Promedio del día en pesos por kilo, en la central mayorista" },
      minimo: { ...nulo(numero), description: "null si el DANE no lo publicó ese día" }, maximo: nulo(numero),
      cambio_dia: ref("CambioPrecio"), cambio_semana: ref("CambioPrecio"), cambio_mes: ref("CambioPrecio"),
    }),
    PronosticoPrecio: objeto({
      vence: { ...DIA_PRECIO, description: "Último día pronosticado" },
      modelo_desde: { ...nulo(entero), description: "Desde qué día hábil se usa el modelo con ese producto; antes se repite el último precio. null: nunca" },
      error: {
        ...oNulo(objeto({ modelo_pct: numero, sin_cambio_pct: numero, n: entero })),
        description: "Error medio de las pruebas con ese producto, en %: el del modelo y el de suponer que el precio no cambia",
      },
      prueba: {
        ...oNulo(objeto({
          error_pct: numero, sin_cambio_pct: numero, mejora_pct: nulo(numero),
          dentro_del_rango_pct: { ...nulo(numero), description: "Veces que el precio real cayó entre low y high" }, n: entero,
        })),
        description: "Cómo le fue en las pruebas a lo que se publica de todos los productos, con sus días en que se repite el último precio, frente a repetirlo siempre",
      },
      dias: {
        ...lista(objeto({
          fecha: DIA_PRECIO, dia_habil: { ...entero, minimum: 1, maximum: 10 }, precio: numero, low: nulo(numero), high: nulo(numero),
          confianza: { ...texto, enum: ["alta", "media", "baja"], description: "Cuánto mejora el modelo frente a suponer que el precio no cambia" },
          sin_cambio: { ...booleano, description: "true si el modelo no mejora esa suposición: entonces precio no es un pronóstico, es el último reportado" },
        })),
        description: "Los días que no han pasado; vacía si el pronóstico venció. low y high buscan contener el precio 8 de cada 10 veces; lo que lograron en las pruebas está en prueba",
      },
    }),
    Movimientos: objeto({ subidas: ref("ListaMovimientos"), bajadas: ref("ListaMovimientos") }),
    ListaMovimientos: lista(objeto({ producto: ref("Nombrado"), mercado: ref("Mercado"), precio: numero, anterior: numero, pct: numero })),
    PrioridadRevision: objeto({
      nivel: { ...texto, enum: ["revisar", "monitorear", "sin_evidencia"] },
      motivo: texto,
      referencia_t_ha: { ...nulo(numero), description: "Último rendimiento observado que el modelo aceptó y que ya se conocía en la fecha de corte" },
      referencia_anio: { ...nulo(entero), description: "Año de esa referencia; puede ser de varios años atrás" },
    }),
    UltimoReal: {
      ...oNulo(objeto({ anio: entero, valor: numero })),
      description: "Último rendimiento publicado en la EVA, lo haya usado o no el modelo. Si es posterior a la referencia, no lo usó: salió después de entrenarlo (`metricas.anios_datos` de /api/modelo), o el rendimiento o el área parecen un error de reporte",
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
        description: "Error mediano y cobertura del rango, en %, en pruebas a un año, solo en los casos del cultivo en que la cifra cambió frente al año anterior; null con menos de veinte. A dos años el modelo se equivoca más: ver a_dos_anios en las métricas de /api/modelo",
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
