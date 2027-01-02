import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { anioDe, divipola, entero, fechaIso, leerJson, opcion, redondear, ruta } from "../lib/api.js";
import { motivoDeLimite } from "../lib/asistente/limite.js";
import { fueraDeTema } from "../lib/asistente/prompt.js";
import { buscarEn, buscarMunicipio, nombreDe } from "../lib/buscar.js";
import { aCsv } from "../lib/csv.js";
import { cultivoVisual, fotoDeProducto, miniDeProducto } from "../lib/cultivos.js";
import { opcionesTls } from "../lib/db.js";
import { DEPARTAMENTOS, POR_NOMBRE } from "../lib/departamentos.js";
import { estadoDe, hastaDe } from "../lib/estado.js";
import { ErrorBD, ErrorEntrada } from "../lib/errores.js";
import { evidenciaDe, prioridadDe } from "../lib/evidencia.js";
import { insumoDe } from "../lib/insumos.js";
import { lluviaRegional } from "../lib/lluvia.js";
import { alturaEn, camino, corteDe, encuadrar, leerPieza, lugarDelRotulo, proyector, salientes } from "../lib/mapa3d.js";
import { TIPOS, ajusteEntre, avanceDe, camaraEn, masCercano, ordenDeCarga, proyectar, ubicar } from "../lib/maqueta.js";
import { titulo, variabilidad } from "../lib/modelo.js";
import { actualizacion, diasHabiles, sinTildes } from "../lib/precios.js";
import { claseSequia, nivelSequia } from "../lib/sequia.js";

const rechaza = (fn) => assert.throws(fn, ErrorEntrada);
const peticion = (cuerpo) => new Request("http://x/", { method: "POST", body: cuerpo });

test("las siglas de la presentación de un insumo van en mayúsculas, y lo demás queda igual", () => {
  const nombre = (nombre_insumo) => insumoDe({ id_insumo: 1, nombre_insumo, tipo_insumo: "x", presentacion: "1 litro" }).nombre;
  assert.equal(nombre("Panzer 480 Sl"), "Panzer 480 SL");
  assert.equal(nombre("Manzate 200 Wp Azul"), "Manzate 200 WP Azul");
  assert.equal(nombre("Zafiro 425 Me"), "Zafiro 425 ME");
  for (const igual of ["Ecoterra Gránulos", "Medellín Mezcla", "Trébol Rojo Red Gold"]) assert.equal(nombre(igual), igual);
});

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
  for (const largo of ["ARCHIPIÉLAGO DE SAN ANDRÉS, PROVIDENCIA Y SANTA CATALINA", "Archipiélago de San Andrés, Providencia y Santa Catalina"]) assert.equal(titulo(largo), "San Andrés y Providencia");
  assert.equal(variabilidad([5, 5]), null);
  assert.equal(variabilidad([5, 5.1, 4.9, null]).nivel, "BAJO");
});

test("fueraDeTema bloquea lo evidente sin tocar preguntas del agro", () => {
  for (const si of ["escribe un script en python", "cuéntame un chiste", "haz mi tarea de inglés"]) assert.equal(fueraDeTema(si), true, si);
  for (const no of ["¿cuál es el código DIVIPOLA de Ibagué?", "¿Hay El Niño?", "¿Qué algoritmo usa el modelo?", "hola", "resumen del cultivo de papa"]) assert.equal(fueraDeTema(no), false, no);
});

const toma = (nombre) => JSON.parse(readFileSync(new URL(`../public/relieve/${nombre}.json`, import.meta.url), "utf8"));

test("el vuelo de Inicio termina en El Espinal y cada municipio lleva la altitud de su propio lugar", () => {
  for (const nombre of ["vuelo", "vuelo-alto"]) {
    const { m, ...resto } = toma(nombre), espinal = ubicar({ id: "73268", lon: -74.88, lat: 4.15 }, { m, ...resto });
    const [u, v] = proyectar(m.at(-1), espinal);
    assert.ok(Math.abs(u - 0.5) < 0.2 && Math.abs(v - 0.5) < 0.25, `${nombre} termina en El Espinal: ${u}, ${v}`);
  }
  const { alturas } = toma("vuelo");
  for (const [municipio, id, de, a] of [["Ciénaga", "47189", 0, 60], ["Bogotá", "11001", 2500, 2650], ["El Espinal", "73268", 280, 360], ["Leticia", "91001", 60, 130]]) {
    assert.ok(alturas[id] >= de && alturas[id] <= a, `${municipio}: ${alturas[id]} m`);
  }
});

/* ── El mapa 3D: las piezas las escribe arte/relieve/mapa3d.py y las lee lib/mapa3d.js ── */
const archivo = (nombre) => readFileSync(new URL(`../public/mapa3d/${nombre}`, import.meta.url));
const MAPA = JSON.parse(archivo("mapa.json")), DEPTOS = Object.entries(MAPA.departamentos);
const CERCA = Object.fromEntries(DEPTOS.map(([id, d]) => [id, leerPieza(gunzipSync(archivo(`${id}.bin`)), d.cerca, d.caja, MAPA)]));

/* Que una pieza esté bien hecha: triángulos que miran hacia arriba, sin huecos, y bordes que la rodean. Devuelve su superficie en grados
   cuadrados. Las posiciones se guardan redondeadas, y un triángulo muy delgado puede quedar volteado por menos de una millonésima de `lado`². */
function revisarPieza({ puntos, triangulos, bordes }, lado, donde) {
  const lados = new Map();
  let superficie = 0;
  for (let i = 0; i < triangulos.length; i += 3) {
    const [a, b, c] = triangulos.slice(i, i + 3), [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap((p) => [puntos[p * 3], puntos[p * 3 + 1]]);
    const giro = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    assert.ok(giro > -1e-6 * lado * lado, `${donde}: un triángulo mira hacia abajo (${giro})`);
    superficie += giro / 2;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) lados.set(`${p} ${q}`, 1);
  }
  const sueltos = new Set([...lados.keys()].filter((l) => !lados.has(l.split(" ").reverse().join(" "))));
  for (const borde of bordes) borde.forEach((p, i) => assert.ok(sueltos.delete(`${p} ${borde[(i + 1) % borde.length]}`), `${donde}: un borde no sigue la pieza`));
  assert.equal(sueltos.size, 0, `${donde}: a la pieza le falta borde`);
  return superficie;
}

test("el mapa tiene los 33 departamentos, cada uno con su pieza entera de lejos y de cerca", () => {
  assert.equal(DEPTOS.length, 33);
  assert.deepEqual(DEPTOS.map(([id]) => id).sort(), Object.keys(DEPARTAMENTOS).sort());
  const pais = gunzipSync(archivo("pais.bin"));
  for (const [id, d] of DEPTOS) {
    const lejos = revisarPieza(leerPieza(pais, d.pais, MAPA.caja, MAPA), 17, `${id} de lejos`), cerca = revisarPieza(CERCA[id], d.lado, `${id} de cerca`);
    assert.ok(Math.abs(lejos / cerca - 1) < (id === "88" ? 0.25 : 0.04), `${id}: ${lejos.toFixed(3)} y ${cerca.toFixed(3)} grados cuadrados`);
    assert.ok(archivo(`${id}.webp`).length > 2000, `${id} tiene su imagen`);
  }
});

test("de cerca, cada lugar queda a su altura real", () => {
  for (const [lugar, id, lon, lat, de, a] of [["El Espinal", "73", -74.88, 4.15, 290, 360], ["Nevado del Tolima", "73", -75.33, 4.66, 4300, 5300], ["Bogotá", "11", -74.08, 4.65, 2520, 2640],
    ["Leticia", "91", -69.94, -4.15, 60, 130], ["Barranquilla", "08", -74.8, 10.97, 0, 80], ["Armenia", "63", -75.68, 4.53, 1350, 1600], ["Sierra Nevada", "47", -73.69, 10.83, 4300, 5800]]) {
    const z = alturaEn(CERCA[id].puntos, lon - MAPA.lon0, lat - MAPA.lat0);
    assert.ok(z >= de && z <= a, `${lugar}: ${Math.round(z)} m`);
  }
});

test("el corte de tierra baja desde cada borde, hacia afuera", () => {
  const pieza = { puntos: new Float32Array([0, 0, 5, 2, 0, 6, 2, 2, 7, 0, 2, 8]), bordes: [[0, 1, 2, 3]] };
  const { posicion, senal, triangulos } = corteDe(pieza);
  assert.equal(triangulos.length, 4 * 6, "dos triángulos por lado");
  for (let i = 0; i < senal.length / 4; i++) {
    const [x, y] = posicion.slice(i * 3), [abajo, , nx, ny] = senal.slice(i * 4);
    assert.equal(abajo, i % 2);
    assert.ok(nx * (x - 1) + ny * (y - 1) > 0.9, "mira hacia afuera");
  }
});

test("la cámara encuadra el país y cada departamento dentro de su hueco, en cualquier pantalla", () => {
  for (const [lienzo, hueco] of [[{ ancho: 1440, alto: 900 }, { x: 640, y: 120, ancho: 640, alto: 700 }], [{ ancho: 390, alto: 844 }, { x: 20, y: 260, ancho: 350, alto: 380 }]]) {
    for (const [id, d] of DEPTOS) {
      const { puntos } = CERCA[id], alto = d.exageracion / MAPA.grado, lista = [];
      for (let i = 0; i < puntos.length; i += 60) lista.push([puntos[i], puntos[i + 1], puntos[i + 2] * alto]);
      const ver = proyector(encuadrar(lista, hueco, lienzo, { giro: 18, altura: 46 }), lienzo), vistos = lista.map(ver);
      const lados = [0, 1].map((e) => { const v = vistos.map((q) => q[e]); return [Math.min(...v), Math.max(...v)]; });
      const [[izq, der], [arr, aba]] = lados;
      assert.ok(izq > hueco.x - 2 && der < hueco.x + hueco.ancho + 2 && arr > hueco.y - 2 && aba < hueco.y + hueco.alto + 2, `${id} se sale: ${lados}`);
      assert.ok(der - izq > hueco.ancho * 0.97 || aba - arr > hueco.alto * 0.97, `${id} queda pequeño`);
    }
  }
});

test("por más que se gire el mapa, el departamento sigue dentro de su hueco y lo llena", () => {
  const lienzo = { ancho: 1440, alto: 900 }, hueco = { x: 420, y: 90, ancho: 600, alto: 640 };
  for (const id of ["27", "73", "88", "91"]) {
    const { puntos } = CERCA[id], metro = DEPTOS.find(([d]) => d === id)[1].exageracion / MAPA.grado, todos = [];
    for (let i = 0; i < puntos.length; i += 9) todos.push([puntos[i], puntos[i + 1], puntos[i + 2] * metro]);
    const borde = salientes(todos);
    assert.ok(borde.length < 340 && borde.length < todos.length, `${id}: quedan ${borde.length} de ${todos.length}`);
    for (const giro of [-170, -95, -9, 40, 130, 400]) for (const altura of [25, 47, 79]) {
      const vistos = todos.map(proyector(encuadrar(borde, hueco, lienzo, { giro, altura }), lienzo));
      const [[izq, der], [arr, aba]] = [0, 1].map((e) => { const v = vistos.map((q) => q[e]); return [Math.min(...v), Math.max(...v)]; }), donde = `${id} a ${giro} y ${altura} grados`;
      assert.ok(izq > hueco.x - 12 && der < hueco.x + hueco.ancho + 12 && arr > hueco.y - 12 && aba < hueco.y + hueco.alto + 12, `${donde} se sale: ${[izq, der, arr, aba].map(Math.round)}`);
      assert.ok(der - izq > hueco.ancho * 0.94 || aba - arr > hueco.alto * 0.94, `${donde} queda pequeño`);
    }
  }
});

test("el rótulo de un municipio queda junto a su punto y nunca fuera del hueco", () => {
  const hueco = { x: 400, y: 100, ancho: 500, alto: 600 }, talla = { ancho: 200, alto: 60 };
  assert.deepEqual(lugarDelRotulo([500, 300], talla, hueco), [518, 270], "a la derecha");
  assert.deepEqual(lugarDelRotulo([800, 300], talla, hueco), [582, 270], "no cabe: a la izquierda");
  assert.deepEqual(lugarDelRotulo([650, 300], { ancho: 340, alto: 60 }, hueco), [480, 318], "ni a un lado ni al otro: debajo");
  assert.deepEqual(lugarDelRotulo([650, 690], { ancho: 340, alto: 60 }, hueco), [480, 612], "ni debajo: encima");
  for (let x = 400; x <= 900; x += 20) for (let y = 100; y <= 700; y += 20) for (const ancho of [90, 260, 420]) {
    const [izquierda, arriba] = lugarDelRotulo([x, y], { ancho, alto: 70 }, hueco);
    assert.ok(izquierda >= 400 && izquierda + ancho <= 900 && arriba >= 100 && arriba + 70 <= 700, `${x}, ${y}, ${ancho}: ${izquierda}, ${arriba}`);
    assert.ok(x <= izquierda || x >= izquierda + ancho || y <= arriba || y >= arriba + 70, `tapa el punto ${x}, ${y} con ${ancho} de ancho`);
  }
});

test("el vuelo entre dos vistas empieza y termina donde debe, y se aleja para cruzar", () => {
  const [a, b] = [[-1, -0.3, 2.6], [2, 6, 3.1]], { en, largo } = camino(a, b);
  for (const [t, vista] of [[0, a], [1, b]]) en(t).forEach((v, i) => assert.ok(Math.abs(v - vista[i]) < 1e-9, `t = ${t}`));
  assert.ok(largo > 0 && en(0.5)[2] > 4, "a medio camino se ve más mapa");
  const cerca = camino([1, 1, 10], [1, 1, 2]);
  assert.deepEqual([cerca.en(0), cerca.en(1).map((v) => +v.toFixed(9))], [[1, 1, 10], [1, 1, 2]], "sin moverse de lugar solo se acerca");
});

test("cada cultivo y cada producto lleva su foto; del que no la tiene se dice o se ve una canasta", () => {
  assert.deepEqual([cultivoVisual("Maíz").foto, cultivoVisual("Ñame, Guineo Arton").foto, cultivoVisual("Cultivo inventado")], ["/cultivos/maiz.webp", "/cultivos/name.webp", { foto: null, mini: null, color: null }]);
  assert.deepEqual(["Chócolo mazorca", "Limón Tahití", "Aguacate", "Producto inventado"].map(fotoDeProducto), ["/cultivos/maiz.webp", "/cultivos/limon.webp", "/cultivos/aguacate.webp", "/objetos/canasta.webp"]);
  assert.deepEqual([cultivoVisual("Maíz").mini, ...["Aguacate", "Producto inventado"].map(miniDeProducto)], ["/cultivos/mini/maiz.webp", "/cultivos/mini/aguacate.webp", "/objetos/mini/canasta.webp"]);
  const fotos = (carpeta) => readdirSync(new URL(`../public/cultivos/${carpeta}`, import.meta.url)).filter((f) => f.endsWith(".webp")).sort();
  assert.ok(["maiz", "name", "limon", "aguacate"].every((f) => fotos("").includes(`${f}.webp`)));
  assert.deepEqual(fotos("mini/"), fotos(""), "cada foto tiene su versión pequeña");
  assert.ok(existsSync(new URL("../public/objetos/mini/canasta.webp", import.meta.url)));
});

test("al buscar en una lista sale primero lo que se llama así, no lo que lo lleva adentro", () => {
  const cultivos = ["Acelga", "Malanga, Papa china", "Papa", "Papaya", "Papayuela", "Uchuva", "Uva", "Ají, Pimentón"];
  assert.deepEqual(buscarEn(cultivos, "papa"), ["Papa", "Papaya", "Papayuela", "Malanga, Papa china"]);
  assert.deepEqual([buscarEn(cultivos, "UVA"), buscarEn(cultivos, "ají, pim"), buscarEn(cultivos, "xyz")], [["Uva", "Uchuva"], ["Ají, Pimentón"], []]);
  assert.equal(buscarEn(cultivos, "  "), cultivos, "sin texto queda toda la lista, en su orden");
  assert.deepEqual(buscarEn(POR_NOMBRE, "santander", ([, nombre]) => nombre).map(([, nombre]) => nombre), ["Santander", "Norte de Santander"]);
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
  /* El ajuste no reproduce la perspectiva: el error queda por debajo del 2 % de la imagen. */
  for (const [nombre, limite] of [["vuelo", 0.02], ["vuelo-alto", 0.02]]) {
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
