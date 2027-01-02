/* Herramientas del asistente contra la base sembrada (python -m load.semilla_prueba) y proveedores simulados. */
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { ejecutar } from "../lib/asistente/herramientas.js";
import { ErrorModelo, responder } from "../lib/asistente/modelos.js";
import { consultar } from "../lib/db.js";
import { listaInsumos } from "../lib/insumosBd.js";
import { ANIO_PROXIMO } from "../lib/modelo.js";
import { listaPrecios, seriePrecio } from "../lib/preciosBd.js";
import { ANIO, proveedorFalso, sembrarPrecios } from "./apoyo.mjs";

const PREGUNTA = [{ role: "user", content: "¿Qué rendimiento se espera para maíz en El Espinal?" }];
const herramienta = async (nombre, args) => JSON.parse(await ejecutar(nombre, args));

before(sembrarPrecios);
after(() => globalThis._alpaPool?.end());

test("buscar_prediccion entiende artículos, tildes y departamentos", async () => {
  const { nota, ...espinal } = await herramienta("buscar_prediccion", { municipio: "El Espinal", cultivo: "MAIZ" });
  assert.deepEqual(espinal, {
    municipio: "ESPINAL", departamento: "TOLIMA",
    pronosticos: [{ cultivo: "Maíz", anio: ANIO, rendimiento_esperado_t_ha: 5.2, rango_bajo: 4.2, rango_alto: 6.2 }],
  });
  assert.doesNotMatch(nota, /más con pronóstico/);
  for (const pedido of ["Armenia, Quindio", "Armenia Quindío", "Armenia (Quindío)"]) {
    assert.equal((await herramienta("buscar_prediccion", { municipio: pedido, cultivo: "maíz" })).departamento, "QUINDÍO", pedido);
  }
  assert.equal((await herramienta("buscar_prediccion", { cultivo: "maíz" })).sin_datos, true);
});

test("un nombre repetido se pregunta en lugar de elegir un municipio", async () => {
  for (const nombre of ["buscar_prediccion", "buscar_clima", "proyectar_escenario", "recomendar_cultivo"]) {
    const r = await herramienta(nombre, { municipio: "Armenia", cultivo: "maíz" });
    assert.deepEqual(r.varios_municipios, ["Armenia, Antioquia", "Armenia, Quindío"], nombre);
    assert.match(r.mensaje, /Pregunta/);
  }
  const { sin_comparar } = await herramienta("comparar_municipios", { municipios: ["Espinal", "Armenia"] });
  assert.deepEqual(sin_comparar.map((d) => d.nombre), ["Armenia"]);
});

test("Cali y Buga son sus municipios, no Calima ni Bugalagrande", async () => {
  for (const [pedido, oficial] of [["Cali", "SANTIAGO DE CALI"], ["Buga", "GUADALAJARA DE BUGA"], ["Calima", "CALIMA"], ["bugala", "BUGALAGRANDE"],
    ["Cali, Colombia", "SANTIAGO DE CALI"], ["Cali Colombia", "SANTIAGO DE CALI"], ["Cali Valle del Cauca", "SANTIAGO DE CALI"]]) {
    assert.equal((await herramienta("buscar_clima", { municipio: pedido })).municipio, oficial);
  }
});

test("papa no se confunde con papaya", async () => {
  const { ranking } = await herramienta("top_rendimiento", { cultivo: "papa" });
  assert.deepEqual([...new Set(ranking.map((r) => r.cultivo))], ["Papa"]);
});

test("top_rendimiento ordena, limita y exige un cultivo", async () => {
  const { ranking } = await herramienta("top_rendimiento", { cultivo: "maíz", orden: "ASC", limite: 2 });
  assert.deepEqual(ranking.map((r) => r.rendimiento_esperado_t_ha), [2.2, 2.5]);
  assert.equal((await herramienta("top_rendimiento", {})).sin_datos, true);
});

test("proyectar_escenario devuelve los tres escenarios e ignora un año pasado", async () => {
  const { escenarios } = await herramienta("proyectar_escenario", { municipio: "Espinal", cultivo: "maíz", anio: 2020 });
  assert.deepEqual(escenarios.map((e) => [e.escenario, e.anio]).sort(), [["El Niño", ANIO], ["La Niña", ANIO], ["Neutral", ANIO]]);
  const de2026 = await herramienta("proyectar_escenario", { municipio: "Espinal", cultivo: "maíz", anio: 2026 });
  assert.deepEqual(de2026.escenarios.map((e) => e.anio), [2026, 2026, 2026], "el año que se pide manda sobre el que abre la página");
});

test("proyectar_escenario avisa si no hay pronóstico para el año pedido", async () => {
  for (const anio of [2050, 99999]) {
    const { nota, escenarios } = await herramienta("proyectar_escenario", { municipio: "Espinal", cultivo: "maíz", anio });
    assert.equal(escenarios[0].anio, 2028);
    assert.match(nota, /No hay pronóstico para el año pedido; el más cercano es 2028/);
  }
});

test("comparar_municipios solo compara cultivos en común", async () => {
  const { comparacion } = await herramienta("comparar_municipios", { municipios: ["Espinal", "Saldaña"] });
  assert.deepEqual([...new Set(comparacion.map((c) => c.cultivo))], ["Arroz", "Maíz"]);
  assert.equal((await herramienta("comparar_municipios", { municipios: ["Espinal"] })).sin_datos, true);
});

test("comparar_municipios limita los cultivos y dice cuántos faltan", async () => {
  /* Treinta cultivos más en dos municipios que ninguna otra prueba compara. */
  await consultar(`
    WITH c AS (INSERT INTO dim_cultivo (nombre_cultivo, nombre_normalizado)
               SELECT 'Prueba ' || n, 'prueba ' || n FROM generate_series(1, 30) n RETURNING id_cultivo)
    INSERT INTO pred_pronostico (id_version, id_municipio, id_cultivo, anio, tipo, escenario, rendimiento_predicho)
    SELECT v.id_version, m.id, c.id_cultivo, $1, 'pronostico', 'Neutral', 5
    FROM c, model_version v, (VALUES ('73275'), ('76001')) AS m(id)`, [ANIO], { reintentar: false });
  try {
    const r = await herramienta("comparar_municipios", { municipios: ["Flandes", "Cali"] });
    assert.equal(r.comparacion.length, 20);
    assert.equal(r.cultivos_sin_mostrar, 20);
  } finally {
    await consultar("DELETE FROM pred_pronostico p USING dim_cultivo c WHERE c.id_cultivo = p.id_cultivo AND c.nombre_cultivo LIKE 'Prueba %'", [], { reintentar: false });
    await consultar("DELETE FROM dim_cultivo WHERE nombre_cultivo LIKE 'Prueba %'", [], { reintentar: false });
  }
});

test("buscar_clima compara la lluvia con la normal y nombra la sequía", async () => {
  const { clima_mensual: meses } = await herramienta("buscar_clima", { municipio: "Espinal" });
  assert.deepEqual(meses.map((m) => m.mes), [11, 10, 9, 8, 7, 6]);
  assert.deepEqual([meses[0].lluvia_mm, meses[0].lluvia_normal_mm, meses[0].estado_ultimos_3_meses], [100, 100, "Normal"]);
  assert.deepEqual([meses[3].lluvia_mm, meses[3].estado_ultimos_3_meses], [30, "Sequía extrema"]);
});

test("buscar_precios da el último mes de cada producto del cultivo", async () => {
  const { precios } = await herramienta("buscar_precios", { cultivo: "papa" });
  assert.deepEqual(precios.map((p) => [p.producto, p.mes, p.mercados, p.hace_un_anio_cop_kg]), [["Papa parda", "2026-11", 1, null]]);
  assert.equal((await herramienta("buscar_precios", { cultivo: "café" })).sin_datos, true);
});

test("precio_del_dia dice lo mismo que la API, con su fecha y su pronóstico", async () => {
  const { filas } = await listaPrecios({ buscar: "papa parda", orden: "precio" });
  const { precios, nota } = await herramienta("precio_del_dia", { producto: "las papas pardas" });
  assert.deepEqual(precios.map((p) => [p.mercado, p.precio_cop_kg, p.fecha]), filas.map((f) => [f.mercado.nombre, f.precio, f.fecha]));
  assert.match(nota, /no el que recibe quien produce/);
  for (const [i, f] of filas.slice(0, 3).entries()) {
    const { pronostico } = await seriePrecio(f.producto.id, f.mercado.id);
    const p = precios[i].pronostico;
    if (!pronostico?.dias.length) { assert.match(p, /No hay un pronóstico vigente/); continue; }
    const dia = pronostico.dias.find((d) => d.fecha === p.fecha);
    assert.deepEqual([p.precio_esperado_cop_kg, p.rango_bajo, p.rango_alto, p.confianza], [dia.precio, dia.low, dia.high, dia.confianza]);
    assert.equal(Boolean(p.aviso), dia.sin_cambio);
  }
  /* Una papaya recién reportada no se cuela al preguntar por papa. */
  const papas = await herramienta("precio_del_dia", { producto: "papas" });
  assert.ok((papas.precios ?? papas.productos).every((p) => /^Papa /.test(p.producto)));
  const { precios: enIbague } = await herramienta("precio_del_dia", { producto: "papa", mercado: "Tolima" });
  assert.ok(enIbague.length && enIbague.every((p) => p.departamento === "Tolima"));
  for (const [mercado, departamento] of [["Armenia, Quindío", "Quindío"], ["quindío armenia", "Quindío"], ["Cali, Valle del Cauca", "Valle del Cauca"], ["Santiago de Cali", "Valle del Cauca"]]) {
    assert.deepEqual((await herramienta("precio_del_dia", { producto: "papa parda", mercado })).precios?.map((p) => p.departamento), [departamento], mercado);
  }
  assert.ok((await herramienta("precio_del_dia", { producto: "papa parda", mercado: "Valle del Cauca" })).precios.length);
  for (const mercado of ["mercado de Cali", "Cali, Colombia"]) assert.equal((await herramienta("precio_del_dia", { producto: "papa parda", mercado })).precios.length, 1, mercado);
  assert.equal((await herramienta("precio_del_dia", { producto: "papa parda", mercado: "Colombia" })).precios.length, filas.length, "todo el país");
  /* El maíz no se reporta a diario: sale el del mes, y se dice. */
  const maiz = await herramienta("precio_del_dia", { producto: "maíz" });
  assert.deepEqual(maiz.precios_del_mes.map((p) => [p.producto, p.mes]), [["Maíz amarillo", "2026-11"]]);
  assert.match(maiz.nota, /es el promedio del mes, no el precio de hoy/);
  const parecido = await herramienta("precio_del_dia", { producto: "papa sabanera" });
  assert.ok(parecido.sin_datos && parecido.productos_parecidos.includes("Papa parda"));
  const lejos = await herramienta("precio_del_dia", { producto: "papa", mercado: "Leticia" });
  assert.ok(lejos.sin_datos && lejos.mercados_que_si_lo_reportan.length);
  for (const producto of ["", null, "unicornio", "%", "'; DROP TABLE dim_municipio; --"]) assert.equal((await herramienta("precio_del_dia", { producto })).sin_datos, true, producto);
});

test("precio_insumo dice lo mismo que la API, en el país y en un departamento", async () => {
  const { filas: [pais] } = await listaInsumos({ buscar: "urea" });
  const { insumos: [urea], donde } = await herramienta("precio_insumo", { insumo: "Urea" });
  assert.deepEqual([donde, urea.precio_mas_bajo_cop, urea.precio_mas_alto_cop, urea.mes], ["Todo el país", pais.minimo, pais.maximo, pais.mes]);
  const { filas: [tolima] } = await listaInsumos({ buscar: "urea", departamento: "73" });
  const { insumos: [local] } = await herramienta("precio_insumo", { insumo: "urea", departamento: "el Tolima" });
  assert.deepEqual([local.precio_cop, local.mes, local.presentacion], [tolima.minimo, tolima.mes, "bulto por 50 kilogramos"]);
  assert.equal((await herramienta("precio_insumo", { insumo: "jornales" })).insumos[0].tipo, "Jornal");
  for (const args of [{}, { insumo: "unicornio" }, { insumo: "urea", departamento: "Narnia" }]) assert.equal((await herramienta("precio_insumo", args)).sin_datos, true);
});

test("municipios_en_sequia cuenta como la vista y dice el mes", async () => {
  /* Las pruebas de la API cambian la lluvia un momento en esta misma base: se repite si justo coincide. */
  let pais, vista;
  for (let i = 0; i < 20 && !(vista && vista.secos === pais.en_sequia); i++) {
    if (i) await new Promise((listo) => setTimeout(listo, 100));
    pais = await herramienta("municipios_en_sequia", {});
    [vista] = await consultar(`SELECT COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE spi_3 <= -1))::int AS secos
      FROM v_clima_municipal WHERE fecha = (SELECT MAX(fecha) FROM v_clima_municipal)`);
  }
  assert.deepEqual([pais.mes_del_dato, pais.municipios_con_dato, pais.en_sequia, pais.mas_secos.length], ["2026-11", vista.total, vista.secos, Math.min(vista.secos, 10)]);
  assert.match(pais.nota, /no es una alerta/);
  assert.equal((await herramienta("municipios_en_sequia", { departamento: "Tolima" })).municipios_con_dato, 4);
  assert.equal((await herramienta("municipios_en_sequia", { departamento: "Narnia" })).sin_datos, true);
});

test("recomendar_cultivo distingue la aptitud ausente", async () => {
  const { cultivos_principales: filas } = await herramienta("recomendar_cultivo", { municipio: "Espinal" });
  const aptitud = Object.fromEntries(filas.map((f) => [f.cultivo, f.aptitud_suelo_upra]));
  assert.equal(aptitud["Maíz"], "alta");
  assert.equal(aptitud["Arroz"], "sin dato");
  assert.equal(filas[0].periodo, "2019-2025");
  assert.equal(filas[0].hectareas_cosechadas_por_anio, 1000);
});

test("fase_enso y resumen_general salen de la base", async () => {
  const enso = await herramienta("fase_enso", {});
  assert.deepEqual(enso.ultimo_dato, { anio: 2026, mes: "octubre", fase: "El Niño", oni: 0.8 });
  const resumen = await herramienta("resumen_general", {});
  assert.equal(resumen.municipios, 5);
  assert.equal(resumen.anios_produccion_real, "2019-2025");
  assert.equal(resumen.precision_modelo.mae, 0.5);
  assert.deepEqual([resumen.entrenado_con_cosechas_hasta, resumen.precision_a_dos_anios], [2025, null], "lo que la versión no midió no se inventa");
  assert.match(resumen.nota, /a dos años se juzgan con precision_a_dos_anios/);
});

test("si no hay pronóstico del año en curso, se usa el último que haya", async () => {
  await consultar("SELECT 1");
  const conexion = await globalThis._alpaPool.connect();      // dentro de una transacción que se deshace: otras pruebas leen la misma base
  try {
    await conexion.query("BEGIN");
    await conexion.query("DELETE FROM pred_pronostico WHERE tipo = 'pronostico' AND anio >= $1", [ANIO]);
    const { rows: [{ anio, ultimo }] } = await conexion.query(`SELECT ${ANIO_PROXIMO} AS anio, (SELECT MAX(anio) FROM pred_pronostico WHERE tipo = 'pronostico') AS ultimo`);
    assert.equal(anio, ultimo);
    assert.ok(anio === null || anio < ANIO);
  } finally {
    await conexion.query("ROLLBACK");
    conexion.release();
  }
});

test("un texto hostil o un tipo inesperado no rompe la consulta", async () => {
  for (const municipio of ["'; DROP TABLE dim_municipio; --", "%", "_", "\\", 42, { a: 1 }, null]) {
    const r = await herramienta("buscar_prediccion", { municipio, cultivo: "maíz" });
    assert.equal(r.error, undefined, JSON.stringify(municipio));
  }
  assert.match((await herramienta("no_existe", {})).error, /no existe/);
  assert.equal((await consultar("SELECT COUNT(*)::int AS n FROM dim_municipio"))[0].n, 10);
});

/* ── Proveedores ─────────────────────────────────────────────────────── */

let proveedor;
beforeEach((t) => {
  for (const variable of ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "GROQ_API_KEY", "GROQ_BASE_URL"]) delete process.env[variable];
  t.after?.(() => proveedor?.cerrar());
});

const deClaude = (stop_reason, content) => ({ id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-6", stop_reason, stop_sequence: null, content, usage: { input_tokens: 1, output_tokens: 1 } });
const RAZONAMIENTO = { type: "thinking", thinking: "", signature: "firma" };

async function claude(...guion) {
  proveedor = await proveedorFalso(guion);
  Object.assign(process.env, { ANTHROPIC_API_KEY: "clave-de-prueba", ANTHROPIC_BASE_URL: proveedor.url });
}
async function groq(...guion) {
  proveedor = await proveedorFalso(guion);
  Object.assign(process.env, { GROQ_API_KEY: "clave-de-prueba", GROQ_BASE_URL: proveedor.url });
}

test("Claude: ejecuta las herramientas y devuelve los bloques sin alterarlos", async () => {
  const llamadas = [
    RAZONAMIENTO,
    { type: "tool_use", id: "tu_1", name: "buscar_prediccion", input: { municipio: "Espinal", cultivo: "maíz" } },
    { type: "tool_use", id: "tu_2", name: "fase_enso", input: {} },
  ];
  await claude(deClaude("tool_use", llamadas), deClaude("end_turn", [RAZONAMIENTO, { type: "text", text: "Se esperan 5,2 t/ha." }]));
  assert.equal(await responder(PREGUNTA), "Se esperan 5,2 t/ha.");

  const [primera, segunda] = proveedor.recibidas.map((r) => r.cuerpo);
  assert.equal(primera.model, "claude-sonnet-5-6");
  for (const retirado of ["temperature", "top_p", "top_k", "thinking"]) assert.equal(primera[retirado], undefined);
  assert.deepEqual(segunda.messages[1], { role: "assistant", content: llamadas });
  assert.deepEqual(segunda.messages[2].content.map((b) => [b.type, b.tool_use_id]), [["tool_result", "tu_1"], ["tool_result", "tu_2"]]);
  assert.match(segunda.messages[2].content[0].content, /"rendimiento_esperado_t_ha":5\.2/);
});

test("Claude: la última vuelta pide la respuesta sin más herramientas", async () => {
  const pide = deClaude("tool_use", [{ type: "tool_use", id: "tu_1", name: "fase_enso", input: {} }]);
  await claude(pide, pide, pide, pide, deClaude("end_turn", [{ type: "text", text: "Con lo consultado, El Niño." }]));
  assert.equal(await responder(PREGUNTA), "Con lo consultado, El Niño.");
  assert.deepEqual(proveedor.recibidas.map((r) => r.cuerpo.tool_choice?.type), [undefined, undefined, undefined, undefined, "none"]);
});

test("Groq: la última vuelta lleva lo consultado como texto y ninguna herramienta", async () => {
  const otra = pide('{"municipio":"Espinal","cultivo":"maíz"}');
  await groq(otra, otra, otra, otra, deGroq({ content: "Se esperan 5,2 t/ha." }));
  assert.equal(await responder(PREGUNTA), "Se esperan 5,2 t/ha.");
  const { tools, tool_choice, messages } = proveedor.recibidas.at(-1).cuerpo;
  assert.deepEqual([proveedor.recibidas.length, tools, tool_choice], [5, undefined, undefined]);
  assert.ok(messages.every((m) => m.role !== "tool" && !m.tool_calls));
  assert.match(messages.at(-1).content, /"rendimiento_esperado_t_ha":5\.2/);
});

test("un proveedor que no contesta no pasa del plazo de la pregunta", async (t) => {
  const registro = t.mock.method(console, "error", () => {});
  process.env.CHAT_PLAZO_MS = "400";
  t.after(() => delete process.env.CHAT_PLAZO_MS);
  for (const preparar of [claude, groq]) {
    for (const variable of ["ANTHROPIC_API_KEY", "GROQ_API_KEY"]) delete process.env[variable];
    await preparar({ silencio: true });
    const inicio = Date.now();
    await assert.rejects(responder(PREGUNTA), (e) => e instanceof ErrorModelo && e.estado === 502);
    assert.ok(Date.now() - inicio < 2000);
    await proveedor.cerrar();
  }
  assert.equal(registro.mock.callCount(), 2);      // un fallo, un registro
});

test("una respuesta cortada por longitud lo dice", async () => {
  await claude(deClaude("max_tokens", [{ type: "text", text: "Se esperan 5,2" }]));
  assert.match(await responder(PREGUNTA), /^Se esperan 5,2\n\n\(La respuesta quedó incompleta/);
  await proveedor.cerrar();
  delete process.env.ANTHROPIC_API_KEY;
  await groq({ choices: [{ finish_reason: "length", message: { role: "assistant", content: "Se esperan" } }] });
  assert.match(await responder(PREGUNTA), /^Se esperan\n\n\(La respuesta quedó incompleta/);
});

test("Claude: un rechazo sin texto no deja la respuesta vacía", async () => {
  await claude(deClaude("refusal", []));
  assert.match(await responder(PREGUNTA), /No pude procesar/);
});

test("un fallo del proveedor es 502, y 429 si está saturado, sin contar el motivo", async (t) => {
  t.mock.method(console, "error", () => {});
  const error = (tipo) => ({ type: "error", error: { type: tipo, message: "cuenta interna 123" } });
  await claude({ estado: 401, cuerpo: error("authentication_error") });
  await assert.rejects(responder(PREGUNTA), (e) => e instanceof ErrorModelo && e.estado === 502);
  await proveedor.cerrar();
  await claude({ estado: 429, cabeceras: { "retry-after": "0" }, cuerpo: error("rate_limit_error") });
  await assert.rejects(responder(PREGUNTA), (e) => e instanceof ErrorModelo && e.estado === 429);
});

const deGroq = (message) => ({ choices: [{ message: { role: "assistant", ...message } }] });
const pide = (argumentos) => deGroq({ content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "buscar_prediccion", arguments: argumentos } }] });

test("Groq: ejecuta herramientas y tolera argumentos mal formados", async () => {
  await groq(pide('{"municipio":"Espinal","cultivo":"maíz"}'), pide("{mal"), deGroq({ content: " Listo. " }));
  assert.equal(await responder(PREGUNTA), "Listo.");
  const ultima = proveedor.recibidas.at(-1).cuerpo.messages.filter((m) => m.role === "tool");
  assert.match(ultima[0].content, /5\.2/);
  assert.match(ultima[1].content, /no son JSON/);
});

test("Groq: una respuesta que no es JSON es 502", async (t) => {
  t.mock.method(console, "error", () => {});
  await groq({ estado: 200, texto: "<html>mantenimiento</html>" });
  await assert.rejects(responder(PREGUNTA), (e) => e instanceof ErrorModelo && e.estado === 502);
});

test("Groq: espera ante un 429 corto, cambia de modelo ante un 404 y no espera de más", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "warn", () => {});
  process.env.GROQ_MODEL = "retirado";
  t.after(() => delete process.env.GROQ_MODEL);
  await groq({ estado: 404, cuerpo: {} }, { estado: 429, cabeceras: { "retry-after": "0.01" }, cuerpo: {} }, deGroq({ content: "Listo." }));
  assert.equal(await responder(PREGUNTA), "Listo.");
  assert.deepEqual(proveedor.recibidas.map((r) => r.cuerpo.model), ["retirado", "openai/gpt-oss-20b", "openai/gpt-oss-20b"]);
  await proveedor.cerrar();
  await groq({ estado: 429, cabeceras: { "retry-after": "600" }, cuerpo: {} });
  await assert.rejects(responder(PREGUNTA), (e) => e.estado === 429);
  assert.equal(proveedor.recibidas.length, 1);
});
