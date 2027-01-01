/* Las páginas en un navegador real contra la web construida: con la semilla sintética, con la base migrada pero
   vacía y con la base caída. Sin Chrome ni Edge se omite, salvo en CI. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import axe from "axe-core";
import { TABLERO } from "../app/components/tableros.js";
import { consultar } from "../lib/db.js";
import { RAIZ_WEB, arrancarTodo, arrancarWeb, proveedorFalso, sembrarPrecios } from "./apoyo.mjs";
import { EJECUTABLE, abrirNavegador } from "./navegador.mjs";

const PANEL = "[role=tabpanel][data-state=active]";
const PAGINAS = ["/", "/prioridades", "/prediccion", "/precios", "/precios?vista=informe", "/precios/serie?producto=1&mercado=1",
  "/precios/insumos", "/precios/insumos/serie?insumo=1", "/datos", "/asistente", "/metodologia", "/sistema"];
/* Base migrada y sin datos. Sin DB_VACIA se crea con load.migrate, que necesita Python con requirements.txt, y se borra
   al terminar. */
const PROPIA = !process.env.DB_VACIA;
const VACIA = process.env.DB_VACIA || `alpa_paginas_${process.pid}`;
const omitir = !EJECUTABLE && !process.env.CI && "No hay un Chrome o Edge instalado (CHROME_PATH permite indicarlo).";

/* El ETL prefiere sus nombres (SUPABASE_DB_*) y los lee de .env: sin fijarlos aquí, migraría la base de quien corre las pruebas. */
const paraElEtl = (base) => Object.fromEntries(Object.entries({ ...process.env, DB_NAME: base })
  .filter(([k]) => /^DB_(HOST|PORT|NAME|USER|PASSWORD)$/.test(k)).flatMap(([k, v]) => [[k, v], [`SUPABASE_${k}`, v]]));

let navegador;
let modelo;
const web = {};

before(async () => {
  if (omitir) return;
  await sembrarPrecios();
  if (PROPIA) {
    await consultar(`CREATE DATABASE ${VACIA}`, [], { reintentar: false });
    await promisify(execFile)("python", ["-m", "load.migrate"], {
      cwd: path.join(RAIZ_WEB, ".."), env: { ...process.env, ...paraElEtl(VACIA), PYTHONUTF8: "1" },
    });
  }
  modelo = await proveedorFalso([{
    id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-6", stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: "Se esperan **5,2 t/ha**." }], usage: { input_tokens: 1, output_tokens: 1 },
  }]);
  const sinClaves = { ANTHROPIC_API_KEY: "", GROQ_API_KEY: "" };
  const servir = async (caso, entorno) => { web[caso] = await arrancarWeb({ ...sinClaves, ...entorno }); };
  await arrancarTodo([
    servir("datos", { ANTHROPIC_API_KEY: "clave-de-prueba", ANTHROPIC_BASE_URL: modelo.url, CHAT_HASH_SALT: "paginas" }),
    servir("vacia", { DB_NAME: VACIA }),
    servir("caida", { ANTHROPIC_API_KEY: "clave-de-prueba", ANTHROPIC_BASE_URL: "http://127.0.0.1:1", DB_HOST: "127.0.0.1", DB_PORT: "1" }),
    abrirNavegador().then((n) => { navegador = n; }),
  ]);
});
after(async () => {
  await navegador?.cerrar();
  await Promise.all([...Object.values(web).map((w) => w.cerrar()), modelo?.cerrar()]);
  if (PROPIA && !omitir) await consultar(`DROP DATABASE IF EXISTS ${VACIA} WITH (FORCE)`, [], { reintentar: false });
  await globalThis._alpaPool?.end();
});

/* Abre una ruta sin salir a internet. `respuestas` sustituye lo que devuelve la API: { "/api/x": cuerpo }. */
async function abrir(caso, ruta, { respuestas, ...medidas } = {}) {
  const p = await navegador.abrirPagina(medidas);
  await p.cdp("Network.setBlockedURLs", { urls: ["*app.powerbi.com*", "*/api/clima/*"] });
  if (respuestas) {
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
      const respuestas = ${JSON.stringify(respuestas)}, original = window.fetch;
      window.fetch = (url, ...resto) => (url in respuestas ? Promise.resolve(Response.json(respuestas[url])) : original(url, ...resto));` });
  }
  await p.ir(web[caso].url + ruta);
  return p;
}
const texto = (p, selector) => p.evaluar((s) => document.querySelector(s)?.innerText.trim() ?? null, selector);
const pulsar = async (p, selector, contenido = "") => {
  await p.evaluar((s, t) => {
    const el = [...document.querySelectorAll(s)].find((x) => x.textContent.includes(t));
    el.focus();
    el.click();
  }, selector, contenido);
  await p.reposo();
};
/* React solo se entera del cambio si el valor se pone con el método nativo del campo. */
const escribir = async (p, selector, valor) => {
  await p.evaluar((s, v) => {
    const el = document.querySelector(s);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  }, selector, valor);
  await p.reposo();
};

/* Reglas WCAG 2.2 A y AA que axe puede comprobar solo: contraste, nombres, roles, tablas, idioma… Se carga por el protocolo
   del navegador, porque la CSP de la web no deja insertar scripts. Mide desde arriba: a media página la barra fija tapa parte
   de un enlace y axe lo toma por uno demasiado pequeño, según la letra de cada sistema. */
async function accesibilidad(p) {
  await p.cdp("Runtime.evaluate", { expression: axe.source });
  return p.evaluar(async () => {
    const lugar = window.scrollY;
    window.scrollTo({ top: 0, behavior: "instant" });
    const { violations } = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"], resultTypes: ["violations"] });
    window.scrollTo({ top: lugar, behavior: "instant" });
    return violations.map((v) => `${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} (${n.any[0]?.message ?? n.failureSummary})`).join(" | ")}`);
  });
}

/* Lo que debe cumplir cualquier página, haya datos o no. */
async function revisar(p, nombre) {
  const r = await p.evaluar(() => {
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    const niveles = [...document.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6)")].filter((h) => h.checkVisibility()).map((h) => Number(h.tagName[1]));
    const sinNombre = [...document.querySelectorAll("button, a[href], select, textarea, input")]
      .filter((e) => !(e.textContent.trim() || e.ariaLabel || e.labels?.length)).map((e) => e.outerHTML.slice(0, 120));
    return {
      cuerpo: document.body.innerText,
      principal: document.querySelector("main")?.innerText.length ?? 0,
      h1: document.querySelectorAll("h1").length,
      saltos: niveles.filter((n, i) => n > (niveles[i - 1] ?? 0) + 1),
      repetidos: ids.filter((id, i) => ids.indexOf(id) !== i),
      sinNombre,
      sinAlt: document.querySelectorAll("img:not([alt])").length,
      desborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  assert.doesNotMatch(r.cuerpo, /Application error|This page couldn.t load|undefined|NaN|\[object/, nombre);
  assert.ok(r.principal > 200, `${nombre}: la página quedó casi en blanco`);
  assert.deepEqual(
    { h1: r.h1, saltos: r.saltos, repetidos: r.repetidos, sinNombre: r.sinNombre, sinAlt: r.sinAlt, desborde: Math.max(0, r.desborde) },
    { h1: 1, saltos: [], repetidos: [], sinNombre: [], sinAlt: 0, desborde: 0 }, nombre);
  assert.deepEqual(await accesibilidad(p), [], nombre);
  assert.deepEqual(p.errores, [], nombre);
}

for (const [caso, titulo] of [["datos", "con datos"], ["vacia", "con la base vacía"], ["caida", "con la base caída"]]) {
  test(`ninguna página se rompe ${titulo}, en escritorio ni en móvil`, { skip: omitir }, async () => {
    for (const medidas of [{ ancho: 1280, alto: 900 }, { ancho: 375, alto: 812 }]) {
      for (const ruta of PAGINAS) {
        const nombre = `${ruta} a ${medidas.ancho} px`;
        const p = await abrir(caso, ruta, medidas);
        await revisar(p, nombre);
        const avisos = await p.evaluar(() => document.querySelectorAll("[role=alert]").length);
        assert.equal(avisos > 0, caso === "caida" && !["/asistente", "/sistema"].includes(ruta), `${nombre}: ${avisos} avisos de fallo`);
        if (ruta === "/datos") {
          for (const pestana of ["Precios", "Tablero", "De cuándo son"]) {
            await pulsar(p, "[role=tab]", pestana);
            await revisar(p, `${nombre}, ${pestana}`);
          }
        }
        await p.cerrar();
      }
    }
  });
}

test("Predicción abre con El Espinal y maíz, y muestra los tres estados de la tarjeta", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion");
  const elegido = await p.evaluar(() => ["f-depto", "f-muni", "f-cultivo"].map((id) => document.getElementById(id).selectedOptions[0].text));
  assert.deepEqual(elegido, ["Tolima", "Espinal", "Maíz"]);

  const vistos = new Set();
  for (const [municipio, etiqueta, detalle] of [
    ["73268", "Monitorear", /Rendimiento de referencia\s+[\d,]+ t\/ha en 20\d\d/],
    ["73671", "Priorizar revisión", /Rendimiento de referencia\s+[\d,]+ t\/ha en 20\d\d/],
    ["73001", "Sin evidencia suficiente", /Falta /],
  ]) {
    await escribir(p, "#f-muni", municipio);
    assert.equal(await texto(p, ".forecast-review"), null, "cambiar el municipio debe borrar el pronóstico anterior");
    await pulsar(p, "form button[type=submit]");
    assert.equal(await texto(p, ".forecast-review-status"), etiqueta);
    assert.match(await texto(p, ".forecast-review"), detalle);
    assert.match(await texto(p, ".result-card [role=status]"), /^Pronóstico listo: Maíz en /);
    vistos.add(await p.evaluar(() => {
      const estado = document.querySelector(".forecast-review-status"), { color, backgroundColor } = getComputedStyle(estado);
      return `${estado.querySelector("svg").innerHTML} ${color} ${backgroundColor}`;
    }));
    await revisar(p, etiqueta);
  }
  assert.equal(vistos.size, 3, "cada estado debe tener su icono y su color");
  await p.cerrar();
});

test("la consulta queda en la dirección: recargar o compartir muestra el mismo pronóstico", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion");
  await escribir(p, "#f-muni", "73671");
  await escribir(p, "#f-anio", "2028");
  await pulsar(p, "form button[type=submit]");
  const direccion = await p.evaluar(() => location.pathname + location.search);
  assert.equal(direccion, "/prediccion?municipio=73671&cultivo=1&anio=2028");
  const [resultado, guia] = await Promise.all([texto(p, ".result-summary"), texto(p, ".btn-tour-start")]);
  assert.match(resultado, /Para 2028/);
  assert.equal(guia, "Ver guía paso a paso", "la guía sigue a mano con un resultado abierto");

  await p.ir(web.datos.url + direccion);
  assert.equal(await texto(p, ".result-summary"), resultado);
  assert.deepEqual(await p.evaluar(() => ["f-muni", "f-cultivo", "f-anio"].map((id) => document.getElementById(id).value)), ["73671", "1", "2028"]);

  await escribir(p, "#f-anio", "2027");
  assert.equal(await p.evaluar(() => location.search), "", "al cambiar el formulario la dirección deja de apuntar al pronóstico anterior");
  assert.deepEqual(p.errores, []);
  await p.cerrar();

  const q = await abrir("datos", "/prediccion", { respuestas: { "/api/prediccion": { fromDB: true, sin_datos: true, motivo: "No hay pronóstico." } } });
  await pulsar(q, "form button[type=submit]");
  assert.match(await texto(q, ".result-card"), /Sin pronóstico para esta combinación/);
  await q.cerrar();
});

test("cada consulta queda en el historial: «atrás» vuelve a la anterior", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion");
  const visto = async () => [
    await p.evaluar(() => new URLSearchParams(location.search).get("municipio")), await p.evaluar(() => document.getElementById("f-muni").value),
    (await texto(p, ".result-card [role=status]")).match(/en ([^,]+),/)?.[1],
  ];
  const mover = async (n) => { await p.evaluar((x) => history.go(x), n); await p.reposo(); };
  await pulsar(p, "form button[type=submit]");
  await escribir(p, "#f-muni", "73671");
  await pulsar(p, "form button[type=submit]");
  assert.deepEqual(await visto(), ["73671", "73671", "Saldaña"]);
  await mover(-1);
  assert.deepEqual(await visto(), ["73268", "73268", "Espinal"]);
  await mover(1);
  assert.deepEqual(await visto(), ["73671", "73671", "Saldaña"]);
  /* Cambiar el formulario sin consultar tampoco pierde el pronóstico que estaba abierto. */
  await escribir(p, "#f-anio", "2028");
  await mover(-1);
  assert.deepEqual(await visto(), ["73671", "73671", "Saldaña"]);
  assert.deepEqual(p.errores, []);
  await p.cerrar();
});

test("un enlace a algo que no existe lo dice en palabras simples y sale de la dirección", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion");
  const revisarEnlace = async (ruta, aviso, queda) => {
    await p.ir(web.datos.url + ruta);
    assert.match(await texto(p, "main [role=alert]"), aviso, ruta);
    assert.equal(await p.evaluar(() => location.search), queda, ruta);
    assert.deepEqual([p.errores, p.fallidas], [[], []], `${ruta} no debe llegar a la API`);
  };
  for (const [consulta, cosa] of [
    ["municipio=11001&cultivo=1&anio=2026", "un municipio"], ["municipio=abc&cultivo=x&anio=y", "un municipio"], ["municipio=11001", "un municipio"],
    ["municipio=73671&cultivo=9999&anio=2028", "un cultivo"], ["municipio=73671&cultivo=1.5&anio=2028", "un cultivo"],
    ["municipio=73671&cultivo=1&anio=2024", "un año"], ["municipio=73671&cultivo=1&anio=dos", "un año"],
  ]) {
    await revisarEnlace(`/prediccion?${consulta}`, new RegExp(`^El enlace no corresponde a ${cosa} con pronóstico\\. Elige la consulta en el formulario\\.$`), "");
    assert.match(await texto(p, ".result-card"), /^Tu resultado aparecerá aquí/);
  }
  assert.equal(await p.evaluar(() => document.getElementById("f-muni").value), "73671", "lo que sí existe queda elegido");
  await pulsar(p, "form button[type=submit]");
  assert.deepEqual([await texto(p, "main [role=alert]"), await texto(p, ".forecast-review-status")], [null, "Priorizar revisión"]);

  for (const [consulta, cosas, queda] of [
    ["departamento=11", "un departamento", ""], ["departamento=5", "un departamento", ""], ["cultivo=999999", "un cultivo", ""], ["cultivo=x", "un cultivo", ""],
    ["anio=2024", "un año", ""], ["anio=dos&departamento=73", "un año", "?departamento=73"], ["departamento=11&cultivo=x&anio=1", "un departamento, un cultivo y un año", ""],
  ]) {
    await revisarEnlace(`/prioridades?${consulta}`, new RegExp(`^El enlace no corresponde a ${cosas} con pronóstico\\. Quitamos es(e|os) filtros?\\.$`), queda);
    assert.match(await texto(p, ".prior-balance"), /cumplen? la regla/, consulta);
  }
  assert.match(await texto(p, ".prior-filtros .field-hint"), /^5 municipios no tienen pronóstico, y por eso Valle del Cauca no aparece en la lista/);
  await escribir(p, "#p-anio", "2027");
  assert.equal(await texto(p, "main [role=alert]"), null);
  await p.cerrar();
});

test("al volver a «Qué revisar primero» se conserva el lugar, también con la lista ampliada", { skip: omitir }, async () => {
  for (const medidas of [{ ancho: 1280, alto: 900 }, { ancho: 375, alto: 812 }]) {
    const p = await abrir("datos", "/prioridades", medidas);
    const lugar = () => p.evaluar(() => ({ y: Math.round(scrollY), filas: document.querySelectorAll(".prior-fila").length, consulta: location.search }));
    const irYVolver = async (fila) => {
      await p.evaluar((n) => document.querySelectorAll(".prior-fila")[n].scrollIntoView({ block: "center", behavior: "instant" }), fila);
      const antes = await lugar();
      assert.ok(antes.y > medidas.alto, "la fila debe quedar lejos del inicio");
      await p.evaluar((n) => document.querySelectorAll(".prior-fila a")[n].click(), fila);
      await p.reposo();
      assert.equal(await p.evaluar(() => location.pathname), "/prediccion");
      await p.evaluar(() => history.back());
      await p.reposo();
      const despues = await lugar();
      assert.ok(Math.abs(despues.y - antes.y) <= 2, `a ${medidas.ancho} px estaba en ${antes.y} y volvió a ${despues.y}`);
      assert.deepEqual([despues.filas, despues.consulta], [antes.filas, antes.consulta]);
      return antes;
    };
    assert.equal((await irYVolver(15)).filas, 20);

    await p.evaluar(() => [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Ver hasta")).scrollIntoView({ block: "center", behavior: "instant" }));
    const { y } = await lugar();
    await pulsar(p, "button", "Ver hasta 100");
    assert.deepEqual(await lugar(), { y, filas: 27, consulta: "?limite=100" }, "ampliar la lista no debe mover la página");
    assert.equal((await irYVolver(24)).filas, 27);
    assert.deepEqual(p.errores, []);
    await p.cerrar();
  }
});

test("al volver en cuanto aparece el pronóstico también se conserva el lugar", { skip: omitir }, async () => {
  for (const medidas of [{ ancho: 375, alto: 812 }, { ancho: 768, alto: 1024 }]) {
    const p = await abrir("datos", "/prioridades", medidas);
    const r = await p.evaluar(async () => {
      const cuadros = (n) => new Promise((listo) => { const paso = () => (n-- > 0 ? requestAnimationFrame(paso) : listo()); paso(); });
      const fila = document.querySelectorAll(".prior-fila")[15];
      fila.scrollIntoView({ block: "center", behavior: "instant" });
      const antes = Math.round(scrollY);
      fila.querySelector("a").click();
      while (!document.querySelector(".result-filled")) await cuadros(1);
      await cuadros(4);     // la página ya se está moviendo hacia el resultado
      history.back();
      while (!document.querySelector(".prior-fila")) await cuadros(1);
      await cuadros(60);
      return { antes, despues: Math.round(scrollY) };
    });
    assert.ok(r.antes > medidas.alto && Math.abs(r.despues - r.antes) <= 2, `a ${medidas.ancho} px estaba en ${r.antes} y volvió a ${r.despues}`);
    await p.cerrar();
  }
});

test("«Qué revisar primero» ordena, filtra, abre el pronóstico y dice cuándo no hay ninguno", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prioridades");
  assert.match(await texto(p, ".prior-balance"), /^6 pronósticos de 30 cumplen la regla/);
  assert.match(await texto(p, "main"), /Es un orden, no un puntaje ni una alerta/);
  await escribir(p, "#p-anio", "2027");
  await escribir(p, "#p-depto", "73");
  assert.equal(await p.evaluar(() => location.search), "?departamento=73&anio=2027");
  assert.match(await texto(p, ".prior-balance"), /^1 pronóstico de \d+ cumple la regla/);
  assert.match(await texto(p, "main"), /Una caída mayor puede quedar en «Monitorear» si su rango es tan ancho que incluye la referencia\./);
  assert.match(await texto(p, ".prior-datos > :last-child"), /^Lluvia reciente \(SPI-3\)/i);
  assert.doesNotMatch(await texto(p, "main"), /sequía observada/i);
  assert.match(await texto(p, ".prior-fila"), /Maíz en Saldaña[\s\S]*Priorizar revisión[\s\S]*4,50 t\/ha[\s\S]*en 2025[\s\S]*−31,1 %/);
  await revisar(p, "prioridades filtradas");
  const descarga = await p.evaluar(() => document.querySelector(".descarga").getAttribute("href"));
  assert.equal(descarga, `/api/prioridades${await p.evaluar(() => location.search)}&formato=csv`, "se descarga lo que se está viendo");

  await pulsar(p, ".prior-fila a");
  assert.equal(await p.evaluar(() => location.pathname + location.search), "/prediccion?municipio=73671&cultivo=1&anio=2027");
  assert.equal(await texto(p, ".forecast-review-status"), "Priorizar revisión");

  await p.ir(`${web.datos.url}/prioridades?departamento=05&anio=2027`);
  assert.match(await texto(p, ".prior-balance"), /^El único pronóstico con ese filtro no cumple la regla[\s\S]*los que más bajarían/);
  await p.cerrar();

  const q = await abrir("datos", "/prioridades", { ancho: 375, alto: 812 });
  assert.ok(await q.evaluar(() => document.querySelector(".prior-fila .link-arrow").offsetHeight) >= 44, "«Ver pronóstico» debe poder tocarse con el dedo");
  await q.cerrar();
});

test("«Qué revisar primero» filtra por área y tiene la lista de municipios con sequía", { skip: omitir }, async () => {
  const vacia = { fromDB: true, conteo: { revisar: 0, monitorear: 0, sin_evidencia: 0, total: 0 }, filas: [] };
  const p = await abrir("datos", "/prioridades", { respuestas: {
    "/api/prioridades?area_min=500&lista=sequia&limite=20": { ...vacia, lluvia_hasta: { anio: 2026, mes: 11 } },
    "/api/prioridades?area_min=30&lista=sequia&limite=20": { ...vacia, lluvia_hasta: null },
  } });
  await escribir(p, "#p-area", "500");
  assert.equal(await p.evaluar(() => location.search), "?area_min=500");
  assert.match(await texto(p, ".prior-balance"), /^\d+ pronósticos de \d+ cumplen/);
  await pulsar(p, "[role=tab]", "Municipios con sequía");
  assert.equal(await p.evaluar(() => location.search), "?area_min=500&lista=sequia");
  assert.match(await texto(p, PANEL), /^No hay cultivos con pronóstico en municipios con sequía con ese filtro, según la lluvia de noviembre de 2026/);
  await revisar(p, "sin cultivos en sequía");
  await p.ir(`${web.datos.url}/prioridades?area_min=30&lista=sequia`);
  assert.equal(await p.evaluar(() => document.querySelector("#p-area").selectedOptions[0].text), "Desde 30 hectáreas", "un enlace con otra área se respeta");
  assert.match(await texto(p, PANEL), /^Todavía no hay datos de lluvia/);
  await p.cerrar();

  const municipio = { id: "73671", nombre: "Saldaña", departamento: "Tolima" };
  const respuesta = {
    fromDB: true, conteo: { revisar: 0, monitorear: 1, sin_evidencia: 0, total: 1 }, lluvia_hasta: { anio: 2026, mes: 11 },
    filas: [{ municipio, cultivo: { id: 2, nombre: "Arroz", ciclo: "transitorio" }, anio: 2026, yhat: 7.6, low: 6.6, high: 8.6, cambio_pct: -5,
      ultimo_real: { anio: 2025, valor: 8 }, area: { ha: 3000, anio: 2025 }, sequia: { spi_3: -2.4, clase: "Sequía extrema", anio: 2026, mes: 11 },
      prioridad_revision: { nivel: "monitorear", motivo: "x", referencia_t_ha: 8, referencia_anio: 2025 } }],
  };
  for (const medidas of [{ ancho: 1280, alto: 900 }, { ancho: 375, alto: 812 }]) {
    const q = await abrir("datos", "/prioridades?lista=sequia", { ...medidas, respuestas: { "/api/prioridades?lista=sequia&limite=20": respuesta } });
    assert.match(await texto(q, PANEL), /^1 pronóstico es de municipios con sequía en noviembre de 2026[\s\S]*no un pronóstico de pérdida[\s\S]*3\.000 ha[\s\S]*en 2025[\s\S]*Sequía extrema[\s\S]*−2,40 en noviembre de 2026/);
    assert.match(await q.evaluar(() => document.querySelector("#p-anio").innerText), /El próximo \(2026\)/);
    await revisar(q, `sequía a ${medidas.ancho} px`);
    await q.cerrar();
  }
});

/* Espera a que la dirección cambie: el buscador la actualiza cuando se deja de escribir. */
const conDireccion = async (p, esperada) => {
  const leer = () => p.evaluar(() => location.pathname + location.search);
  for (let i = 0; i < 60 && (await leer()) !== esperada; i++) await new Promise((listo) => setTimeout(listo, 50));
  assert.equal(await leer(), esperada);
  await p.reposo();
};

test("Precios busca, filtra y ordena, y todo queda en la dirección", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios");
  const filas = () => p.evaluar(() => [...document.querySelectorAll(".fichas tbody tr")].map((f) => f.innerText.replace(/\s+/g, " ")));
  assert.match(await texto(p, ".precios-resumen"), /^8 precios de 4 productos en 3 mercados\. Último boletín: \d+ de \w+ de \d{4}\./);
  assert.match(await texto(p, "main"), /No es el que recibe quien produce/);

  await escribir(p, "#pr-buscar", "name");
  await conDireccion(p, "/precios?buscar=name");
  assert.match((await filas()).join(), /^Ñame espino Tubérculos, raíces y plátanos Central sintética Tolima \$3\.000 entre \$2\.800 y \$3\.100 .+Sin dato Sin dato Sin dato$/);
  await escribir(p, "#pr-buscar", "zzz");
  await conDireccion(p, "/precios?buscar=zzz");
  assert.match(await texto(p, ".precios-resumen"), /^Ningún precio reciente cumple esos filtros/);
  assert.equal(await p.evaluar(() => document.querySelector(".descarga")), null, "sin filas no hay nada que descargar");

  await pulsar(p, ".quitar-filtros");
  await conDireccion(p, "/precios");
  await escribir(p, "#pr-orden", "sube");
  await escribir(p, "#pr-depto", "73");
  await conDireccion(p, "/precios?orden=sube&departamento=73");
  assert.deepEqual(await p.evaluar(() => [...document.querySelector("#pr-mercado").options].map((o) => o.text)), ["Todos los mercados", "Central sintética"]);
  const [primera] = await filas();
  assert.match(primera, /^Papa parda .+\$2\.200 entre \$1\.980 y \$2\.420 .+▲ Subió 10 % desde el .+▲ Subió 25 % ▼ Bajó 20 %$/);
  assert.equal(await p.evaluar(() => document.querySelector(".descarga").getAttribute("href")), "/api/precios?orden=sube&departamento=73&formato=csv");
  await revisar(p, "precios filtrados");

  const pestana = () => p.evaluar(() => document.title);
  const deLaLista = await pestana();
  await pulsar(p, ".enlace-serie", "Papa parda");
  assert.equal(await texto(p, "h1"), "Papa parda en Central sintética");
  assert.equal(await pestana(), "Papa parda en Central sintética · Alpa");
  await p.evaluar(() => history.back());
  await conDireccion(p, "/precios?orden=sube&departamento=73");
  assert.equal((await filas())[0], primera);
  assert.equal(await pestana(), deLaLista);
  await p.evaluar(() => history.forward());
  await p.reposo();
  assert.equal(await pestana(), "Papa parda en Central sintética · Alpa");
  await p.cerrar();
});

test("un enlace a precios que no existen lo dice en palabras simples", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios?grupo=Nada&mercado=999&buscar=papa");
  assert.match(await texto(p, "[role=alert]"), /^El enlace no corresponde a un grupo y un mercado con precios recientes\. Quitamos esos filtros\.$/);
  await conDireccion(p, "/precios?buscar=papa");

  /* El mercado existe, pero queda en otro departamento: el selector no lo mostraría y el filtro seguiría activo. */
  const { mercados } = await fetch(`${web.datos.url}/api/precios/filtros`).then((r) => r.json());
  await p.ir(`${web.datos.url}/precios?departamento=73&mercado=${mercados.find((m) => m.departamento === "63").id}`);
  assert.match(await texto(p, "[role=alert]"), /^El enlace no corresponde a un mercado de ese departamento con precios recientes\. Quitamos ese filtro\.$/);
  await conDireccion(p, "/precios?departamento=73");
  assert.match(await texto(p, ".precios-resumen"), /^3 precios de 3 productos en 1 mercado\./);
  await p.ir(`${web.datos.url}/precios?departamento=99&mercado=${mercados[0].id}`);
  assert.match(await texto(p, "[role=alert]"), /^El enlace no corresponde a un departamento con precios recientes\. Quitamos ese filtro\.$/);
  await conDireccion(p, `/precios?mercado=${mercados[0].id}`);

  for (const ruta of ["/precios/serie?producto=1&mercado=99999", "/precios/serie?producto=1", "/precios/serie?producto=x&mercado=1"]) {
    await p.ir(web.datos.url + ruta);
    assert.equal(await texto(p, "h1"), "Precio de un producto", ruta);
    assert.equal(await p.evaluar(() => document.querySelector("main .btn-primary").getAttribute("href")), "/precios");
    await revisar(p, ruta);
  }
  await p.cerrar();
});

/* En cuántos pedazos quedó dibujada la línea de lo reportado. */
const trazos = (p) => p.evaluar(() => document.querySelector(".precio-chart path:not([stroke-dasharray])").getAttribute("d").match(/M/g).length);

test("la serie de un precio se recorre con el teclado y dice qué se espera, o que el modelo no lo sabe", { skip: omitir }, async () => {
  const { filas } = await fetch(`${web.datos.url}/api/precios?departamento=73`).then((r) => r.json());
  const ruta = (nombre) => { const f = filas.find((x) => x.producto.nombre === nombre); return `/precios/serie?producto=${f.producto.id}&mercado=${f.mercado.id}`; };
  const p = await abrir("datos", ruta("Papa parda"), { ancho: 375, alto: 812 });
  assert.match(await texto(p, ".precio-hoy"), /^\$2\.200 por kilo[\s\S]*entre \$1\.980 y \$2\.420 ese día/);
  assert.match(await texto(p, ".precio-detalle"), /se espera cerca de \$2\.300 por kilo, entre \$1\.840 y \$2\.760\. Ese rango incluye el último precio/);
  assert.match(await texto(p, ".precio-notas"), /usamos el modelo desde el día 3[\s\S]*lo logró 7 de cada 10 \(68,4\s%\)[\s\S]*la mejora es pequeña, del 3,1\s%/);
  assert.match(await texto(p, ".precio-detalle"), /Con este producto, el modelo se equivocó en promedio 8,1\s% y suponer que no cambia, 10,4\s%/);

  await p.evaluar(() => document.querySelector("[role=slider]").focus());
  const leido = () => p.evaluar(() => [document.querySelector("[role=slider]").getAttribute("aria-valuetext"), document.querySelector(".precio-lectura")?.innerText ?? ""]);
  assert.match((await leido())[0], /: \$2\.200, entre/, "empieza en el último precio reportado");
  await p.tecla("End");
  assert.match((await leido()).join(" | "), /: \$2\.300 esperado, entre \$1\.840 y \$2\.760 \| \$2\.300\s[\s\S]*· pronóstico/);
  await p.tecla("ArrowLeft");
  assert.match((await leido())[0], /: \$2\.290 esperado/);
  await p.tecla("Escape");
  assert.equal((await leido())[1], "");

  await pulsar(p, ".chip", "1 año");
  await conDireccion(p, `${ruta("Papa parda")}&dias=365`);
  assert.equal(await trazos(p), 1);
  assert.doesNotMatch(await texto(p, ".precio-chart"), /La línea se corta/);
  await revisar(p, "serie de un año");

  await p.ir(web.datos.url + ruta("Tomate chonto"));
  assert.match(await texto(p, ".precio-detalle"), /No pronosticamos un cambio: con este producto, el modelo no acierta más que suponer que el precio sigue igual/);
  assert.match(await texto(p, ".chart-legend"), /Si el precio no cambia/);
  await p.ir(web.datos.url + ruta("Ñame espino"));
  assert.match(await texto(p, "main"), /Solo hay un precio en este periodo[\s\S]*No hay pronóstico de este producto en este mercado/);
  await revisar(p, "serie de un solo precio");

  /* La uchuva dejó de reportarse hace dos meses: se dice de ese mercado, no del boletín. */
  const [{ id_producto: uchuva }] = await consultar("SELECT id_producto FROM dim_producto_precio WHERE nombre = 'Uchuva'");
  await p.ir(`${web.datos.url}/precios/serie?producto=${uchuva}&mercado=${filas[0].mercado.id}`);
  assert.equal(await p.evaluar(() => document.querySelectorAll(".notice-bar").length), 1);
  assert.match(await texto(p, ".notice-bar"),
    /^Este mercado no reporta este producto desde el \d+ de \w+ de \d{4}\. El último boletín es del \d+ de \w+ de \d{4}\.$/);
  assert.equal(await trazos(p), 2, "une los precios de cada semana, pero no 26 días sin precio");
  assert.match(await texto(p, ".precio-chart"), /La línea se corta donde pasaron más de tres semanas sin precio\./);
  await revisar(p, "serie que se dejó de reportar");
  await p.cerrar();
});

test("Insumos busca, filtra por departamento y abre la historia de cada uno", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios");
  await pulsar(p, ".secciones a", "Insumos, jornales y arriendos");
  await conDireccion(p, "/precios/insumos");
  const filas = () => p.evaluar(() => [...document.querySelectorAll(".fichas tbody tr")].map((f) => f.innerText.replace(/\s+/g, " ")));
  assert.match(await texto(p, ".precios-resumen"), /^3 insumos con precio en el último año\. El dato más reciente es de noviembre de 2026\./);
  assert.equal((await filas())[0], "Urea sintética Fertilizante bulto por 50 kilogramos $128.000 hasta $134.000 noviembre de 2026 2");
  assert.match(await texto(p, "main"), /sin descontar la inflación/);
  await revisar(p, "insumos");

  await escribir(p, "#in-depto", "73");
  await escribir(p, "#in-buscar", "sintetica");
  await conDireccion(p, "/precios/insumos?buscar=sintetica&departamento=73");
  assert.deepEqual(await filas(), ["Urea sintética Fertilizante bulto por 50 kilogramos $134.000 noviembre de 2026 ▲ Subió 9,8 %"]);
  assert.equal(await p.evaluar(() => document.querySelector(".descarga").getAttribute("href")), "/api/insumos?buscar=sintetica&departamento=73&formato=csv");

  await pulsar(p, ".enlace-serie", "Urea sintética");
  assert.equal(await texto(p, "h1"), "Urea sintética");
  assert.match((await texto(p, ".precio-hoy")).replace(/\s+/g, " "),
    /^\$134\.000 Promedio de 8 precios en Tolima, noviembre de 2026 En un año ▲ Subió 9,8 % desde noviembre de 2025$/);
  await p.evaluar(() => document.querySelector("[role=slider]").focus());
  await p.tecla("Home");
  assert.equal(await p.evaluar(() => document.querySelector("[role=slider]").getAttribute("aria-valuetext")), "enero de 2024: $100.000");
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll(".movimientos li")].map((l) => l.innerText.replace(/\s+/g, " "))),
    ["Quindío noviembre de 2026 $128.000 $6.000 menos que aquí", "Valle del Cauca septiembre de 2026 $140.000 $6.000 más que aquí"]);
  await pulsar(p, ".movimientos a", "Quindío");
  assert.match(await texto(p, "main"), /Solo hay un precio: no alcanza para dibujar la gráfica/);
  await revisar(p, "un insumo con un solo precio");
  assert.equal(await p.evaluar(() => document.title), "Urea sintética en Quindío · Alpa");
  await escribir(p, "#is-depto", "05");
  const titulo = () => p.evaluar(() => document.title);
  assert.equal(await titulo(), "Urea sintética en Antioquia · Alpa");
  /* Next.js pone el título general al navegar, a veces después de que llegan los datos. */
  await p.evaluar(() => { document.querySelector("title").textContent = "Precio de un insumo · Alpa"; });
  assert.equal(await titulo(), "Urea sintética en Antioquia · Alpa", "el título general no debe quedarse");
  assert.match(await texto(p, ".precio-hoy"), /Antioquia, junio de 2024[\s\S]*No hay precio del mismo mes del año anterior/);
  await pulsar(p, "nav a", "Explorar datos");
  await conDireccion(p, "/datos");
  assert.equal(await titulo(), "Explorar datos · Alpa", "al salir manda el título de la página nueva");
  await p.cerrar();
});

test("en el teléfono, cada dato de un insumo dice qué es", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios/insumos?buscar=jornal", { ancho: 375, alto: 812 });
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll(".fichas tbody td")].map((c) => [getComputedStyle(c, "::before").content.replaceAll('"', ""), c.innerText])), [
    ["Presentación", "No aplica"], ["Precio según el departamento", "$60.000"], ["Mes", "septiembre de 2026"], ["Departamentos", "1"],
  ]);
  await p.cerrar();
});

test("un insumo pide elegir departamento, y un enlace equivocado lo dice", { skip: omitir }, async () => {
  const lista = await fetch(`${web.datos.url}/api/insumos`).then((r) => r.json());
  const id = lista.filas.find((f) => f.insumo.nombre.startsWith("Fumigadora")).insumo.id;
  const p = await abrir("datos", `/precios/insumos/serie?insumo=${id}`, { ancho: 375, alto: 812 });
  assert.match(await texto(p, "main"), /Hay precios de 1 departamento\. Elige uno para ver su historia\./);
  assert.equal(await p.evaluar(() => document.querySelector(".precio-chart")), null, "sin departamento no se elige uno por la persona");
  await escribir(p, "#is-depto", "76");
  await conDireccion(p, `/precios/insumos/serie?insumo=${id}&departamento=76`);
  assert.equal(await trazos(p), 3, "no une meses separados por más de medio año");
  assert.match(await texto(p, ".precio-chart"), /La línea se corta donde pasaron más de seis meses sin precio\./);
  assert.match(await texto(p, "main"), /Ningún otro departamento reportó este insumo en el último año/);
  await revisar(p, "insumo con nombre largo");
  await p.ir(`${web.datos.url}/precios/insumos/serie?insumo=${id}&departamento=05`);
  assert.match(await texto(p, "main"), /Ese departamento no ha reportado este insumo\. Elige otro de la lista\./);

  for (const ruta of ["/precios/insumos/serie?insumo=999999", "/precios/insumos/serie", "/precios/insumos/serie?insumo=x"]) {
    await p.ir(web.datos.url + ruta);
    assert.equal(await texto(p, "h1"), "Precio de un insumo", ruta);
    assert.equal(await p.evaluar(() => document.title), "Precio de un insumo · Alpa", ruta);
    assert.equal(await p.evaluar(() => document.querySelector("main .btn-primary").getAttribute("href")), "/precios/insumos");
  }
  await p.ir(`${web.datos.url}/precios/insumos?tipo=Nada`);
  assert.match(await texto(p, "[role=alert]"), /^El enlace no corresponde a un tipo de insumo con precios recientes\. Quitamos ese filtro\.$/);
  await p.cerrar();
});

test("si el boletín de precios está atrasado, la página lo avisa", { skip: omitir }, async () => {
  const ruta = "/api/precios?limite=30";
  const real = await fetch(web.datos.url + ruta).then((r) => r.json());
  assert.equal(real.actualizacion.atrasado, false);
  const atrasada = { ...real, actualizacion: { fecha: "2026-12-01", dias_habiles: 21, atrasado: true } };
  const p = await abrir("datos", "/precios", { respuestas: { [ruta]: atrasada } });
  assert.match(await texto(p, "main .notice-bar"), /^El último boletín cargado es del 1 de diciembre de 2026 y ya pasaron 21 días hábiles\. Confirma el precio antes de decidir\.$/);
  await p.cerrar();
});

test("el informe del día enlaza cada precio y se puede pedir el de otra fecha", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios");
  await pulsar(p, "[role=tab]", "Informe del día");
  const [hoy, antes] = await p.evaluar(() => [...document.querySelector("[role=tabpanel]:not([hidden]) select").options].map((o) => o.value));
  assert.match(await texto(p, "[role=tabpanel]:not([hidden])"), /7 precios reportados ese día en 3 de 3 mercados[\s\S]*Papa parda[\s\S]*▲[\s\S]*10 %[\s\S]*de \$2\.000 a \$2\.200/);
  await pulsar(p, ".chip", "En una semana");
  assert.match(await texto(p, ".movimientos-grid"), /25 %[\s\S]*Tomate chonto[\s\S]*4 %/);
  const porConfirmar = () => p.evaluar(() => {
    const tarjeta = [...document.querySelectorAll("[role=tabpanel]:not([hidden]) .card")].find((c) => c.innerText.startsWith("Precios por confirmar"));
    return [tarjeta.innerText.replace(/\s+/g, " "), tarjeta.querySelectorAll("li").length];
  });
  const [aviso, primeros] = await porConfirmar();
  assert.match(aviso, /promedio de los 45 días anteriores[^.]*\. [^.]*\. Son 15: aquí están los 10 más inusuales\. .*\$2\.200 promedio: \$1\.850/);
  assert.equal(primeros, 10);
  await pulsar(p, ".ver-otros", "Ver los 15 precios");
  assert.equal((await porConfirmar())[1], 15);
  await escribir(p, "[role=tabpanel]:not([hidden]) select", antes);
  await conDireccion(p, `/precios?vista=informe&fecha=${antes}&periodo=semana`);
  assert.ok(hoy > antes);
  assert.equal((await porConfirmar())[1], 10, "otro informe empieza por los más inusuales");
  await pulsar(p, ".movimientos a", "Papa parda");
  assert.equal(await texto(p, "h1"), "Papa parda en Central sintética");

  /* Mirar el informe no borra lo que se estaba buscando. */
  await p.ir(`${web.datos.url}/precios?buscar=papa&departamento=73`);
  await pulsar(p, "[role=tab]", "Informe del día");
  await pulsar(p, ".chip", "En una semana");
  await escribir(p, "[role=tabpanel]:not([hidden]) select", antes);
  await conDireccion(p, `/precios?buscar=papa&departamento=73&vista=informe&fecha=${antes}&periodo=semana`);
  await pulsar(p, "[role=tab]", "Buscar precios");
  await conDireccion(p, "/precios?buscar=papa&departamento=73");
  await p.cerrar();
});

test("una fuente sin versión dice cuándo se consultó, no desde cuándo está disponible", { skip: omitir }, async () => {
  /* La semilla no trae ninguna fuente así: se simula sobre la respuesta real. */
  const real = await fetch(`${web.datos.url}/api/prediccion`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id_municipio: "73268", id_cultivo: 1, anio: 2026 }),
  }).then((r) => r.json());
  const fuente = { nombre: "Con versión", fecha_disponible: "2026-08-28", referencia: "https://ejemplo.test/a", fecha_es_consulta: false };
  const { fecha_es_consulta: _, ...sinCampo } = { ...fuente, nombre: "Sin el campo" };
  real.evidencia.fuentes = [fuente, { ...fuente, nombre: "Sin versión", fecha_disponible: "2026-12-30", fecha_es_consulta: true }, sinCampo];
  const p = await abrir("datos", "/prediccion", { respuestas: { "/api/prediccion": real } });
  await pulsar(p, "form button[type=submit]");
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll(".forecast-review-sources li")].map((li) => li.textContent)), [
    "Con versión, disponible el 28 de agosto de 2026", "Sin versión, consultada el 30 de diciembre de 2026", "Sin el campo, disponible el 28 de agosto de 2026",
  ]);
  await p.cerrar();
});

test("Escape cierra el menú del teléfono y devuelve el foco", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 375, alto: 812 });
  await pulsar(p, ".nav-hamburger");
  const abierto = () => p.evaluar(() => document.querySelector(".nav-hamburger").ariaExpanded);
  assert.equal(await abierto(), "true");
  await p.tecla("Tab");
  await p.tecla("Escape");
  await p.evaluar(() => new Promise((listo) => setTimeout(listo, 50)));     // el foco vuelve cuando el diálogo ya se quitó
  assert.deepEqual([await abierto(), await p.evaluar(() => document.activeElement.classList.contains("nav-hamburger"))], ["false", true]);
  await p.cerrar();
});

test("una dirección que no existe responde 404 con la página de Alpa, también en modo oscuro", { skip: omitir }, async () => {
  assert.equal((await fetch(`${web.datos.url}/no-existe`)).status, 404);
  for (const medidas of [{ ancho: 1280, alto: 900 }, { ancho: 375, alto: 812 }]) {
    const p = await abrir("datos", "/no-existe", medidas);
    await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    assert.equal(await texto(p, "main h1"), "No encontramos esta página");
    assert.equal(await p.evaluar(() => document.title), "Página no encontrada · Alpa");
    await revisar(p, `404 a ${medidas.ancho} px`);
    await pulsar(p, ".salidas a", "Ir al inicio");
    await conDireccion(p, "/");
    await p.cerrar();
  }
});

test("el tablero se carga solo, en vertical si el teléfono lo está, y sin dirección dice que está en preparación", { skip: omitir }, async () => {
  const p = await abrir("datos", "/datos?vista=tablero");
  const panel = "[role=tabpanel]:not([hidden])";
  const marcos = (pagina) => pagina.evaluar(() => [...document.querySelectorAll("iframe")].map((m) => m.src));
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll(".tablero-paginas h3")].map((h) => h.innerText)), TABLERO.paginas.map((x) => x.nombre));
  if (TABLERO.url) {
    assert.ok(TABLERO.url.startsWith("https://app.powerbi.com/"), "la política de contenido solo deja incrustar páginas de Power BI");
    const aparte = (pagina) => pagina.evaluar(() => { const a = document.querySelector(".tablero-head a"); return [a.innerText.trim(), a.href, a.target]; });
    assert.deepEqual(await aparte(p), ["Abrir en otra pestaña", TABLERO.url, "_blank"]);
    assert.deepEqual(await marcos(p), [TABLERO.url]);
    const t = await abrir("datos", "/datos?vista=tablero", { ancho: 375, alto: 812 });
    const { urlTelefono } = TABLERO;
    if (urlTelefono) assert.ok(urlTelefono.startsWith("https://app.powerbi.com/") && urlTelefono !== TABLERO.url);
    assert.deepEqual(await marcos(t), urlTelefono ? [urlTelefono] : [], "sin la versión vertical no se carga: no se alcanza a leer");
    assert.deepEqual(await aparte(t), ["Abrir en otra pestaña", urlTelefono || TABLERO.url, "_blank"]);
    await t.cerrar();
  } else {
    assert.match(await texto(p, panel), /Lo estamos preparando[\s\S]*Qué va a traer/);
    assert.equal(await p.evaluar((s) => document.querySelectorAll(`${s} :is(button, a)`).length, panel), 0, "sin dirección no hay nada que abrir");
  }
  await p.cerrar();
});

test("Explorar datos dice de cuándo es cada fuente y cuál está atrasada", { skip: omitir }, async () => {
  const p = await abrir("datos", "/datos");
  await pulsar(p, "[role=tab]", "De cuándo son");
  await conDireccion(p, "/datos?vista=actualizacion");
  assert.match(await texto(p, "[role=tabpanel]:not([hidden])"), /Precios sintéticos de cada día[\s\S]*Cada día hábil[\s\S]*Al día/);
  await p.cerrar();

  const fuente = (id, titulo, frecuencia, estado, dato_hasta, periodo) =>
    ({ id, titulo, entidad: "Entidad", uri: "https://ejemplo.gov.co", periodo, dato_hasta, consultada: "2026-12-30", frecuencia, estado });
  const respuestas = { "/api/estado": { fromDB: true, atrasadas: 1, fuentes: [
    fuente("SIPRA", "Mapas de suelo", null, null, null, "Mapas vigentes"), fuente("uejq-wxrr", "Cosechas", "anual", "al_dia", "2025-12-31", "2019-2025"),
    fuente("CHIRPS", "Lluvia", "mensual", "atrasada", "2026-08-31", "1991-01 a 2026-08"), fuente("CNA-2014", "Censo", "unica", null, "2014-12-31", "2014"),
  ] } };
  const q = await abrir("datos", "/datos?vista=actualizacion", { respuestas });
  assert.match(await texto(q, "[role=tabpanel]:not([hidden])"), /^1 fuente está atrasada: Lluvia\./);
  const filas = await q.evaluar(() => [...document.querySelectorAll(".fichas tbody tr")].map((f) => f.innerText.replace(/\s+/g, " ")));
  assert.deepEqual(filas, [
    "Lluvia Entidad agosto de 2026 Cada mes 30 dic 2026 Atrasada", "Cosechas Entidad 2025 Cada año 30 dic 2026 Al día",
    "Censo Entidad 2014 No se repite 30 dic 2026 No aplica", "Mapas de suelo Entidad Mapas vigentes Sin fecha fija 30 dic 2026 No aplica",
  ]);
  await revisar(q, "una fuente atrasada");
  await q.cerrar();
});

test("Inicio muestra lo que más cambió de precio y, sin precios, no deja un hueco", { skip: omitir }, async () => {
  const p = await abrir("datos", "/");
  assert.match(await texto(p, ".precios-semana"), /entre los mercados que reportaron el \d+ de \w+ de \d{4}\. No es el que recibe quien produce[\s\S]*Papa parda[\s\S]*25 %[\s\S]*Tomate chonto[\s\S]*4 %/);
  await p.cerrar();
  for (const caso of ["vacia", "caida"]) {
    const q = await abrir(caso, "/");
    assert.equal(await texto(q, ".precios-semana"), null, caso);
    await q.cerrar();
  }
});

/* Respuesta fija: las pruebas de la API cambian la lluvia de esta misma base mientras corren. */
const MAPA = (() => {
  const punto = (id, municipio, lon, lat, spi_3, nivel) => ({ id, municipio, departamento: "Prueba", lon, lat, spi_3, nivel });
  const pronostico = (id, municipio, cultivos, bajan, suben) => ({ id, municipio, departamento: "Prueba", lat: 4, lon: -74, cambio: 0, cultivos, bajan, suben, tendencia: "estable" });
  return {
    fromDB: true, anio: 2026, resumen: { sube: 0, estable: 3, baja: 0, total: 3 },
    puntos: [pronostico("00001", "Uno", 2, 0, 0), pronostico("00002", "Dos Ríos", 9, 2, 1), pronostico("00003", "Dos Quebradas", 1, 0, 1)],
    sequia: { anio: 2026, mes: 11, resumen: { extrema: 2, sequia: 1, normal: 1, lluvia: 0, total: 4 },
      puntos: [punto("88001", "San Andrés", -81.71, 12.58, -2.2, "extrema"), punto("88564", "Providencia", -81.37, 13.35, -2.24, "extrema"),
        punto("00002", "Dos Ríos", -74, 5, -1, "sequia"), punto("00003", "Dos Quebradas", -75, 6, 0, "normal")] },
  };
})();

test("el mapa de Inicio abre en sequía, con su mes, y el pronóstico dice dónde bajan cultivos", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: { "/api/mapa": MAPA } });
  assert.match(await texto(p, PANEL), /^Sequía en noviembre de 2026[\s\S]*no un pronóstico[\s\S]*Moderada o severa\s+1[\s\S]*3 municipios de 4 están en sequía/);
  const nombre = () => p.evaluar(() => document.querySelector("#maqueta").getAttribute("aria-label"));
  assert.match(await nombre(), /lluvia de 4 municipios en noviembre de 2026/);
  const marcas = () => p.evaluar(() => [...document.querySelectorAll(".hero-panel .stack-legend i")]
    .map((i) => [i.offsetWidth <= 12 && i.offsetHeight <= 12, getComputedStyle(i).backgroundColor !== "rgba(0, 0, 0, 0)"]));
  assert.deepEqual(await marcas(), Array(4).fill([true, true]), "las marcas de la leyenda son pequeñas y tienen color");
  await pulsar(p, "[role=tab]", "Pronóstico");
  assert.deepEqual(await marcas(), Array(3).fill([true, true]));
  assert.match(await texto(p, PANEL), /^Pronóstico de cosecha 2026[\s\S]*Algún cultivo baja\s+1[\s\S]*Sin cambios claros\s+1[\s\S]*En 1 municipio de 3 bajaría al menos un cultivo/);
  assert.match(await nombre(), /3 municipios: en 1 bajaría/);
  await revisar(p, "Inicio con el pronóstico");
  await p.cerrar();
  const v = await abrir("vacia", "/");
  assert.match(await texto(v, PANEL), /Todavía no hay datos de lluvia/);
  await v.cerrar();
  const c = await abrir("caida", "/");
  assert.match(await texto(c, PANEL), /El mapa no está disponible/);
  await c.cerrar();
});

test("el buscador de Inicio nunca deja a la vista otro municipio", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: { "/api/mapa": MAPA } });
  const respuesta = () => texto(p, ".buscar-municipio [role=status]");
  const opciones = () => p.evaluar(() => [...document.querySelectorAll(".buscar-municipio li")].map((e) => e.innerText));
  const senalado = () => p.evaluar(async () => { await new Promise((r) => setTimeout(r, 120)); const e = document.querySelector(".rotulo"); return e.hidden ? null : e.innerText.split("\n")[0]; });
  await escribir(p, "#buscar-municipio", "providencia, prueba");
  assert.match(await respuesta(), /^Providencia, Prueba\. Tiene sequía extrema \(SPI-3 de −2,24\)\. No tiene pronóstico de cosecha/);
  await escribir(p, "#buscar-municipio", "dos");
  assert.deepEqual([await respuesta(), await opciones(), await senalado()], ["¿Cuál de estos?", ["Dos Quebradas, Prueba", "Dos Ríos, Prueba"], null]);
  await pulsar(p, ".buscar-municipio li button", "Dos Ríos");
  assert.match(await respuesta(), /^Dos Ríos, Prueba\. Tiene sequía moderada o severa \(SPI-3 de −1,00\)\. En 2026, de sus 9 cultivos, 2 bajarían y 1 subiría más de 3\s%\./);
  assert.deepEqual([await opciones(), await p.evaluar(() => document.activeElement.getAttribute("role"))], [[], "status"], "el foco pasa a la respuesta");
  await escribir(p, "#buscar-municipio", "dos");
  await p.evaluar(() => document.querySelector(".buscar-municipio").requestSubmit());
  await p.reposo();
  assert.deepEqual([await respuesta(), await p.evaluar(() => document.activeElement.innerText)], ["¿Cuál de estos?", "Dos Quebradas, Prueba"], "Entrar lleva a la lista, no elige");
  await escribir(p, "#buscar-municipio", "zzz");
  assert.deepEqual([await respuesta(), await senalado()], ["No hay un municipio con ese nombre en los datos.", null]);
  await p.cerrar();
});

test("nada invisible tapa la maqueta y el rótulo cabe en el teléfono", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 1440, alto: 900, respuestas: { "/api/mapa": MAPA } });
  const debajo = await p.evaluar(() => {
    const [a, b] = [".buscar-municipio", ".maqueta-giro"].map((s) => document.querySelector(s).getBoundingClientRect());
    return document.elementFromPoint((a.right + b.left) / 2, a.top + 8).id;
  });
  assert.equal(debajo, "maqueta", "entre los dos controles se puede tomar la maqueta");
  await p.cerrar();
  const t = await abrir("datos", "/", { ancho: 390, alto: 844, respuestas: { "/api/mapa": MAPA } });
  for (const nombre of ["San Andrés, Prueba", "Providencia, Prueba", "Dos Ríos, Prueba"]) {
    await escribir(t, "#buscar-municipio", nombre);
    const { left, right, top, enlace } = await t.evaluar(async () => {
      await new Promise((r) => setTimeout(r, 120));
      const { left, right, top } = document.querySelector(".rotulo").getBoundingClientRect();
      return { left, right, top, enlace: [...document.querySelectorAll(".portada-texto a")].at(-1).getBoundingClientRect().bottom };
    });
    assert.ok(left >= 0 && right <= 390 && right > left, `${nombre}: de ${left} a ${right}`);
    assert.ok(top >= enlace, `${nombre}: no pisa los enlaces de la portada`);
  }
  await t.cerrar();
});

test("en un teléfono de 320 px no se corta el texto de Inicio", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 320, alto: 640 });
  const cortados = await p.evaluar(() => [...document.querySelectorAll(".confianza :is(h2, p, dt, dd), .usos :is(strong, span)")]
    .filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.innerText));
  assert.deepEqual(cortados, []);
  await p.cerrar();
});

test("las cifras del rango se leen en cualquier ancho", { skip: omitir }, async () => {
  for (const ancho of [390, 920, 1024, 1280, 1440]) {
    const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho, alto: 900 });
    await pulsar(p, ".form-card [type=submit]");
    const altura = await p.evaluar(() => { const e = document.querySelector(".ci-block svg"); return 13 * e.getScreenCTM().a; });
    assert.ok(altura >= 12.5, `a ${ancho} px la letra mide ${altura}`);
    await p.cerrar();
  }
});

test("con menos movimiento, Inicio no sigue la página ni descarga los cuadros que no se ven", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: { "/api/mapa": MAPA }, movimientoReducido: true });
  const cuadros = await p.evaluar(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    return performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((r) => /relieve\/(vuelo|vuelo-alto|mazorca)\//.test(r));
  });
  assert.ok(cuadros.every((r) => r.endsWith("/000.webp")), cuadros.join());
  const giro = () => p.evaluar(() => performance.getEntriesByType("resource").filter((e) => /relieve\/giro\/\d+\.webp/.test(e.name)).length);
  assert.equal(await giro(), 1, "de la maqueta, solo la imagen que se ve");
  const visibles = await p.evaluar(() => [...document.querySelectorAll(".vuelo-paradas li, .pasos li p")].map((e) => getComputedStyle(e).opacity));
  assert.deepEqual(visibles, Array(6).fill("1"), "todo se lee sin moverse");
  await p.cerrar();
});

test("con el teclado se llega al pronóstico del final del vuelo y se ve", { skip: omitir }, async () => {
  const p = await abrir("datos", "/");
  const { opacidad, dentro } = await p.evaluar(async () => {
    const enlace = document.querySelector(".vuelo-paradas a");
    enlace.focus();
    await new Promise((r) => setTimeout(r, 1200));
    const { top, bottom } = enlace.getBoundingClientRect();
    return { opacidad: getComputedStyle(enlace.closest("li")).opacity, dentro: top >= 0 && bottom <= innerHeight };
  });
  assert.deepEqual([opacidad, dentro], ["1", true]);
  await p.cerrar();
});

test("en el teléfono acostado se llega a todo el menú", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 740, alto: 360 });
  await pulsar(p, ".nav-hamburger");
  const abajo = await p.evaluar(() => { const e = [...document.querySelectorAll(".nav-mobile a")].at(-1); e.scrollIntoView(); return e.getBoundingClientRect().bottom; });
  assert.ok(abajo <= 360, `el último enlace termina en ${abajo}`);
  await p.cerrar();
});

test("Inicio muestra el video solo si está publicado y, si no se puede reproducir, lo dice", { skip: omitir }, async () => {
  const p = await abrir("datos", "/");
  const publicado = existsSync(path.join(RAIZ_WEB, "public", "video", "alpa.mp4"));
  assert.equal(await p.evaluar(() => document.querySelectorAll(".video").length), publicado ? 1 : 0);
  if (publicado) {
    await p.evaluar(() => document.querySelector(".video").dispatchEvent(new Event("error")));
    await p.reposo();
    assert.match(await texto(p, "[role=alert]"), /^No pudimos reproducir el video aquí\. Ábrelo aparte/);
  }
  await p.cerrar();
});

test("Explorar datos busca entre todos los cultivos, sin importar las tildes", { skip: omitir }, async () => {
  const p = await abrir("datos", "/datos");
  await escribir(p, "#d-cultivo", "maiz");
  assert.equal(await texto(p, "[aria-label=Cultivo]"), "Maíz");
  await escribir(p, "#d-cultivo", "xyz");
  assert.match(await texto(p, "[role=tabpanel]:not([hidden])"), /Ningún cultivo con pronóstico coincide/);
  await p.cerrar();
});

test("un pronóstico y un último dato en cero no rompen la página", { skip: omitir }, async () => {
  const cero = {
    municipio: { id: "73268", nombre: "Espinal", departamento: "Tolima" }, cultivo: { id: 1, nombre: "Maíz" }, anio: 2027,
    yhat: 0, low: 0, high: 0, shap: [], historia: [{ anio: 2025, real: 0, backtest: null }], ultimo_real: { anio: 2025, valor: 0 },
    escenarios: ["Neutral", "El Niño", "La Niña"].map((escenario) => ({ escenario, yhat: 0, low: 0, high: 0 })),
    variabilidad: null, precision_cultivo: null, evidencia: null, prioridad_revision: null,
  };
  const p = await abrir("datos", "/prediccion", { respuestas: { "/api/prediccion": cero } });
  await pulsar(p, "form button[type=submit]");
  assert.match(await texto(p, ".result-num"), /^0,00\s*t\/ha$/);
  assert.equal(await texto(p, ".forecast-review-status"), "Sin evidencia suficiente");
  await revisar(p, "pronóstico en cero");
  await p.cerrar();
});

test("el rendimiento se ve con los mismos decimales que publica la API", { skip: omitir }, async () => {
  const escenario = { yhat: 5.09, low: 4.36, high: 6.35 };
  const real = {
    municipio: { id: "73268", nombre: "Espinal", departamento: "Tolima" }, cultivo: { id: 1, nombre: "Maíz" }, anio: 2026, ...escenario,
    shap: [], historia: [{ anio: 2024, real: 4.65, backtest: null }, { anio: 2025, real: 5.13, backtest: null }], ultimo_real: { anio: 2025, valor: 5.13 },
    escenarios: [{ escenario: "Neutral", ...escenario }], variabilidad: null, precision_cultivo: null, evidencia: null, prioridad_revision: null,
  };
  const p = await abrir("datos", "/prediccion", { respuestas: { "/api/prediccion": real } });
  await pulsar(p, "form button[type=submit]");
  const vista = await texto(p, "main");
  assert.match(vista, /5,09\s*t\/ha[\s\S]*El rango estimado va de 4,36 a 6,35 t\/ha/);
  assert.doesNotMatch(vista, /6,4/, "6,3465 no puede acabar en 6,4 por redondearlo dos veces");
  await p.cerrar();
});

test("si el modelo no gana en error medio, la página lo dice", { skip: omitir }, async () => {
  const error = (n, mae, rmse) => ({ n, mae, rmse, r2: 0.9, error_relativo_mediano: 0.01 });
  const metricas = {
    validacion: "Año 2025, pronosticado sin conocerlo", anios_datos: [2019, 2025], cobertura_rango_90: 0.968, cifras_repetidas: 0.56,
    modelo: error(200, 0.762, 3.215),
    referencias: { modelo_mismas_filas: error(200, 0.762, 3.215), anio_anterior: error(200, 0.743, 3.608), mediana_historica: error(200, 1.632, 4.994) },
    actualizadas: { modelo: error(88, 1.669, 4.828), anio_anterior: error(88, 1.691, 5.444), mediana_historica: error(88, 2.189, 5.653) },
  };
  const fila = (anio, cobertura_actualizadas) => ({ horizonte: 1, anio, n: 200, cobertura: 0.95, cobertura_actualizadas });
  metricas.cobertura_por_anio = [fila(2024, 0.83), fila(2025, 0.927)];
  const activo = { fromDB: true, version: { id: 9, fecha: "2026-12-30" }, metricas, anios: [], anio_oficial: 2025, anio_proximo: 2026, enso: null, modelo_alertas: null };
  const respuestas = { "/api/modelo": activo };
  for (const [ruta, zona] of [["/metodologia", "#precision"], ["/datos", "[role=tabpanel]:not([hidden])"]]) {
    const p = await abrir("datos", ruta, { respuestas });
    const leido = await texto(p, zona);
    assert.match(leido, /el modelo no le gana a repetir la última cifra \(0,76 frente a 0,74 t\/ha\), pero reduce los errores grandes/, ruta);
    assert.match(leido, /El 56\s% de los rendimientos de 2025 es idéntico al anterior/, ruta);
    assert.match(leido, /96,8 %/, ruta);
    if (ruta === "/metodologia") {
      assert.match(leido, /no es una prueba completamente ciega\. La primera será la EVA de 2026/);
      assert.match(leido, /En 2024 el rango acertó menos: contuvo el 83\s% de las cifras que cambiaron/);
    }
    await revisar(p, ruta);
    await p.cerrar();
  }
});

test("los precios mayoristas se buscan por producto o cultivo y empiezan con una lista corta", { skip: omitir }, async () => {
  const producto = (nombre, cultivo) => ({ producto: nombre, cultivo, promedio: 2000, minimo: 1500, maximo: 2500, centrales: 3 });
  const productos = [
    ...Array.from({ length: 18 }, (_, i) => producto(`Producto ${i + 1}`, null)), producto("Hartón verde", "Plátano"), producto("Papa criolla", "Papa"),
  ];
  const mayoristas = { periodo: "Noviembre de 2026", ciudades: ["Ibagué", "Neiva", "Pasto"], productos };
  const p = await abrir("datos", "/datos", { respuestas: { "/api/economia": { fromDB: true, indice: [], insumos: [], mayoristas } } });
  await pulsar(p, "[role=tab]", "Precios");
  const filas = () => p.evaluar(() => [...document.querySelectorAll("[aria-label='Tabla de precios mayoristas'] tbody th")].map((x) => x.innerText));
  assert.match(await texto(p, "[role=tabpanel]:not([hidden])"), /en noviembre de 2026, el último mes cargado, en 3 ciudades/);
  assert.equal((await filas()).length, 15);
  await pulsar(p, ".ver-mas");
  assert.equal((await filas()).length, 20);
  await escribir(p, "#buscar-producto", "platano");
  assert.deepEqual(await filas(), ["Hartón verde"]);
  await escribir(p, "#buscar-producto", "xyz");
  assert.match(await texto(p, ".buscador [role=status]"), /No hay productos que coincidan/);
  await revisar(p, "precios");
  await p.cerrar();
});

test("sin conexión, el catálogo dice que no se sabe cuántas filas hay", { skip: omitir }, async () => {
  const fuente = { id: "eva", titulo: "EVA", entidad: "UPRA", uri: "load/schema.sql", filas: null, periodo: null, fecha_disponible: null };
  const p = await abrir("caida", "/metodologia", { respuestas: { "/api/catalogo": [fuente] } });
  assert.match(await texto(p, "#fuentes tbody"), /Sin conexión con la base[\s\S]*Sin enlace público/);
  await p.cerrar();
});

test("las palabras técnicas se explican con el cursor, el teclado y el dedo, sin salirse de la pantalla", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion", { ancho: 375, alto: 812 });
  await pulsar(p, "form button[type=submit]");
  const nota = () => p.evaluar(() => {
    const visibles = [...document.querySelectorAll("[role=tooltip]")].filter((n) => n.checkVisibility());
    if (visibles.length !== 1) return visibles.length;
    const r = visibles[0].getBoundingClientRect(), arriba = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { texto: visibles[0].innerText, cabe: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, tapada: !visibles[0].contains(arriba) };
  });
  const palabras = await p.evaluar(() => [...document.querySelectorAll(".termino")].map((b) => {
    const descrita = document.getElementById(b.getAttribute("aria-describedby"));
    return b.textContent && descrita?.textContent.length > 40;
  }));
  assert.ok(palabras.length >= 4 && palabras.every(Boolean), "cada palabra tiene su explicación, aunque esté cerrada");
  assert.equal(await nota(), 0);

  for (let i = 0; i < palabras.length; i++) {
    await p.evaluar((n) => { const b = document.querySelectorAll(".termino")[n]; b.scrollIntoView({ block: "center" }); b.focus(); }, i);
    await p.reposo();
    const { texto: t, ...lugar } = await nota();
    assert.deepEqual(lugar, { cabe: true, tapada: false }, t);
  }
  await p.tecla("Escape");
  assert.equal(await nota(), 0, "Escape la cierra sin mover el foco");
  assert.equal(await p.evaluar(() => document.activeElement.className), "termino");

  const [x, y] = await p.evaluar(() => {
    document.activeElement.blur();
    const r = document.querySelector(".ci-title .termino").getBoundingClientRect();
    scrollBy(0, r.top - 300);
    const q = document.querySelector(".ci-title .termino").getBoundingClientRect();
    return [q.left + q.width / 2, q.top + q.height / 2];
  });
  await p.reposo();
  const cursor = (type, x, y, mas) => p.cdp("Input.dispatchMouseEvent", { type, x, y, ...mas });
  await cursor("mouseMoved", x, y);
  await p.reposo();
  assert.match((await nota()).texto, /^Rango estimado\s+Valores entre los que esperamos/);
  await cursor("mouseMoved", x, y + 40);
  await new Promise((listo) => setTimeout(listo, 400));
  assert.match((await nota()).texto, /^Rango/, "se puede llevar el cursor a la nota");
  await cursor("mousePressed", 5, 5, { button: "left", clickCount: 1 });
  await cursor("mouseReleased", 5, 5, { button: "left", clickCount: 1 });
  await p.reposo();
  assert.equal(await nota(), 0);
  await revisar(p, "con el glosario");
  await p.cerrar();
});

test("las pestañas se recorren con el teclado y muestran su panel", { skip: omitir }, async () => {
  const p = await abrir("datos", "/datos");
  await p.evaluar(() => document.querySelector("[role=tab][aria-selected=true]").focus());
  const estado = () => p.evaluar(() => {
    const t = document.activeElement;
    const visibles = [...document.querySelectorAll("[role=tabpanel]")].filter((x) => x.checkVisibility());
    return [t.innerText.trim(), t.ariaSelected, visibles.length === 1 && visibles[0].id === t.getAttribute("aria-controls")];
  });
  for (const [tecla, pestana] of [["ArrowRight", "Precios e insumos"], ["End", "De cuándo son"], ["ArrowRight", "Resumen"], ["ArrowLeft", "De cuándo son"], ["Home", "Resumen"]]) {
    await p.tecla(tecla);
    for (let i = 0; i < 40 && (await estado()).slice(0, 2).join() !== `${pestana},true`; i++) await new Promise((listo) => setTimeout(listo, 25));     // la vista viaja por la dirección
    assert.deepEqual(await estado(), [pestana, "true", true], tecla);
  }
  await p.cerrar();
});

test("la guía retiene el foco, se cierra con Escape y lo devuelve", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion");
  await pulsar(p, ".btn-tour-start");
  const foco = () => p.evaluar(() => [document.activeElement.innerText.trim(), Boolean(document.activeElement.closest("dialog[open][aria-modal=true]"))]);
  assert.deepEqual(await foco(), ["Siguiente", true]);
  await p.tecla("Enter");
  assert.equal(await texto(p, "#tour-titulo"), "Elige el cultivo");
  for (let i = 0; i < 5; i++) {
    await p.tecla("Tab");
    /* Al dar la vuelta, el navegador puede pasar por su propia barra: el foco nunca llega a la página de atrás. */
    assert.ok(await p.evaluar(() => document.activeElement === document.body || Boolean(document.activeElement.closest("dialog"))));
  }
  await p.tecla("Escape");
  await p.reposo();
  assert.deepEqual([await texto(p, "dialog"), (await foco())[0]], [null, "Ver guía paso a paso"]);
  await p.cerrar();
});

test("el último paso de la guía muestra la cifra principal", { skip: omitir }, async () => {
  for (const medidas of [{ ancho: 1280, alto: 720 }, { ancho: 375, alto: 812 }]) {
    const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ...medidas, movimientoReducido: true });
    await pulsar(p, ".btn-tour-start");
    for (let i = 0; i < 4; i++) await pulsar(p, ".tour-next");
    const r = await p.evaluar(() => {
      const [cifra, globo, menu] = [".result-num", ".tour-tooltip", "header"].map((s) => document.querySelector(s).getBoundingClientRect());
      const tapada = cifra.left < globo.right && cifra.right > globo.left && cifra.top < globo.bottom && cifra.bottom > globo.top;
      return { titulo: document.getElementById("tour-titulo").innerText, tapada, visible: cifra.top >= menu.bottom && cifra.bottom <= innerHeight };
    });
    assert.deepEqual(r, { titulo: "Tu resultado", tapada: false, visible: true }, `a ${medidas.ancho} px`);
    await p.cerrar();
  }
});

test("el asistente responde y, si falla, dice el motivo y no reenvía la pregunta perdida", { skip: omitir }, async () => {
  const p = await abrir("datos", "/asistente");
  await pulsar(p, ".chat-chip", "maíz en El Espinal");
  assert.match(await texto(p, ".chat-bubble.ai"), /Se esperan 5,2 t\/ha\./);
  assert.deepEqual(p.errores, []);
  await p.cerrar();

  const q = await abrir("caida", "/asistente");
  await pulsar(q, ".chat-chip", "maíz en El Espinal");
  const aviso = await texto(q, "[role=alert]");
  const { error } = await fetch(`${web.caida.url}/api/chat`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "hola" }] }),
  }).then((r) => r.json());
  assert.ok(aviso.startsWith(error), `La página dice «${aviso}» y la API «${error}»`);
  await q.evaluar(() => {
    window.enviados = [];
    const original = window.fetch;
    window.fetch = (url, opciones) => { window.enviados.push(JSON.parse(opciones.body).messages.length); return original(url, opciones); };
  });
  await pulsar(q, "[role=alert] button", "Reintentar");
  assert.deepEqual(await q.evaluar(() => window.enviados), [1]);
  await q.cerrar();
});

test("sin la clave de un modelo, el asistente lo dice antes de recibir preguntas", { skip: omitir }, async () => {
  const p = await abrir("vacia", "/asistente");
  assert.equal(await texto(p, ".chat-main h2"), "El asistente todavía no está activo");
  assert.equal(await p.evaluar(() => document.querySelectorAll(".chat-input, .chat-chip").length), 0);
  await pulsar(p, ".chat-main a", "Consultar un pronóstico");
  await conDireccion(p, "/prediccion");
  await p.cerrar();
});

test("en el teléfono, la comparación con la región muestra todas sus columnas", { skip: omitir }, async () => {
  const fila = (id, municipio, rendimiento, resto) => ({ id, municipio, rendimiento, cambio_pct: -4.1, referencia_t_ha: 187.04, referencia_anio: 2024,
    ultimo_real: { anio: 2024, valor: 187.04 }, actual: false, ...resto });
  const filas = [fila("73268", "Espinal", 179.28, { actual: true }), fila("73671", "San Sebastián de Mariquita", 5.09, { ultimo_real: { anio: 2025, valor: 1.75 } })];
  const p = await abrir("datos", "/prediccion", { ancho: 375, alto: 812,
    respuestas: { "/api/comparativo?muni=73268&cultivo=1&anio=2026": { fromDB: true, departamento: "Tolima", posicion: 1, total: 2, filas } } });
  await pulsar(p, "form button[type=submit]");
  await pulsar(p, "[role=tab]", "Comparar con la región");
  const tabla = await p.evaluar(() => {
    const marco = document.querySelector("[aria-label='Tabla comparativa']");
    return { sobra: marco.scrollWidth - marco.clientWidth, celdas: [...marco.querySelectorAll("tbody tr:last-child td")].map((c) => [c.dataset.th, c.innerText.replace(/\s+/g, " ")]) };
  });
  assert.deepEqual(tabla, { sobra: 0, celdas: [["Esperado", "5,09 t/ha"], ["Frente a su referencia", "−4,1 % 187,04 t/ha en 2024*"]] });
  await revisar(p, "comparación en el teléfono");
  await p.cerrar();
});
