import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { anioDe, divipola, entero, fechaIso, leerJson, opcion, redondear, ruta } from "../lib/api.js";
import { motivoDeLimite } from "../lib/asistente/limite.js";
import { fueraDeTema } from "../lib/asistente/prompt.js";
import { aCsv } from "../lib/csv.js";
import { opcionesTls } from "../lib/db.js";
import { estadoDe, hastaDe } from "../lib/estado.js";
import { ErrorBD, ErrorEntrada } from "../lib/errores.js";
import { evidenciaDe, prioridadDe } from "../lib/evidencia.js";
import { lluviaRegional } from "../lib/lluvia.js";
import { TIPOS, ajusteEntre, avanceDe, buscarMunicipio, camaraEn, nombreDe, masCercano, ordenDeCarga, proyectar, ubicar } from "../lib/maqueta.js";
import { titulo, variabilidad } from "../lib/modelo.js";
import { actualizacion, diasHabiles, sinTildes } from "../lib/precios.js";
import { claseSequia, nivelSequia } from "../lib/sequia.js";

const rechaza = (fn) => assert.throws(fn, ErrorEntrada);
const peticion = (cuerpo) => new Request("http://x/", { method: "POST", body: cuerpo });

test("divipola conserva el cero inicial y solo acepta cinco dígitos en texto", () => {
  assert.equal(divipola("05001"), "05001");
  for (const malo of [5001, 73268, "5001", "87abc", "073268", "", null, undefined, ["73268"], {}]) rechaza(() => divipola(malo));
});

test("entero y anioDe acotan los valores que llegarían a PostgreSQL", () => {
  assert.equal(entero("87", "id"), 87);
  assert.equal(anioDe(2027), 2027);
  for (const malo of ["87abc", "1.5", 1.5, 0, -1, "", null, true, [1], 2147483648, "1e3"]) rechaza(() => entero(malo, "id"));
  for (const malo of [1999, 2101, 40000]) rechaza(() => anioDe(malo));
});

test("fechaIso y opcion solo dejan pasar lo que la consulta espera", () => {
  assert.equal(fechaIso("2026-12-30", "fecha"), "2026-12-30");
  for (const mala of ["2026-02-30", "2026-13-01", "30/12/2026", "2026-12-30T00:00", "ayer"]) rechaza(() => fechaIso(mala, "fecha"));
  assert.deepEqual([opcion(null, "orden", ["a", "b"]), opcion("b", "orden", ["a", "b"])], ["a", "b"]);
  rechaza(() => opcion("precio; DROP TABLE x", "orden", ["a", "b"]));
});

test("aCsv: punto y coma, coma decimal, BOM y ninguna fórmula", () => {
  assert.equal(aCsv(["Mercado", "Precio"], [["Ibagué, Plaza La 21", 2200.5], ["Dice \"hoy\"; mañana", null], ["dos\nlíneas", -3.1]]),
    '\uFEFFMercado;Precio\r\nIbagué, Plaza La 21;2200,5\r\n"Dice ""hoy""; mañana";\r\n"dos\nlíneas";-3,1\r\n');
  for (const formula of ["=1+1", "+1", "-1", "@SUM(A1)", " =1+1", "\t=1+1"]) {
    assert.ok(aCsv(["a"], [[formula]]).includes(`\r\n'${formula}`), formula);
  }
  assert.equal(aCsv(["a"], [["=HIPERVINCULO(\"x\";1)"]]).split("\r\n")[1], '"\'=HIPERVINCULO(""x"";1)"');
});

test("un boletín está atrasado cuando pasan más de tres días hábiles", () => {
  assert.equal(diasHabiles("2026-12-24", "2026-12-28"), 2);     // jueves a lunes
  assert.equal(diasHabiles("2026-12-25", "2026-12-27"), 0);     // viernes a domingo
  assert.deepEqual(actualizacion("2026-12-24", "2026-12-29"), { fecha: "2026-12-24", dias_habiles: 3, atrasado: false });
  assert.equal(actualizacion("2026-12-24", "2026-12-30").atrasado, true);
  assert.equal(actualizacion("2026-12-31", "2026-12-30").dias_habiles, 0);
  assert.equal(actualizacion(null), null);
  assert.equal(sinTildes("Ñame Hartón"), "NAME HARTON");
});

test("una fuente está atrasada cuando ya debería haber un dato más nuevo", () => {
  assert.deepEqual(["2020-02 a 2026-11", "2024-02", "2019-2025", "2020-02-01 a 2026-12-29", "Mapas vigentes", null].map(hastaDe),
    ["2026-11-30", "2024-02-29", "2025-12-31", "2026-12-29", null, null]);
  const estado = (id, hasta, hoy) => estadoDe(id, hasta, hoy).estado;
  assert.deepEqual(["2026-12-24", "2026-12-23"].map((d) => estado("SIPSA-DIARIO", d, "2026-12-29")), ["al_dia", "atrasada"]);
  assert.deepEqual(["2027-02-28", "2027-03-01"].map((hoy) => estado("CHIRPS", "2026-11-30", hoy)), ["al_dia", "atrasada"]);
  assert.deepEqual(["2027-09-27", "2027-09-28"].map((hoy) => estado("uejq-wxrr", "2025-12-31", hoy)), ["al_dia", "atrasada"]);
  assert.deepEqual(estadoDe("CNA-2014", "2014-12-31"), { frecuencia: "unica", estado: null });
  assert.deepEqual(estadoDe("SIPRA", null), { frecuencia: null, estado: null });
});

test("redondear no convierte un dato ausente en cero", () => {
  assert.equal(redondear(null), null);
  assert.equal(redondear("n/d"), null);
  assert.equal(redondear("4.6789"), 4.68);
});

test("leerJson exige un objeto JSON de tamaño razonable", async () => {
  assert.deepEqual(await leerJson(peticion('{"a":1}')), { a: 1 });
  for (const malo of ["", "{", "[]", "null", "3"]) await assert.rejects(leerJson(peticion(malo)), { estado: 400 });
  await assert.rejects(leerJson(peticion(`{"a":"${"x".repeat(50)}"}`), { maximo: 20 }), { estado: 413 });
});

test("leerJson deja de leer un cuerpo que supera el máximo", async () => {
  let leidos = 0;
  const cuerpo = new ReadableStream({
    pull(flujo) {
      if (leidos === 1000) return flujo.close();
      leidos += 1;
      flujo.enqueue(new Uint8Array(1000));
    },
  });
  const envio = new Request("http://x/", { method: "POST", body: cuerpo, duplex: "half" });
  await assert.rejects(leerJson(envio, { maximo: 5000 }), { estado: 413 });
  assert.ok(leidos < 10, `leyó ${leidos} partes`);
});

test("un límite de cero cierra el asistente", async (t) => {
  t.after(() => delete process.env.CHAT_LIMIT_IP_DIA);
  process.env.CHAT_LIMIT_IP_DIA = "0";
  assert.match(await motivoDeLimite(peticion("{}")), /cerrado/);
});

test("ruta traduce cada fallo sin revelar detalles internos", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  const con = async (error) => {
    const r = await ruta("prueba", () => { throw error; }, { cache: "public" })(peticion("{}"));
    return { estado: r.status, cache: r.headers.get("cache-control"), cuerpo: await r.text() };
  };
  const invalida = await con(new ErrorEntrada("anio inválido"));
  assert.equal(invalida.estado, 400);
  assert.match(invalida.cuerpo, /anio inválido/);
  for (const [error, estado] of [[new ErrorBD(new Error("password de db.interna")), 503], [new Error("password de db.interna"), 500]]) {
    const r = await con(error);
    assert.equal(r.estado, estado);
    assert.equal(r.cache, "no-store");
    assert.doesNotMatch(r.cuerpo, /password|interna\b/);
  }
});

test("opcionesTls: sin cifrar solo en local; verify-ca y verify-full exigen la CA", () => {
  assert.equal(opcionesTls("localhost", {}), false);
  assert.deepEqual(opcionesTls("10.0.0.5", {}), { rejectUnauthorized: false });
  const ca = "-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----";
  const completa = opcionesTls("10.0.0.5", { DB_SSL: "verify-full", DB_SSL_CA: ca });
  assert.equal(completa.rejectUnauthorized, true);
  assert.equal(completa.host, "10.0.0.5");
  assert.equal(completa.checkServerIdentity, undefined);
  assert.match(completa.ca, /\nABC\n/);
  assert.equal(opcionesTls("10.0.0.5", { DB_SSL: "verify-ca", DB_SSL_CA: ca }).checkServerIdentity(), undefined);
  assert.throws(() => opcionesTls("10.0.0.5", { DB_SSL: "verify-full" }), /DB_SSL_CA/);
  assert.throws(() => opcionesTls("10.0.0.5", { DB_SSL: "no-verify" }), /no admite/);
});

const VERSION = { id: 7, fecha_corte: "2026-08-28", fuentes: [{ nombre: "EVA", fecha_disponible: "2026-08-28", referencia: "https://x" }] };
const prioridad = (cambios = {}, version = VERSION) =>
  prioridadDe({ evidencia: evidenciaDe(version), high: 4, referencia: { anio: 2025, valor: 5 }, ...cambios });

test("prioridad: revisar solo si el límite superior queda por debajo de la referencia", () => {
  assert.equal(prioridad().nivel, "revisar");
  assert.equal(prioridad({ high: 5 }).nivel, "monitorear");
  assert.equal(prioridad({ high: 6 }).nivel, "monitorear");
  assert.match(prioridad().motivo, /4,00 t\/ha.*5,00 t\/ha en 2025/);
});

test("prioridad: si falta un insumo dice cuál y no da referencia", () => {
  const casos = [
    [prioridad({ referencia: { valor: null, anio: null } }), /rendimiento observado/],
    [prioridad({ referencia: { valor: 5, anio: null } }), /rendimiento observado/],
    [prioridad({ high: null }), /rango/],
    [prioridad({}, { ...VERSION, fecha_corte: null }), /fecha de corte/],
    [prioridad({}, { ...VERSION, fecha_corte: "2026-02-31" }), /fecha de corte/],
    [prioridad({}, { ...VERSION, fuentes: [] }), /procedencia/],
    [prioridad({}, { ...VERSION, fuentes: [{ nombre: "EVA" }] }), /procedencia/],
    [prioridad({}, null), /versión.*fecha de corte.*procedencia/],
  ];
  for (const [r, motivo] of casos) {
    assert.equal(r.nivel, "sin_evidencia");
    assert.equal(r.referencia_t_ha, null);
    assert.match(r.motivo, motivo);
  }
});

test("la fecha de una fuente solo es de consulta si la fuente lo declara", () => {
  const con = (extra) => evidenciaDe({ ...VERSION, fuentes: [{ ...VERSION.fuentes[0], ...extra }] }).fuentes[0].fecha_es_consulta;
  assert.deepEqual([con({}), con({ fecha_es_consulta: false }), con({ fecha_es_consulta: null }), con({ fecha_es_consulta: true })], [false, false, false, true]);
});

test("la lluvia de una región alerta solo si la diferencia es concluyente", () => {
  const regiones = [
    { region: "Caribe", el_nino_pct: -18.8, la_nina_pct: 22.9, valor_p: 0.013 }, { region: "Amazonía", el_nino_pct: -3.1, la_nina_pct: 1.8, valor_p: 0.155 },
  ];
  const seca = lluviaRegional("El Niño", "Caribe", regiones);
  assert.equal(seca.alerta, true);
  assert.match(seca.texto, /en la región Caribe ha llovido 18,8\s% menos de lo normal\. .*riego.* departamento completo\.$/);
  assert.match(lluviaRegional("La Niña", "Caribe", regiones).texto, /22,9\s% más .*drenaje/);
  const dudosa = lluviaRegional("El Niño", "Amazonía", regiones);
  assert.equal(dudosa.alerta, false);
  assert.match(dudosa.texto, /no es concluyente/);
  assert.equal(lluviaRegional("Neutro", "Caribe", regiones).alerta, false);
  for (const [fase, region] of [["El Niño", null], ["El Niño", "Insular"], [null, "Caribe"]]) assert.equal(lluviaRegional(fase, region, regiones), null);
});

test("la sequía empieza justo en un SPI-3 de −1, y sin dato no hay nivel", () => {
  assert.deepEqual([-2.01, -2, -1.99, -1, -0.996, 0, 0.99, 1].map(nivelSequia), ["extrema", "extrema", "sequia", "sequia", "normal", "normal", "normal", "lluvia"]);
  assert.deepEqual([null, undefined, NaN].map(nivelSequia), [null, null, null]);
  assert.deepEqual([[-2, "Sequía severa"], [-1.5, "Sequía moderada"], [-1, "Normal"], [-0.99, "Normal"]].map(([s, c]) => claseSequia(s, c)),
    ["Sequía extrema", "Sequía severa", "Sequía moderada", "Normal"]);
});

test("titulo y variabilidad", () => {
  assert.equal(titulo("SAN JOSÉ DE CÚCUTA"), "San José de Cúcuta");
  assert.equal(titulo("BOGOTÁ, D.C."), "Bogotá, D.C.");
  assert.equal(variabilidad([5, 5]), null);
  assert.equal(variabilidad([5, 5.1, 4.9, null]).nivel, "BAJO");
});

test("fueraDeTema bloquea lo evidente sin tocar preguntas del agro", () => {
  for (const si of ["escribe un script en python", "cuéntame un chiste", "haz mi tarea de inglés"]) assert.equal(fueraDeTema(si), true, si);
  for (const no of ["¿cuál es el código DIVIPOLA de Ibagué?", "¿Hay El Niño?", "¿Qué algoritmo usa el modelo?", "hola", "resumen del cultivo de papa"]) assert.equal(fueraDeTema(no), false, no);
});

const toma = (nombre) => JSON.parse(readFileSync(new URL(`../public/relieve/${nombre}.json`, import.meta.url), "utf8"));
/* Los extremos del país y las islas: si estos caben en la imagen, caben todos. */
const EXTREMOS = [["Uribia", "44847", -72.27, 11.71], ["Leticia", "91001", -69.94, -4.2], ["Tumaco", "52835", -78.81, 1.8], ["Inírida", "94001", -67.92, 3.87],
  ["Puerto Carreño", "99001", -67.49, 6.19], ["San Andrés", "88001", -81.7, 12.58], ["Providencia", "88564", -81.37, 13.35]].map(([municipio, id, lon, lat]) => ({ municipio, id, lon, lat }));

test("todos los municipios caen dentro de la maqueta desde cualquier ángulo, también las islas", () => {
  const giro = toma("giro");
  for (const [i, m] of giro.m.entries()) for (const p of EXTREMOS) {
    const [u, v] = proyectar(m, ubicar(p, giro));
    assert.ok(u > 0 && u < 1 && v > 0 && v < 1, `${p.municipio} en el cuadro ${i}: ${u}, ${v}`);
  }
  for (const nombre of ["vuelo", "vuelo-alto"]) {
    const { m, ...resto } = toma(nombre), espinal = ubicar({ id: "73268", lon: -74.88, lat: 4.15 }, { m, ...resto });
    const [u, v] = proyectar(m.at(-1), espinal);
    assert.ok(Math.abs(u - 0.5) < 0.2 && Math.abs(v - 0.5) < 0.25, `${nombre} termina en El Espinal: ${u}, ${v}`);
  }
});

test("cada municipio lleva la altitud de su propio lugar", () => {
  const { alturas } = toma("giro");
  for (const [municipio, id, de, a] of [["Ciénaga", "47189", 0, 60], ["Bogotá", "11001", 2500, 2650], ["El Espinal", "73268", 280, 360], ["Leticia", "91001", 60, 130]]) {
    assert.ok(alturas[id] >= de && alturas[id] <= a, `${municipio}: ${alturas[id]} m`);
  }
});

test("un municipio se encuentra como lo escribe la gente, y si hay varios se preguntan", () => {
  const lugares = [["Santiago de Cali", "Valle del Cauca"], ["California", "Santander"], ["Calima", "Valle del Cauca"], ["Espinal", "Tolima"], ["Saldaña", "Tolima"],
    ["Bogotá, D.C.", "Bogotá, D.C."], ["Cartagena de Indias", "Bolívar"], ["Cartagena del Chairá", "Caquetá"], ["Villanueva", "Casanare"], ["Villanueva", "La Guajira"],
    ["El Carmen", "Norte de Santander"], ["El Carmen de Bolívar", "Bolívar"], ["La Plata", "Huila"], ["Elías", "Huila"], ["San Luis", "Tolima"], ["Cerro de San Antonio", "Magdalena"]].map(([municipio, departamento], id) => ({ id, municipio, departamento }));
  const elegido = (t) => { const p = buscarMunicipio(lugares, t).elegido; return p && nombreDe(p); };
  const opciones = (t) => buscarMunicipio(lugares, t).opciones.map(nombreDe);
  assert.equal(elegido("Cali"), "Santiago de Cali, Valle del Cauca", "una palabra completa pesa más que un comienzo");
  for (const t of ["bogota", "Bogota DC", "Bogotá, D.C."]) assert.equal(elegido(t), "Bogotá, D.C.", t);
  assert.equal(elegido("la p"), "La Plata, Huila", "el artículo también cuenta mientras se escribe");
  assert.deepEqual([elegido("el"), opciones("el").includes("Elías, Huila")], [null, true], "«el» no es Elías");
  assert.deepEqual(opciones("san"), ["San Luis, Tolima", "Cerro de San Antonio, Magdalena", "Santiago de Cali, Valle del Cauca"], "primero los que empiezan así");
  assert.deepEqual([buscarMunicipio(lugares, "ca", 2).opciones.length, buscarMunicipio(lugares, "ca", 2).total > 2], [2, true], "dice cuántos hay");
  assert.equal(elegido("El Espinal"), "Espinal, Tolima", "el artículo no estorba");
  assert.equal(elegido("saldana, tolima"), "Saldaña, Tolima");
  assert.equal(elegido("sald"), "Saldaña, Tolima", "basta el comienzo si no hay otro");
  assert.equal(elegido("el carmen"), "El Carmen, Norte de Santander");
  assert.equal(elegido("Villanueva"), null);
  assert.deepEqual(opciones("villanueva"), ["Villanueva, Casanare", "Villanueva, La Guajira"]);
  assert.deepEqual([elegido("cartagena"), opciones("cartagena")], [null, ["Cartagena de Indias, Bolívar", "Cartagena del Chairá, Caquetá"]]);
  for (const t of ["", "c", "zzz", "tolima", " , "]) assert.deepEqual([elegido(t), opciones(t)], [null, []], `«${t}»`);
});

test("entre dos cuadros la imagen se ajusta a donde caen los puntos", () => {
  /* El ajuste no reproduce la perspectiva: en el giro no se nota y en el vuelo queda por debajo del 2 % de la imagen. */
  for (const [nombre, limite] of [["giro", 0.002], ["vuelo", 0.02], ["vuelo-alto", 0.02]]) {
    const { m } = toma(nombre);
    ajusteEntre(m[0], m[0]).forEach((v, i) => assert.ok(Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-9, "sin moverse no cambia"));
    for (let i = 0; i < m.length - 1; i++) {
      const camara = camaraEn(m, i + 0.5), t = ajusteEntre(m[i], camara);
      for (let x = -7; x <= 7; x++) for (let y = -9; y <= 9; y++) {
        const antes = proyectar(m[i], [x, y, 0]), real = proyectar(camara, [x, y, 0]);
        if (!antes || !real || [...antes, ...real].some((v) => v < 0.05 || v > 0.95)) continue;
        const puesto = [t[0] * antes[0] + t[2] * antes[1] + t[4], t[1] * antes[0] + t[3] * antes[1] + t[5]];
        const error = Math.hypot(puesto[0] - real[0], puesto[1] - real[1]);
        assert.ok(error < limite, `${nombre}, cuadro ${i}: ${error}`);
      }
    }
  }
  assert.equal(proyectar([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1], [0, 0, 0]), null, "lo que queda detrás de la cámara no se dibuja");
});

test("los cuadros se cargan repartidos y sin repetir, y se muestra el más cercano", () => {
  assert.deepEqual(ordenDeCarga(41).slice(0, 3), [0, 16, 32]);
  assert.deepEqual([...ordenDeCarga(41)].sort((a, b) => a - b), Array.from({ length: 41 }, (_, i) => i));
  const cargados = new Array(9);
  assert.equal(masCercano(cargados, 4), -1);
  cargados[0] = cargados[7] = "imagen";
  assert.equal(masCercano(cargados, 4), 7);
  assert.equal(masCercano(cargados, 3), 0);
});

test("en el vuelo, la imagen ajustada cubre siempre la escena", () => {
  const fuera = 0.04 / 1.08;     // lo que la imagen se sale de la escena (.vuelo-toma)
  for (const nombre of ["vuelo", "vuelo-alto"]) {
    const { m } = JSON.parse(readFileSync(new URL(`../public/relieve/${nombre}.json`, import.meta.url)));
    for (const salto of [1, 2]) for (let q = 0; q <= m.length - 1; q += 0.25) {
      const k = masCercano(m.map((_, i) => i % salto === 0), Math.round(q)), [a, b, c, d, e, f] = ajusteEntre(m[k], camaraEn(m, q));
      for (const u of [fuera, 1 - fuera]) for (const v of [fuera, 1 - fuera]) {
        const x = (d * (u - e) - c * (v - f)) / (a * d - b * c), y = (a * (v - f) - b * (u - e)) / (a * d - b * c);
        assert.ok(Math.min(x, y) >= 0 && Math.max(x, y) <= 1, `${nombre}, cuadro ${q}: la esquina cae en ${x.toFixed(3)}, ${y.toFixed(3)}`);
      }
    }
  }
});

test("lo recorrido de un bloque va de 0 a 1, sea más alto que la pantalla o quepa en ella", () => {
  const alto = 800;
  for (const [caja, parte] of [[[10, 2400], 0], [[-800, 2400], 0.5], [[-1600, 2400], 1], [[-3000, 2400], 1]]) assert.equal(avanceDe({ top: caja[0], height: caja[1] }, alto), parte);
  const pieza = (top) => avanceDe({ top, height: 348 }, alto);
  assert.equal(pieza(800), 0, "antes de asomar la mitad no ha empezado");
  assert.ok(pieza(400) > 0.3 && pieza(400) < 0.7, "a media pantalla va por la mitad");
  assert.equal(pieza(90), 1, "termina antes de salir de la pantalla");
});

test("cada tipo de punto se distingue por su forma, no solo por su color", () => {
  for (const grupo of [["extrema", "sequia", "normal", "lluvia"], ["sube", "estable", "baja"]]) {
    assert.equal(new Set(grupo.map((t) => TIPOS[t].forma)).size, grupo.length);
    assert.equal(new Set(grupo.map((t) => TIPOS[t].color)).size, grupo.length);
  }
});
