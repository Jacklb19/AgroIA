/* Prueba de humo de la API en cualquier entorno: local, contenedor, Vercel o ECS. Solo hace lecturas.

     npm run test:api                                       http://localhost:3000
     BASE_URL=https://demo.ejemplo npm run test:api         otro servidor
     BASE_URL=… VERSION_ESPERADA=<commit> npm run test:api  además comprueba qué versión está publicada
     BASE_URL=… npm run test:api -- --bd-caida              con PostgreSQL detenido: se espera 503

   El piloto es maíz en El Espinal, Tolima. Se cambia con PILOTO_MUNICIPIO (DIVIPOLA) y PILOTO_CULTIVO (nombre). */

const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const MUNICIPIO = process.env.PILOTO_MUNICIPIO || "73268";
const CULTIVO = process.env.PILOTO_CULTIVO || "Maíz";
const ANIO_SIN_COBERTURA = 2100;
const BD_CAIDA = process.argv.includes("--bd-caida");

let fallos = 0;
async function probar(nombre, fn) {
  const inicio = Date.now();
  try {
    const detalle = await fn();
    console.log(`  ✓ ${nombre} (${Date.now() - inicio} ms)${detalle ? ` · ${detalle}` : ""}`);
  } catch (err) {
    fallos += 1;
    console.log(`  ✗ ${nombre}: ${err.message}`);
  }
}

function afirmar(condicion, mensaje) {
  if (!condicion) throw new Error(mensaje);
}

/* Devuelve el cuerpo JSON y comprueba el código HTTP. */
async function pedir(ruta, { cuerpo, estado = 200 } = {}) {
  const res = await fetch(BASE + ruta, {
    signal: AbortSignal.timeout(30_000),
    ...(cuerpo !== undefined && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }),
  });
  afirmar(res.status === estado, `se esperaba HTTP ${estado} y respondió ${res.status}`);
  return res.json();
}

const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "");

async function conBaseCaida() {
  for (const [ruta, cuerpo] of [
    ["/api/health"], ["/api/modelo"], ["/api/municipios"], ["/api/prioridades"], ["/api/precios"], ["/api/insumos"], ["/api/estado"], [`/api/cultivos?muni=${MUNICIPIO}`],
    ["/api/prediccion", { id_municipio: MUNICIPIO, id_cultivo: 1, anio: 2027 }],
  ]) {
    await probar(`${ruta} responde 503 sin detalles internos`, async () => {
      const texto = JSON.stringify(await pedir(ruta, { cuerpo, estado: 503 }));
      afirmar(!/ECONN|password|postgres|pg_|\d+\.\d+\.\d+\.\d+/i.test(texto), `revela detalles: ${texto}`);
    });
  }
  await probar("una entrada inválida sigue siendo 400", () => pedir("/api/prediccion", { cuerpo: { id_municipio: 1 }, estado: 400 }).then(() => {}));
}

async function conBaseDisponible() {
  let anio;
  let idCultivo;

  await probar("GET /api/health", async () => {
    const d = await pedir("/api/health");
    afirmar(d.ok === true, "la base de datos no responde");
    const esperada = process.env.VERSION_ESPERADA;
    afirmar(!esperada || d.version === esperada, `versión publicada ${d.version}, se esperaba ${esperada}`);
    return `versión ${d.version}`;
  });

  await probar("GET /api/modelo", async () => {
    const d = await pedir("/api/modelo");
    afirmar(d.version?.id, "no hay una versión activa del modelo");
    anio = d.anio_proximo;
    afirmar(anio, "la versión activa no tiene pronósticos");
    afirmar(d.metricas?.modelo?.mae > 0 && d.metricas.referencias?.anio_anterior?.mae > 0, "faltan el error del modelo o el de la referencia");
    return `versión ${d.version.id}, corte ${d.version.fecha_corte ?? "sin registrar"}, año ${anio}`;
  });

  await probar("GET /api/municipios incluye el piloto", async () => {
    const lista = await pedir("/api/municipios");
    const m = lista.find((x) => x.id === MUNICIPIO);
    afirmar(m?.nombre && m.departamento, `no está ${MUNICIPIO}`);
    return `${m.nombre}, ${m.departamento} · ${lista.length} municipios`;
  });

  await probar("GET /api/cultivos incluye el cultivo del piloto", async () => {
    const lista = await pedir(`/api/cultivos?muni=${MUNICIPIO}`);
    idCultivo = lista.find((c) => c.nombre.toLowerCase() === CULTIVO.toLowerCase())?.id;
    afirmar(idCultivo, `${CULTIVO} no está entre ${lista.length} cultivos`);
  });
  if (!anio || !idCultivo) return;

  const piloto = { id_municipio: MUNICIPIO, id_cultivo: idCultivo, anio };
  await probar("POST /api/prediccion cumple el contrato", async () => {
    const d = await pedir("/api/prediccion", { cuerpo: piloto });
    afirmar(!d.sin_datos, "la combinación del piloto no tiene pronóstico");
    afirmar(d.low <= d.yhat && d.yhat <= d.high, "el pronóstico está fuera de su rango");
    afirmar(d.escenarios.length > 0 && d.historia.some((h) => h.real != null) && d.ultimo_real, "faltan escenarios o historia");
    const { evidencia: e, prioridad_revision: p } = d;
    afirmar(e.unidad === "t/ha" && Array.isArray(e.fuentes), "evidencia mal formada");
    if (p.nivel === "sin_evidencia") {
      afirmar(p.motivo && p.referencia_t_ha === null, "sin_evidencia debe explicar qué falta y no dar referencia");
    } else {
      afirmar(["revisar", "monitorear"].includes(p.nivel) && Number.isFinite(p.referencia_t_ha), "prioridad mal formada");
      afirmar(e.version_modelo && esFecha(e.fecha_corte) && e.fuentes.length > 0, "hay prioridad sin versión, corte o procedencia");
      afirmar((d.high < p.referencia_t_ha) === (p.nivel === "revisar"), "la prioridad no corresponde a la regla");
    }
    return `${d.yhat} t/ha (${d.low} a ${d.high}) · ${p.nivel}`;
  });

  await probar("POST /api/prediccion sin cobertura responde sin_datos", async () => {
    const d = await pedir("/api/prediccion", { cuerpo: { ...piloto, anio: ANIO_SIN_COBERTURA } });
    afirmar(d.sin_datos === true && d.yhat === undefined, "debió responder sin_datos en lugar de un valor");
  });

  await probar("POST /api/prediccion con entrada inválida responde 400", async () => {
    for (const malo of [{ id_municipio: Number(MUNICIPIO) }, { id_cultivo: "abc" }, { anio: 40000 }]) {
      const d = await pedir("/api/prediccion", { cuerpo: { ...piloto, ...malo }, estado: 400 });
      afirmar(d.error, "falta el motivo");
    }
  });

  await probar("GET /api/prioridades pone primero los que cumplen la regla", async () => {
    const { conteo, filas } = await pedir("/api/prioridades?limite=100");
    const revisar = filas.map((f) => f.high < f.prioridad_revision.referencia_t_ha);
    afirmar(revisar.lastIndexOf(true) + 1 === Math.min(conteo.revisar, 100), "el orden o el conteo no corresponden a la regla");
    return `${conteo.revisar} de ${conteo.total} para revisar primero`;
  });

  await probar("GET /api/prioridades?lista=sequia solo trae municipios con sequía, y del área pedida", async () => {
    const { conteo, filas } = await pedir("/api/prioridades?lista=sequia&area_min=20&limite=100");
    afirmar(filas.every((f) => f.sequia.spi_3 <= -1 && f.area.ha >= 20), "hay una fila sin sequía o de menos área");
    const extremas = filas.map((f) => f.sequia.spi_3 <= -2);
    afirmar(extremas.lastIndexOf(true) + 1 === extremas.filter(Boolean).length, "la sequía extrema debe ir primero");
    return `${conteo.total} cultivos de 20 hectáreas o más`;
  });

  const forma = (ruta, valida, opciones) => probar(`${opciones ? "POST" : "GET"} ${ruta.split("?")[0]}`, async () => {
    afirmar(valida(await pedir(ruta, opciones)), "respuesta con una forma inesperada");
  });
  await forma("/api/resumen", (d) => d.municipios > 0 && d.combinaciones > 0);
  await forma("/api/departamentos", (d) => d.departamentos.every((x) => /^\d{2}$/.test(x.id)) && d.departamentos.some((x) => x.principales.length));
  await forma(`/api/comparativo?muni=${MUNICIPIO}&cultivo=${idCultivo}&anio=${anio}`, (d) => d.filas.some((f) => f.actual));
  await forma(`/api/cultivo?id=${idCultivo}&anio=${anio}`, (d) => d.serie.some((s) => s.real != null) && d.serie.some((s) => s.pronostico != null));
  await forma(`/api/mapa?anio=${anio}`, (d) => d.puntos.length > 0 && d.resumen.total === d.puntos.length
    && d.sequia.resumen.total === d.sequia.puntos.length && d.sequia.puntos.filter((p) => p.nivel === "extrema").every((p) => p.spi_3 <= -2));
  await forma("/api/recomendacion", (d) => d.recomendaciones.length > 0, { cuerpo: { id_municipio: MUNICIPIO, id_cultivo: idCultivo } });
  await forma("/api/economia", (d) => d.indice.length > 0 && d.insumos.length > 0);
  await forma("/api/precios", (d) => Array.isArray(d.filas) && d.filas.every((f) => f.precio > 0 && esFecha(f.fecha)));
  await forma("/api/insumos", (d) => Array.isArray(d.filas) && d.filas.every((f) => f.minimo > 0 && f.minimo <= f.maximo));
  await forma("/api/estado", (d) => Array.isArray(d.fuentes));
  await forma("/api/catalogo", (d) => d.some((f) => f.filas > 0));
  await forma("/api/calidad", (d) => Array.isArray(d.reportes));
  await forma("/api/openapi", (d) => d.paths["/prediccion"] && d.components.schemas.PrioridadRevision);
}

console.log(`API de Alpa en ${BASE}${BD_CAIDA ? " (base de datos detenida)" : ""}\n`);
await (BD_CAIDA ? conBaseCaida() : conBaseDisponible());
console.log(fallos ? `\n${fallos} prueba(s) fallaron.` : "\nTodas las pruebas pasaron.");
process.exitCode = fallos ? 1 : 0;
