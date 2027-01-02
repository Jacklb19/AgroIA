/* Las páginas en un navegador real contra la web construida: con la semilla sintética, con la base migrada pero
   vacía y con la base caída. Sin Chrome ni Edge se omite, salvo en CI. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test as prueba } from "node:test";
import { promisify } from "node:util";
import axe from "axe-core";
import { fechaDe } from "../app/components/lecturas.js";
import { TABLERO } from "../app/components/tableros.js";
import { consultar } from "../lib/db.js";
import { DEPARTAMENTOS, POR_NOMBRE } from "../lib/departamentos.js";
import { ANIO, RAIZ_WEB, arrancarTodo, arrancarWeb, proveedorFalso, sembrarPrecios } from "./apoyo.mjs";
import { corriente } from "./espacios.mjs";
import { EJECUTABLE, abrirNavegador } from "./navegador.mjs";

const PANEL = "[role=tabpanel][data-state=active]";
const PAGINAS = ["/", "/prioridades", "/prediccion", "/precios", "/precios?vista=informe", "/precios/serie?producto=1&mercado=1",
  "/precios/insumos", "/precios/insumos/serie?insumo=1", "/datos", "/asistente", "/metodologia", "/sistema"];
/* Base migrada y sin datos. Sin DB_VACIA se crea con load.migrate, que necesita Python con requirements.txt, y se borra
   al terminar. */
const PROPIA = !process.env.DB_VACIA;
const VACIA = process.env.DB_VACIA || `alpa_paginas_${process.pid}`;
/* En GitHub se reparten entre varias máquinas: PARTE=2/3 corre una de cada tres, desde la segunda. */
const [PARTE, PARTES] = (process.env.PARTE || "1/1").split("/").map(Number);
let turno = 0;
const test = (...datos) => { if (turno++ % PARTES === PARTE - 1) prueba(...datos); };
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

/* Abre una ruta sin salir a internet. Lo que se lee de ella trae espacios corrientes. `respuestas` sustituye lo que devuelve la API: { "/api/x": cuerpo }, o { "/api/x?*": cuerpo } si no
   importa lo que se pida. */
async function abrir(caso, ruta, { respuestas, desde = navegador, ...medidas } = {}) {
  const p = await desde.abrirPagina(medidas), { evaluar } = p;
  p.evaluar = async (...pedido) => corriente(await evaluar(...pedido));
  await p.cdp("Network.setBlockedURLs", { urls: ["*app.powerbi.com*", "*/api/clima/*"] });
  if (respuestas) {
    await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
      const respuestas = ${JSON.stringify(respuestas)}, original = window.fetch;
      window.fetch = (url, ...resto) => {
        const clave = Object.keys(respuestas).find((k) => k === url || (k.endsWith("*") && String(url).startsWith(k.slice(0, -1))));
        return clave ? Promise.resolve(Response.json(respuestas[clave])) : original(url, ...resto);
      };` });
  }
  await p.ir(web[caso].url + ruta);
  return p;
}
const texto = (p, selector) => p.evaluar((s) => document.querySelector(s)?.innerText.trim() ?? null, selector);
const pulsar = async (p, selector, contenido = "") => {
  await p.evaluar((s, t) => {
    const el = [...document.querySelectorAll(s)].find((x) => x.textContent.replaceAll("\u00a0", " ").includes(t));
    el.focus();
    el.click();
  }, selector, corriente(contenido));
  await p.reposo();
};
/* React solo se entera del cambio si el valor se pone con el método nativo del campo. */
const escribir = async (p, selector, valor) => {
  await p.evaluar((s, v) => {
    const el = document.querySelector(s);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, selector, valor);
  await p.reposo();
};
/* Un clic de verdad, o un toque con el dedo, en el primer elemento a la vista que empieza por `nombre`, cuando ya terminó de moverse. */
const tocar = async (p, selector, nombre = "", { dedo = false } = {}) => {
  const { x, y } = await p.evaluar(async (s, n) => {
    const cuadro = () => new Promise((r) => requestAnimationFrame(r));
    const halla = () => [...document.querySelectorAll(s)].find((e) => e.checkVisibility() && e.innerText.replaceAll("\u00a0", " ").startsWith(n));
    for (let i = 0; !halla() && i < 200; i++) await cuadro();
    halla().scrollIntoView({ block: s === "[role=option]" ? "nearest" : "center", behavior: "instant" });
    for (let antes; ;) {
      const r = halla().getBoundingClientRect(), ahora = `${r.x} ${r.y}`;
      if (ahora === antes) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      antes = ahora;
      for (let i = 0; i < 4; i++) await cuadro();
    }
  }, selector, corriente(nombre));
  if (dedo) {
    await p.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (const [type, touchPoints] of [["touchStart", [{ x, y }]], ["touchEnd", []]]) await p.cdp("Input.dispatchTouchEvent", { type, touchPoints });
  } else {
    await p.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
  await p.reposo();
};
/* Las listas desplegables: elegir una opción por lo que se lee en ella, cuál está elegida y cuáles hay. */
const elegir = async (p, lista, opcion) => { await tocar(p, lista); await tocar(p, "[role=option]", opcion); };
const elegida = (p, lista) => texto(p, `${lista} .selector-valor`);
const opcionesDe = async (p, lista) => {
  await tocar(p, lista);
  const todas = await p.evaluar(() => [...document.querySelectorAll("[role=option]")].filter((e) => e.checkVisibility()).map((e) => e.innerText));
  await p.tecla("Escape");
  await p.reposo();
  return todas;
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

/* Una tabla más ancha que su caja, si la caja no se desplaza. `main` recorta lo que se sale, así que el documento no se ensancha. */
const mirarTablas = () => {
  /* Un texto que se sale de la pantalla sin que nada lo recorte ni lo desplace antes que `main`. */
  window.salidos = () => {
    const main = document.querySelector("main"), textos = document.createTreeWalker(main, NodeFilter.SHOW_TEXT), mal = new Set(), renglones = document.createRange();
    while (textos.nextNode()) {
      const { currentNode: texto } = textos;
      renglones.selectNodeContents(texto);
      if (!texto.data.trim() || ![...renglones.getClientRects()].some((r) => r.width && (r.right > innerWidth + 1 || r.left < -1)) || !texto.parentElement.checkVisibility()) continue;
      let caja = texto.parentElement;
      while (caja !== main && getComputedStyle(caja).overflowX === "visible") caja = caja.parentElement;
      if (caja === main) mal.add(texto.data.trim().slice(0, 40));
    }
    return [...mal];
  };
  /* La pista de un campo vacío que no cabe en él. */
  window.pistas = () => {
    const lienzo = document.createElement("canvas").getContext("2d");
    return [...document.querySelectorAll("input[placeholder], textarea[placeholder]")].filter((campo) => {
      const { font, paddingLeft, paddingRight } = getComputedStyle(campo);
      lienzo.font = font;
      return campo.matches("input") && !campo.value && campo.checkVisibility() && lienzo.measureText(campo.placeholder).width > campo.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) + 1;
    }).map((campo) => campo.placeholder);
  };
  window.cortada = (t) => t.checkVisibility() && !t.closest(".solo-lector") && getComputedStyle(t.parentElement).overflowX === "visible"
    && t.getBoundingClientRect().right > t.parentElement.getBoundingClientRect().right + 1;
};

/* Lo que debe cumplir cualquier página, haya datos o no. */
async function revisar(p, nombre) {
  await p.evaluar(mirarTablas);
  const r = await p.evaluar(() => {
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    const niveles = [...document.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6)")].filter((h) => h.checkVisibility()).map((h) => Number(h.tagName[1]));
    const sinNombre = [...document.querySelectorAll("button, a[href], select, textarea, input:not([type=hidden])")]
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
      cortadas: [...document.querySelectorAll("main table")].filter(window.cortada).map((t) => t.innerText.slice(0, 60)),
      salidos: window.salidos(),
      pistas: window.pistas(),
      iconosSolos: [...document.querySelectorAll(":is(.notice-bar, .callout) > svg")].filter((i) => {
        const texto = document.createRange();
        texto.setStartAfter(i);
        texto.setEndAfter(i.parentElement.lastChild);
        return i.checkVisibility() && texto.getClientRects()[0].top >= i.getBoundingClientRect().bottom;
      }).length,
      /* «El Niño» con un espacio corriente, que se puede partir en dos renglones; solo, es un rótulo. */
      partidos: [...document.querySelectorAll("main *")].map((e) => [...e.childNodes].map((n) => (n.nodeType === Node.TEXT_NODE ? n.data : "")).join("").trim())
        .filter((t) => /(El|La) Niñ[oa]/.test(t) && !/^(El|La) Niñ[oa]$/.test(t)),
    };
  });
  assert.doesNotMatch(r.cuerpo, /Application error|This page couldn.t load|undefined|NaN|\[object/, nombre);
  assert.ok(r.principal > 200, `${nombre}: la página quedó casi en blanco: ${r.cuerpo.slice(0, 400)}`);
  assert.deepEqual(
    { h1: r.h1, saltos: r.saltos, repetidos: r.repetidos, sinNombre: r.sinNombre, sinAlt: r.sinAlt, desborde: Math.max(0, r.desborde), cortadas: r.cortadas, salidos: r.salidos, pistas: r.pistas, iconosSolos: r.iconosSolos, partidos: r.partidos },
    { h1: 1, saltos: [], repetidos: [], sinNombre: [], sinAlt: 0, desborde: 0, cortadas: [], salidos: [], pistas: [], iconosSolos: 0, partidos: [] }, nombre);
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
  assert.deepEqual([await elegida(p, "#f-depto"), await elegida(p, "#f-muni"), await elegida(p, "#f-cultivo")], ["Tolima", "Espinal", "Maíz"]);

  const vistos = new Set();
  const alto = () => p.evaluar(() => document.documentElement.scrollHeight);
  let anterior = null;
  for (const [municipio, etiqueta, detalle] of [
    ["Espinal", "Monitorear", /Rendimiento de referencia\s+[\d,]+ t\/ha en 20\d\d/],
    ["Saldaña", "Priorizar revisión", /Rendimiento de referencia\s+[\d,]+ t\/ha en 20\d\d/],
    ["Ibagué", "Sin evidencia suficiente", /Falta /],
  ]) {
    const antes = await alto();
    await elegir(p, "#f-muni", municipio);
    if (anterior) {
      assert.match(await texto(p, ".result-aviso"), new RegExp(`^Cambiaste la consulta\\. Este resultado es de maíz en ${anterior}, 20\\d\\d\\.\\s+Ver el nuevo$`));
      assert.ok(await p.evaluar(() => [...document.querySelectorAll(".hoja")].every((h) => h.matches("[data-vieja][inert]"))), "el resultado anterior se apaga y no se puede usar");
      assert.ok(await alto() >= antes, "la página no se encoge al cambiar la consulta");
      await revisar(p, `${etiqueta}, con la consulta cambiada`);
    }
    await pulsar(p, anterior ? ".result-aviso button" : "form button[type=submit]");
    anterior = municipio;
    assert.deepEqual([await texto(p, ".result-aviso"), await p.evaluar(() => document.querySelectorAll("[data-vieja]").length)], [null, 0]);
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
  await elegir(p, "#f-muni", "Saldaña");
  await elegir(p, "#f-anio", "2028");
  await pulsar(p, "form button[type=submit]");
  const direccion = await p.evaluar(() => location.pathname + location.search);
  assert.equal(direccion, "/prediccion?municipio=73671&cultivo=1&anio=2028");
  const [resultado, guia] = await Promise.all([texto(p, ".result-summary"), texto(p, ".btn-tour-start")]);
  assert.match(resultado, /Para 2028/);
  assert.equal(guia, "Ver guía paso a paso", "la guía sigue a mano con un resultado abierto");

  await p.ir(web.datos.url + direccion);
  assert.equal(await texto(p, ".result-summary"), resultado);
  assert.deepEqual([await elegida(p, "#f-muni"), await elegida(p, "#f-cultivo"), await elegida(p, "#f-anio")], ["Saldaña", "Maíz", "2028"]);

  await elegir(p, "#f-anio", "2027");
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
    await p.evaluar(() => new URLSearchParams(location.search).get("municipio")), await elegida(p, "#f-muni"),
    (await texto(p, ".result-card [role=status]")).match(/en ([^,]+),/)?.[1],
  ];
  const mover = async (n) => { await p.evaluar((x) => history.go(x), n); await p.reposo(); };
  await pulsar(p, "form button[type=submit]");
  await elegir(p, "#f-muni", "Saldaña");
  await pulsar(p, "form button[type=submit]");
  assert.deepEqual(await visto(), ["73671", "Saldaña", "Saldaña"]);
  await mover(-1);
  assert.deepEqual(await visto(), ["73268", "Espinal", "Espinal"]);
  await mover(1);
  assert.deepEqual(await visto(), ["73671", "Saldaña", "Saldaña"]);
  /* Cambiar el formulario sin consultar tampoco pierde el pronóstico que estaba abierto. */
  await elegir(p, "#f-anio", "2028");
  await mover(-1);
  assert.deepEqual(await visto(), ["73671", "Saldaña", "Saldaña"]);
  assert.deepEqual(p.errores, []);
  await p.cerrar();
});

test("un enlace que solo trae el municipio muestra un pronóstico suyo", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion");
  await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.vistos = [];
    new MutationObserver(() => {
      const dice = document.querySelector(".result-card")?.textContent.slice(0, 27);
      if (dice && dice !== window.vistos.at(-1)) window.vistos.push(dice);
    }).observe(document, { subtree: true, childList: true, characterData: true });` });
  await p.ir(`${web.datos.url}/prediccion?municipio=73671`);
  const vistos = await p.evaluar(() => window.vistos), desde = vistos.findIndex((t) => t.startsWith("Consultando"));
  assert.ok(desde >= 0 && !vistos.slice(desde).includes("Tu resultado aparecerá aquí"), `mientras se completa no parece que falte algo por hacer: ${vistos.join(" | ")}`);
  const [municipio, cultivo, anio] = await p.evaluar(() => ["municipio", "cultivo", "anio"].map((k) => new URLSearchParams(location.search).get(k)));
  assert.ok(municipio === "73671" && Number(cultivo) > 0 && Number(anio) > 2025, `quedó en ${await p.evaluar(() => location.search)}`);
  assert.match(await texto(p, ".result-filled .sub"), new RegExp(`^Saldaña, Tolima · cosecha ${anio}$`));
  /* Al cambiar el formulario se sale de ese enlace: no se consulta sola otra vez. */
  await elegir(p, "#f-anio", await p.evaluar((a) => String(Number(a) + 1), anio));
  assert.equal(await p.evaluar(() => location.search), "");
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
  assert.equal(await elegida(p, "#f-muni"), "Saldaña", "lo que sí existe queda elegido");
  await pulsar(p, "form button[type=submit]");
  assert.deepEqual([await texto(p, "main [role=alert]"), await texto(p, ".forecast-review-status")], [null, "Priorizar revisión"]);

  for (const [consulta, cosas, queda] of [
    ["departamento=11", "un departamento", ""], ["departamento=5", "un departamento", ""], ["cultivo=999999", "un cultivo", ""], ["cultivo=x", "un cultivo", ""],
    ["anio=2024", "un año", ""], ["anio=dos&departamento=73", "un año", "?departamento=73"], ["departamento=11&cultivo=x&anio=1", "un departamento, un cultivo y un año", ""],
  ]) {
    await revisarEnlace(`/prioridades?${consulta}`, new RegExp(`^El enlace no corresponde a ${cosas} con pronóstico\\. Quitamos es(e|os) filtros?\\.$`), queda);
    assert.match(await texto(p, ".prior-balance"), /cumplen? la regla/, consulta);
  }
  await tocar(p, "#p-depto");
  assert.match(await texto(p, ".selector-nota"), /^5 municipios no tienen pronóstico, y por eso Valle del Cauca no aparece en la lista/, "se lee donde se busca");
  await p.tecla("Escape");
  await p.reposo();
  await elegir(p, "#p-anio", "2027");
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
      const hasta = async (selector) => { for (const t = performance.now(); !document.querySelector(selector) && performance.now() - t < 20_000;) await cuadros(1); };
      const fila = document.querySelectorAll(".prior-fila")[15];
      fila.scrollIntoView({ block: "center", behavior: "instant" });
      const antes = Math.round(scrollY);
      fila.querySelector("a").click();
      await hasta(".result-filled");
      await cuadros(4);     // la página ya se está moviendo hacia el resultado
      history.back();
      await hasta(".prior-fila");
      await cuadros(60);
      return { antes, despues: Math.round(scrollY) };
    });
    assert.ok(r.antes > medidas.alto && Math.abs(r.despues - r.antes) <= 2, `a ${medidas.ancho} px estaba en ${r.antes} y volvió a ${r.despues}`);
    assert.deepEqual(p.errores, [], "salir mientras las cifras todavía cuentan");
    await p.cerrar();
  }
});

test("«Qué revisar primero» ordena, filtra, abre el pronóstico y dice cuándo no hay ninguno", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prioridades");
  assert.match(await texto(p, ".prior-balance"), /^6 pronósticos de 30 cumplen la regla/);
  assert.match(await texto(p, "main"), /Es un orden, no un puntaje ni una alerta/);
  await elegir(p, "#p-anio", "2027");
  await elegir(p, "#p-depto", "Tolima");
  assert.equal(await p.evaluar(() => location.search), "?departamento=73&anio=2027");
  assert.match(await texto(p, ".prior-balance"), /^1 pronóstico de \d+ cumple la regla/);
  assert.match(await texto(p, "main"), /Una caída grande puede quedar en «Monitorear» si su rango es tan ancho que incluye la referencia\./);
  assert.match(await texto(p, ".prior-datos > :last-child"), /^Lluvia reciente \(SPI-3\)/i);
  assert.doesNotMatch(await texto(p, "main"), /sequía observada/i);
  assert.match(await texto(p, ".prior-fila"), /Maíz en Saldaña[\s\S]*Priorizar revisión[\s\S]*4,50 t\/ha[\s\S]*en 2025[\s\S]*−31,1 %/);
  await revisar(p, "prioridades filtradas");
  const descarga = await p.evaluar(() => document.querySelector(".descarga").getAttribute("href"));
  assert.equal(descarga, `/api/prioridades${await p.evaluar(() => location.search)}&formato=csv`, "se descarga lo que se está viendo");

  await tocar(p, ".prior-fila .prior-datos");
  assert.equal(await p.evaluar(() => location.pathname + location.search), "/prediccion?municipio=73671&cultivo=1&anio=2027", "toda la ficha lleva al pronóstico");
  assert.equal(await texto(p, ".forecast-review-status"), "Priorizar revisión");

  await p.ir(`${web.datos.url}/prioridades?departamento=05&anio=2027`);
  assert.match(await texto(p, ".prior-balance"), /^El único pronóstico con ese filtro no cumple la regla[\s\S]*los que más bajarían/);
  await p.cerrar();

  const q = await abrir("datos", "/prioridades", { ancho: 375, alto: 812 });
  assert.ok(await q.evaluar(() => document.querySelector(".prior-fila .link-arrow").offsetHeight) >= 44, "«Ver pronóstico» debe poder tocarse con el dedo");
  await q.cerrar();
});

test("al filtrar, la lista de antes sigue a la vista hasta que llega la nueva", { skip: omitir }, async () => {
  for (const [ruta, lista, filas] of [["/prioridades", "#p-depto", ".prior-fila"], ["/precios", "#pr-depto", ".fichas tbody tr"], ["/precios/insumos", "#in-depto", ".fichas tbody tr"]]) {
    const p = await abrir("datos", ruta);
    await p.evaluar((s) => {
      const original = window.fetch;
      window.fetch = async (...pedido) => { await new Promise((r) => setTimeout(r, 900)); return original(...pedido); };
      window.visto = { menos: Infinity, avisa: false };
      const mirar = () => {
        window.visto.menos = Math.min(window.visto.menos, document.querySelectorAll(s).length);
        window.visto.avisa ||= Boolean(document.querySelector("[aria-busy=true]"));
        requestAnimationFrame(mirar);
      };
      mirar();
    }, filas);
    const antes = await p.evaluar((s) => document.querySelectorAll(s).length, filas);
    await elegir(p, lista, "Tolima");
    await conDireccion(p, `${ruta}?departamento=73`);
    await p.evaluar(async () => { for (let i = 0; i < 100 && (!window.visto.avisa || document.querySelector("[aria-busy=true]")); i++) await new Promise((r) => setTimeout(r, 50)); });
    const { menos, avisa } = await p.evaluar(() => window.visto), quedan = await p.evaluar((s) => document.querySelectorAll(s).length, filas);
    assert.ok(avisa && quedan > 0 && quedan < antes && menos >= quedan, `${ruta}: había ${antes}, quedan ${quedan} y llegó a haber ${menos}`);
    await p.cerrar();
  }
});

test("si falla «Ver hasta 100», lo dice y la lista que ya estaba se sigue leyendo", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prioridades");
  await p.evaluar(() => { window.fetch = () => Promise.reject(new TypeError("Failed to fetch")); });
  await pulsar(p, "button", "Ver hasta 100");
  assert.match(await texto(p, "main"), /No pudimos cargar el resto de la lista/);
  assert.deepEqual(await p.evaluar(() => { const l = document.querySelector(".prior-lista"); return [l.children.length, l.getAttribute("aria-busy")]; }), [20, "false"]);
  await p.cerrar();
});

test("«Qué revisar primero» filtra por área y tiene la lista de municipios con sequía", { skip: omitir }, async () => {
  const vacia = { fromDB: true, conteo: { revisar: 0, monitorear: 0, sin_evidencia: 0, total: 0 }, filas: [] };
  const p = await abrir("datos", "/prioridades", { respuestas: {
    "/api/prioridades?area_min=500&lista=sequia&limite=20": { ...vacia, lluvia_hasta: { anio: 2026, mes: 11 } },
    "/api/prioridades?area_min=30&lista=sequia&limite=20": { ...vacia, lluvia_hasta: null },
  } });
  await elegir(p, "#p-area", "Desde 500");
  assert.equal(await p.evaluar(() => location.search), "?area_min=500");
  assert.match(await texto(p, ".prior-balance"), /^\d+ pronósticos de \d+ cumplen/);
  await pulsar(p, "[role=tab]", "Municipios con sequía");
  assert.equal(await p.evaluar(() => location.search), "?area_min=500&lista=sequia");
  assert.match(await texto(p, PANEL), /^No hay cultivos con pronóstico en municipios con sequía con ese filtro, según la lluvia de noviembre de 2026/);
  await revisar(p, "sin cultivos en sequía");
  await p.ir(`${web.datos.url}/prioridades?area_min=30&lista=sequia`);
  assert.equal(await elegida(p, "#p-area"), "Desde 30 hectáreas", "un enlace con otra área se respeta");
  assert.match(await texto(p, PANEL), /^Todavía no hay datos de lluvia/);
  await p.cerrar();

  const municipio = { id: "73671", nombre: "Saldaña", departamento: "Tolima" };
  const respuesta = {
    fromDB: true, conteo: { revisar: 0, monitorear: 1, sin_evidencia: 0, total: 1 }, lluvia_hasta: { anio: 2026, mes: 11 },
    filas: [{ municipio, cultivo: { id: 2, nombre: "Arroz", ciclo: "transitorio" }, anio: 2027, yhat: 7.6, low: 6.6, high: 8.6, cambio_pct: -5,
      ultimo_real: { anio: 2026, valor: 7 }, area: { ha: 3000, anio: 2025 }, sequia: { spi_3: -2.4, clase: "Sequía extrema", anio: 2026, mes: 11 },
      prioridad_revision: { nivel: "monitorear", motivo: "x", referencia_t_ha: 8, referencia_anio: 2025 } }],
  };
  for (const medidas of [{ ancho: 1280, alto: 900 }, { ancho: 375, alto: 812 }]) {
    const q = await abrir("datos", "/prioridades?lista=sequia", { ...medidas, respuestas: { "/api/prioridades?lista=sequia&limite=20": respuesta } });
    assert.match(await texto(q, PANEL), /^1 pronóstico es de municipios con sequía en noviembre de 2026[\s\S]*no un pronóstico de pérdida[\s\S]*3\.000 ha[\s\S]*en 2025[\s\S]*Sequía extrema[\s\S]*−2,40 en nov\s2026[\s\S]*7,00 t\/ha en 2026, que el modelo no usó: se entrenó con cosechas hasta 2025\./);
    if (medidas.ancho < 700) await tocar(q, ".filtrar");
    assert.ok((await opcionesDe(q, "#p-anio")).includes(`Más cercano (${ANIO})`));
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

  const enFotos = () => p.evaluar(() => [...document.querySelectorAll(".en-fotos-fila button")].map((b) => [b.innerText.trim(), b.getAttribute("aria-pressed")]));
  assert.equal((await enFotos()).length, 4, "los cuatro productos, en fotos");
  await tocar(p, ".en-fotos-fila button", "Papa parda");
  await conDireccion(p, "/precios?buscar=Papa+parda");
  assert.deepEqual((await enFotos()).filter(([, puesto]) => puesto === "true"), [["Papa parda", "true"]]);
  assert.ok((await filas()).every((f) => f.startsWith("Papa parda")));
  assert.equal(await p.evaluar(() => document.querySelector("#pr-buscar").value), "Papa parda");
  await tocar(p, ".en-fotos-fila button", "Papa parda");
  await conDireccion(p, "/precios");
  assert.equal(await p.evaluar(() => document.querySelectorAll(".en-fotos-fila button[tabindex='0']").length), 1, "con el teclado, la fila es una sola parada");
  const enseguida = await p.evaluar(async () => {
    const espera = (ms) => new Promise((listo) => setTimeout(listo, ms)), campo = document.querySelector("#pr-buscar");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(campo, "yu");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await espera(40);
    [...document.querySelectorAll(".en-fotos-fila button")].find((b) => b.innerText.startsWith("Papa parda")).click();
    for (let i = 0; i < 20 && !location.search; i++) await espera(10);
    const antesDeLaPausa = location.search;
    await espera(500);
    return antesDeLaPausa;
  });
  assert.equal(enseguida, "?buscar=Papa+parda", "lo que se toca no espera la pausa de quien escribe");
  await conDireccion(p, "/precios?buscar=Papa+parda");
  assert.equal(await p.evaluar(() => document.querySelector("#pr-buscar").value), "Papa parda", "la foto que se toca le gana a lo que se estaba escribiendo");
  await tocar(p, ".en-fotos-fila button", "Papa parda");
  await conDireccion(p, "/precios");

  await elegir(p, "#pr-orden", "Lo que más subió");
  await elegir(p, "#pr-depto", "Tolima");
  await conDireccion(p, "/precios?orden=sube&departamento=73");
  assert.deepEqual(await opcionesDe(p, "#pr-mercado"), ["Todos los mercados", "Central sintética"]);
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

test("al escribir un producto se ofrecen los que hay, con su foto, y se eligen con el teclado", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios");
  const ofrece = () => p.evaluar(() => [...document.querySelectorAll(".sugerencias [role=option]")].filter((e) => e.checkVisibility()).map((e) => [e.innerText.trim(), Boolean(e.querySelector("img"))]));
  const teclear = async (letras) => { await p.cdp("Input.insertText", { text: letras }); await p.reposo(); };
  await tocar(p, "#pr-buscar");
  await teclear("pa");
  const [primero, ...otros] = await ofrece();
  assert.deepEqual(primero, ["Papa parda", true]);
  assert.ok(otros.every(([nombre]) => /pa/i.test(nombre)), otros.join());
  /* Mientras la lista está abierta, Base UI le oculta el resto de la página al lector de pantalla; axe lo marca porque ahí hay enlaces. */
  assert.deepEqual((await accesibilidad(p)).filter((falla) => !falla.startsWith("aria-hidden-focus")), []);
  await p.tecla("ArrowDown");
  await p.tecla("Enter");
  await conDireccion(p, "/precios?buscar=Papa+parda");
  assert.deepEqual([await ofrece(), await p.evaluar(() => document.activeElement.id)], [[], "pr-buscar"], "al elegir se cierra y el foco sigue en el campo");
  await p.evaluar(() => document.activeElement.select());
  await teclear("zzz");
  assert.deepEqual(await ofrece(), [], "si no hay ninguno, no queda una lista vacía");
  assert.equal(await p.evaluar(() => [...document.querySelectorAll(".sugerencias")].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height > 4 && getComputedStyle(e).opacity !== "0").length), 0);
  await conDireccion(p, "/precios?buscar=zzz");
  const aviso = await p.evaluar(() => { const e = document.querySelector(".precios-resumen [role=status]"); return [e.innerText, Boolean(e.closest("[aria-hidden=true]"))]; });
  assert.match(aviso[0], /^Ningún precio reciente cumple esos filtros/);
  assert.equal(aviso[1], false, "el lector de pantalla lo anuncia sin salir del campo");
  await p.cerrar();
});

test("al recorrer la fila de fotos con el teclado, el producto enfocado no queda donde la fila se desvanece", { skip: omitir }, async () => {
  const filtros = { ...await fetch(`${web.datos.url}/api/precios/filtros`).then((r) => r.json()), productos: Array.from({ length: 30 }, (_, i) => `Producto ${i + 10}`) };
  for (const ancho of [1280, 390]) {
    const p = await abrir("datos", "/precios", { ancho, alto: 800, respuestas: { "/api/precios/filtros": filtros } });
    await p.evaluar(() => document.querySelector(".en-fotos-fila button").focus());
    for (const tecla of [...Array(14).fill("ArrowRight"), ...Array(6).fill("ArrowLeft")]) {
      await p.tecla(tecla);
      const r = await p.evaluar(async () => {
        const lista = document.querySelector(".en-fotos-fila");
        for (let iba = -1; iba !== lista.scrollLeft;) { iba = lista.scrollLeft; await new Promise((listo) => setTimeout(listo, 50)); }      // hasta que deja de correrse
        const e = document.activeElement.getBoundingClientRect(), fila = lista.getBoundingClientRect(), { antes, despues } = document.querySelector(".en-fotos").dataset;
        return { nombre: document.activeElement.innerText, entero: e.left >= fila.left + (antes ? 47 : 0) && e.right <= fila.right - (despues ? 47 : 0) };
      });
      assert.ok(r.entero, `a ${ancho} px, ${r.nombre} queda desvanecido`);
    }
    await p.cerrar();
  }
});

test("Precios muestra un precio en la primera pantalla de un teléfono y de un portátil pequeño", { skip: omitir }, async () => {
  /* Con los nombres más largos de las fuentes; los de la base de prueba lo son más, para buscar desbordes. */
  const [precios, filtros] = await Promise.all(["/api/precios", "/api/precios/filtros"].map((ruta) => fetch(web.datos.url + ruta).then((r) => r.json())));
  for (const f of precios.filas) { f.producto.nombre = "Cebolla cabezona blanca"; f.mercado.nombre = "Bogotá, D.C., Corabastos"; }
  filtros.productos = ["Arveja verde en vaina", "Cebolla cabezona blanca", "Chócolo mazorca"];
  for (const [ancho, alto] of [[390, 844], [1366, 641]]) {
    const p = await abrir("datos", "/precios", { ancho, alto, respuestas: { "/api/precios?*": precios, "/api/precios/filtros": filtros } });
    const [primero, fotos] = await p.evaluar(() => [document.querySelector(".fichas .precio").getBoundingClientRect().bottom, document.querySelectorAll(".en-fotos-fila button").length]);
    assert.ok(primero <= alto && fotos > 0, `a ${ancho} × ${alto} el primer precio termina en ${primero}`);
    await p.cerrar();
  }
});

test("en ningún ancho se corta una tabla, ni con los nombres más largos", { skip: omitir }, async () => {
  const cambio = { pct: -18.5, fecha: "2026-11-27" }, pedir = (ruta) => fetch(web.datos.url + ruta).then((r) => r.json());
  const precios = await pedir("/api/precios"), insumos = await pedir("/api/insumos");
  for (const f of precios.filas) {
    Object.assign(f, { precio: 10667, minimo: 10350, maximo: 12800, cambio_dia: cambio, cambio_semana: cambio, cambio_mes: cambio });
    Object.assign(f.producto, { nombre: "Cebolla cabezona blanca", grupo: "Tubérculos, raíces y plátanos" });
    Object.assign(f.mercado, { nombre: "Popayán, Plaza de mercado del barrio Bolívar", departamento: "Norte de Santander" });
  }
  for (const f of insumos.filas) {
    Object.assign(f, { mes: "2026-09", precio: 12266667, minimo: 10400000, maximo: 13830330 });
    Object.assign(f.insumo, { nombre: "Cabeza de ganado mensual para pastoreo, terreno inclinado/ondulado con agua", presentacion: "paquete por 1000 unidades", tipo: "Material de propagación" });
  }
  for (const [ruta, respuestas] of [["/precios", { "/api/precios?*": precios }], ["/precios/insumos", { "/api/insumos?*": insumos }]]) {
    const p = await abrir("datos", ruta, { respuestas });
    await p.evaluar(mirarTablas);
    for (const ancho of [320, 375, 641, 768, 900, 901, 911, 960, 1024, 1040, 1100, 1101, 1180, 1280]) {
      await p.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: 800, deviceScaleFactor: 1, mobile: ancho < 641 });
      await p.reposo();
      assert.deepEqual(await p.evaluar(() => {
        const t = document.querySelector("main table.fichas");
        return [window.cortada(t), document.documentElement.scrollWidth > innerWidth, t.innerText.includes(location.pathname === "/precios" ? "Popayán" : "paquete por 1000")];
      }), [false, false, true], `${ruta} a ${ancho} px`);
      const partidos = await p.evaluar(() => {
        const textos = document.createTreeWalker(document.querySelector("main .fichas tbody"), NodeFilter.SHOW_TEXT), dato = document.createRange(), mal = [];
        while (textos.nextNode()) {
          const { currentNode: texto } = textos, ficha = texto.parentElement.closest("tr").getBoundingClientRect();
          for (const { 0: escrito, index } of texto.data.matchAll(/\$[\d.]+|(\d{1,2}\s)?(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\s\d{4}/g)) {
            dato.setStart(texto, index);
            dato.setEnd(texto, index + escrito.length);
            const renglones = [...dato.getClientRects()].filter((r) => r.width > 1);
            if (new Set(renglones.map((r) => Math.round(r.top))).size !== 1 || renglones.some((r) => r.right > ficha.right - 8)) mal.push(escrito);
          }
        }
        return mal;
      });
      assert.deepEqual(partidos, [], `${ruta} a ${ancho} px: cada precio y cada fecha van en un renglón, dentro de su ficha`);
    }
    await p.cerrar();
  }
});

test("en ningún ancho se sale un texto de la pantalla, y las pestañas, los filtros sin usar y el año se leen completos", { skip: omitir }, async () => {
  for (const ruta of [...PAGINAS, "/prioridades?lista=sequia", "/datos?vista=actualizacion"]) {
    const p = await abrir("datos", ruta, { ancho: 320, alto: 700, movimientoReducido: true });
    await p.evaluar(mirarTablas);
    for (const ancho of [320, 360, 641, 667, 740, 768, 900, 901, 920, 1024, 1101]) {
      await p.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: 700, deviceScaleFactor: 1, mobile: ancho < 641 });
      assert.deepEqual(await p.evaluar(async () => {
        for (let i = 0; i < 3; i++) await new Promise((listo) => requestAnimationFrame(listo));
        const tiras = [...document.querySelectorAll(".tabs")].filter((t) => t.lastElementChild.getBoundingClientRect().right > t.getBoundingClientRect().right);
        const cortos = [...document.querySelectorAll(".prior-filtros .selector-valor, #f-anio .selector-valor")].filter((v) => v.checkVisibility() && v.scrollWidth > v.clientWidth);
        return [...window.salidos(), ...window.pistas(), ...[...tiras, ...cortos].map((e) => e.innerText)];
      }), [], `${ruta} a ${ancho} px`);
    }
    await p.cerrar();
  }
});

test("al bajar por una lista larga, los títulos de las columnas siguen a la vista", { skip: omitir }, async () => {
  for (const ruta of ["/precios", "/precios/insumos"]) {
    const p = await abrir("datos", ruta, { ancho: 1280, alto: 480 });
    const { titulos, menu, encima } = await p.evaluar(async () => {
      const filas = document.querySelectorAll(".fichas tbody tr"), menu = document.querySelector(".nav").getBoundingClientRect().height;
      window.scrollTo({ top: filas[filas.length - 1].getBoundingClientRect().top + scrollY - menu - 60, behavior: "instant" });
      await new Promise((r) => setTimeout(r, 300));
      const th = document.querySelector(".fichas thead th"), r = th.getBoundingClientRect();
      return { titulos: Math.round(r.top), menu: Math.round(menu), encima: th.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2)) };
    });
    assert.deepEqual([titulos, encima], [menu, true], ruta);

    /* Al volver con Mayús+Tab, el enlace enfocado no queda debajo de los títulos. */
    await p.evaluar(() => { const enlaces = document.querySelectorAll(".fichas tbody a"); enlaces[enlaces.length - 1].focus({ preventScroll: true }); });
    for (let i = 0; i < 7; i++) {
      for (const type of ["keyDown", "keyUp"]) await p.cdp("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
      const tapado = await p.evaluar(async () => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const a = document.activeElement;
        return a.closest(".fichas tbody") && a.getBoundingClientRect().top < document.querySelector(".fichas thead th").getBoundingClientRect().bottom && a.innerText;
      });
      assert.ok(!tapado, `${ruta}: los títulos tapan «${tapado}»`);
    }
    await p.cerrar();
  }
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

test("una gráfica que se esconde por un momento conserva su ancho", { skip: omitir }, async () => {
  const p = await abrir("datos", "/precios/serie?producto=1&mercado=1");
  const [antes, despues] = await p.evaluar(async () => {
    const ancho = () => Number(document.querySelector(".serie-chart svg").getAttribute("width")), caja = document.querySelector(".serie-chart").parentElement, antes = ancho();
    caja.style.display = "none";
    await new Promise((listo) => setTimeout(listo, 200));
    return [antes, ancho()];
  });
  assert.ok(antes > 500);
  assert.equal(despues, antes);
  await p.cerrar();
});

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
  await pulsar(p, ".secciones a", "Insumos");
  await conDireccion(p, "/precios/insumos");
  const filas = () => p.evaluar(() => [...document.querySelectorAll(".fichas tbody tr")].map((f) => f.innerText.replace(/\s+/g, " ")));
  assert.match(await texto(p, ".precios-resumen"), /^3 insumos con precio en el último año\. El dato más reciente es de noviembre de 2026\./);
  assert.equal((await filas())[0], "Urea sintética Fertilizante bulto por 50 kilogramos $128.000 hasta $134.000 nov 2026 2");
  assert.match(await texto(p, "main"), /sin descontar la inflación/);
  await revisar(p, "insumos");

  await elegir(p, "#in-depto", "Tolima");
  await escribir(p, "#in-buscar", "sintetica");
  await conDireccion(p, "/precios/insumos?buscar=sintetica&departamento=73");
  assert.deepEqual(await filas(), ["Urea sintética Fertilizante bulto por 50 kilogramos $134.000 nov 2026 ▲ Subió 9,8 %"]);
  assert.equal(await p.evaluar(() => document.querySelector(".descarga").getAttribute("href")), "/api/insumos?buscar=sintetica&departamento=73&formato=csv");

  await pulsar(p, ".enlace-serie", "Urea sintética");
  assert.equal(await texto(p, "h1"), "Urea sintética");
  assert.match((await texto(p, ".precio-hoy")).replace(/\s+/g, " "),
    /^\$134\.000 Promedio de 8 precios en Tolima, noviembre de 2026 En un año ▲ Subió 9,8 % desde noviembre de 2025$/);
  await p.evaluar(() => document.querySelector("[role=slider]").focus());
  await p.tecla("Home");
  assert.equal(await p.evaluar(() => document.querySelector("[role=slider]").getAttribute("aria-valuetext")), "enero de 2024: $100.000");
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll(".movimientos li")].map((l) => l.innerText.replace(/\s+/g, " "))),
    ["Quindío noviembre de 2026 $128.000 $6.000 menos que aquí", "Valle del Cauca septiembre de 2026 $140.000"], "dos meses distintos no se comparan");
  await pulsar(p, ".movimientos a", "Quindío");
  assert.match(await texto(p, "main"), /Solo hay un precio: no alcanza para dibujar la gráfica/);
  await revisar(p, "un insumo con un solo precio");
  assert.equal(await p.evaluar(() => document.title), "Urea sintética en Quindío · Alpa");
  await elegir(p, "#is-depto", "Antioquia");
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
    ["Presentación", "No aplica"], ["Precio", "$60.000"], ["Mes", "sep 2026"], ["Departamentos ese mes", "1"],
  ]);
  await p.cerrar();
});

test("un insumo pide elegir departamento, y un enlace equivocado lo dice", { skip: omitir }, async () => {
  const lista = await fetch(`${web.datos.url}/api/insumos`).then((r) => r.json());
  const id = lista.filas.find((f) => f.insumo.nombre.startsWith("Fumigadora")).insumo.id;
  const p = await abrir("datos", `/precios/insumos/serie?insumo=${id}`, { ancho: 375, alto: 812 });
  assert.match(await texto(p, "main"), /Hay precios de 1 departamento\. Elige uno para ver su historia\./);
  assert.equal(await p.evaluar(() => document.querySelector(".precio-chart")), null, "sin departamento no se elige uno por la persona");
  await elegir(p, "#is-depto", "Valle del Cauca");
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
  const { fechas: [, antes] } = await fetch(`${web.datos.url}/api/precios/informe`).then((r) => r.json());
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
  await elegir(p, "#inf-fecha", fechaDe(antes));
  await conDireccion(p, `/precios?vista=informe&fecha=${antes}&periodo=semana`);
  assert.equal((await porConfirmar())[1], 10, "otro informe empieza por los más inusuales");
  assert.equal(await p.evaluar(() => document.activeElement.id), "inf-fecha", "al cambiar de fecha, el foco sigue en la lista");
  await pulsar(p, ".movimientos a", "Papa parda");
  assert.equal(await texto(p, "h1"), "Papa parda en Central sintética");

  /* Mirar el informe no borra lo que se estaba buscando. */
  await p.ir(`${web.datos.url}/precios?buscar=papa&departamento=73`);
  await pulsar(p, "[role=tab]", "Informe del día");
  await pulsar(p, ".chip", "En una semana");
  await elegir(p, "#inf-fecha", fechaDe(antes));
  await conDireccion(p, `/precios?buscar=papa&departamento=73&vista=informe&fecha=${antes}&periodo=semana`);
  await pulsar(p, "[role=tab]", "Buscar precios");
  await conDireccion(p, "/precios?buscar=papa&departamento=73");
  await p.cerrar();
});

test("de un día sin informe se dice esa fecha, también mientras llega el que se acaba de elegir", { skip: omitir }, async () => {
  const { fechas } = await fetch(`${web.datos.url}/api/precios/informe`).then((r) => r.json());
  for (const fecha of fechas.slice(0, 2)) {
    const p = await abrir("datos", "/precios?vista=informe&fecha=2020-01-01");
    await p.evaluar(() => {
      const original = window.fetch;
      window.fetch = async (...pedido) => { await new Promise((r) => setTimeout(r, 600)); return original(...pedido); };
      window.titulos = new Set();
      const mirar = () => { window.titulos.add(document.querySelector(".informe-head h2")?.innerText); requestAnimationFrame(mirar); };
      mirar();
    });
    await elegir(p, "#inf-fecha", fechaDe(fecha));
    await p.evaluar(async () => { for (let i = 0; i < 100 && window.titulos.size < 2; i++) await new Promise((r) => setTimeout(r, 50)); });
    assert.deepEqual(await p.evaluar(() => [...window.titulos]), ["No hay un informe del 1 de enero de 2020", `Informe del ${corriente(fechaDe(fecha))}`]);
    await p.cerrar();
  }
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
  await p.evaluar(() => window.scrollTo({ top: 900, behavior: "instant" }));
  await pulsar(p, ".nav-hamburger");
  const lugar = await p.evaluar(() => scrollY);
  assert.ok(lugar > 400, "el menú se abre lejos del comienzo");
  const abierto = () => p.evaluar(() => document.querySelector(".nav-hamburger").ariaExpanded);
  assert.equal(await abierto(), "true");
  await p.tecla("Tab");
  await p.tecla("Escape");
  await p.evaluar(() => new Promise((listo) => setTimeout(listo, 50)));     // el foco vuelve cuando el diálogo ya se quitó
  assert.deepEqual([await abierto(), await p.evaluar(() => document.activeElement.classList.contains("nav-hamburger"))], ["false", true]);
  assert.equal(await p.evaluar(() => scrollY), lugar, "la página se queda donde se estaba leyendo");
  await p.cerrar();
});

test("en el menú y en el pie, el enlace de la página en que ya se está sube al comienzo", { skip: omitir }, async () => {
  for (const [ruta, ancho, enlace, nombre] of [["/prediccion?municipio=73268&cultivo=1&anio=2026", 1280, "header .nav-link", "Predicción"], ["/metodologia", 1280, "header .nav-link", "Cómo funciona"],
    ["/prediccion?municipio=73268&cultivo=1&anio=2026", 390, ".nav-mobile a", "Predicción"], ["/", 390, "header .brand", "Alpa"], ["/precios?grupo=Frutas", 390, "footer a", "Precios"]]) {
    const p = await abrir("datos", ruta, { ancho, alto: 700 });
    assert.ok(await p.evaluar(() => { window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }); return scrollY; }) > 100, ruta);
    if (enlace.startsWith(".nav-mobile")) await pulsar(p, ".nav-hamburger");
    await pulsar(p, enlace, nombre);
    await conDireccion(p, ruta.split("?")[0]);
    assert.equal(await p.evaluar(() => scrollY), 0, `${nombre} en ${enlace} a ${ancho} px`);
    await p.cerrar();
  }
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
  /* Aunque empiece como una que sí existe. */
  const p = await abrir("datos", "/precios/no-existe");
  assert.equal(await texto(p, "main h1"), "No encontramos esta página");
  await revisar(p, "404 dentro de Precios");
  await p.cerrar();
});

test("el menú marca la página en que se está, también en las que cuelgan de ella, y ninguna si no existe", { skip: omitir }, async () => {
  for (const [ruta, marcadas] of [["/", []], ["/precios", ["Precios"]], ["/precios/insumos", ["Precios"]], ["/precios/serie?producto=1&mercado=1", ["Precios"]],
    ["/metodologia", ["Cómo funciona"]], ["/precios/no-existe", []]]) {
    const p = await abrir("datos", ruta);
    assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll("header .nav-link[aria-current=page]")].map((a) => a.textContent)), marcadas, ruta);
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
    fuente("ONI", "Índice El Niño (ONI)", "mensual", "atrasada", "2026-08-31", "1991-01 a 2026-08"), fuente("CNA-2014", "Censo", "unica", null, "2014-12-31", "2014"),
  ] } };
  const q = await abrir("datos", "/datos?vista=actualizacion", { respuestas });
  assert.match(await texto(q, "[role=tabpanel]:not([hidden])"), /^1 fuente está atrasada: Índice El Niño \(ONI\)\./);
  const filas = await q.evaluar(() => [...document.querySelectorAll(".fichas tbody tr")].map((f) => f.innerText.replace(/\s+/g, " ")));
  assert.deepEqual(filas, [
    "Índice El Niño (ONI) Entidad ago 2026 Cada mes 30 dic 2026 Atrasada", "Cosechas Entidad 2025 Cada año 30 dic 2026 Al día",
    "Censo Entidad 2014 No se repite 30 dic 2026 No aplica", "Mapas de suelo Entidad Mapas vigentes Sin fecha fija 30 dic 2026 No aplica",
  ]);
  await revisar(q, "una fuente atrasada");
  await q.cerrar();
});

test("Inicio muestra lo que más cambió de precio y, sin precios, no deja un hueco", { skip: omitir }, async () => {
  const p = await abrir("datos", "/");
  assert.match(await texto(p, ".precios-semana"), /que reportaron el \d+ de \w+ de \d{4} y cuánto cambió en una semana\. No es el que recibe quien produce[\s\S]*Papa parda[\s\S]*25 %[\s\S]*Tomate chonto[\s\S]*4 %/);
  await p.cerrar();
  for (const caso of ["vacia", "caida"]) {
    const q = await abrir(caso, "/");
    assert.equal(await texto(q, ".precios-semana"), null, caso);
    await q.cerrar();
  }
});

/* Respuesta fija: las pruebas de la API cambian la lluvia de esta misma base mientras corren. */
const MAPA = (() => {
  const punto = (id, municipio, lon, lat, spi_3, nivel) => ({ id, municipio, departamento: DEPARTAMENTOS[id.slice(0, 2)], lon, lat, spi_3, nivel });
  const pronostico = (id, municipio, cultivos, bajan, suben) => ({ id, municipio, departamento: DEPARTAMENTOS[id.slice(0, 2)], lat: 4, lon: -74, cambio: 0, cultivos, bajan, suben, tendencia: "estable" });
  return {
    fromDB: true, anio: 2026, resumen: { sube: 0, estable: 3, baja: 0, total: 3 },
    puntos: [pronostico("73001", "Uno", 2, 0, 0), pronostico("73002", "Dos Ríos", 9, 2, 1), pronostico("66003", "Dos Quebradas", 1, 0, 1)],
    sequia: { anio: 2026, mes: 11, resumen: { extrema: 2, sequia: 1, normal: 1, lluvia: 0, total: 4 },
      puntos: [punto("88001", "San Andrés", -81.71, 12.58, -2.2, "extrema"), punto("88564", "Providencia", -81.37, 13.35, -2.24, "extrema"),
        punto("73002", "Dos Ríos", -74, 5, -1, "sequia"), punto("66003", "Dos Quebradas", -75, 6, 0, "normal")] },
  };
})();

/* Lo que se cosecha: un departamento con productos y otro sin ellos. */
const COSECHAS = (() => {
  const producto = (nombre, area_ha, toneladas, municipios, lugar_area, lugar_toneladas) => ({ id: lugar_area, nombre, area_ha, toneladas, municipios, con_pronostico: municipios, lugar_area, lugar_toneladas });
  return { fromDB: true, anio: 2025, departamentos: [
    { id: "73", nombre: "Tolima", area_ha: 300_000, toneladas: 900_000, cultivos: 59, municipios: 47, principales: [
      producto("Arroz", 96_000, 700_000, 23, 1, 1), producto("Café", 82_000, 60_000, 38, 2, 6), producto("Maíz", 35_000, 90_000, 42, 3, 4), producto("Plátano", 26_000, 110_000, 40, 4, 3),
      producto("Aguacate", 17_000, 80_000, 27, 5, 5), producto("Cacao", 13_000, 6_000, 35, 6, 7), producto("Yuca", 900, 300_000, 20, 7, 2)] },
    { id: "88", nombre: "San Andrés y Providencia", area_ha: 0, toneladas: 0, cultivos: 0, municipios: 0, principales: [] },
  ] };
})();
const INICIO = { "/api/mapa": MAPA, "/api/departamentos": COSECHAS };
/* Cómo quedó el mapa 3D cuando terminó de cargar: «listo» o por qué no se ve. */
const estadoDelMapa = (p) => p.evaluar(async () => {
  const mapa = document.querySelector(".mapa3d");
  for (let i = 0; i < 300 && mapa.dataset.estado === "cargando"; i++) await new Promise((listo) => setTimeout(listo, 100));
  return mapa.dataset.estado;
});

test("el mapa de Inicio abre en sequía, con su mes, y el pronóstico dice dónde bajan cultivos", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: INICIO });
  assert.match(await texto(p, PANEL), /^Sequía en noviembre de 2026[\s\S]*no un pronóstico[\s\S]*Moderada o severa\s+1[\s\S]*3 municipios de 4 están en sequía/);
  const nombre = () => p.evaluar(() => document.querySelector("#mapa").getAttribute("aria-label"));
  assert.match(await nombre(), /^Mapa en relieve de Colombia con la lluvia de 4 municipios en noviembre de 2026/);
  const marcas = () => p.evaluar((panel) => [...document.querySelectorAll(`${panel} .stack-legend i`)]
    .map((i) => [i.offsetWidth <= 12 && i.offsetHeight <= 12, getComputedStyle(i).backgroundColor !== "rgba(0, 0, 0, 0)"]), PANEL);
  assert.deepEqual(await marcas(), Array(4).fill([true, true]), "las marcas de la leyenda son pequeñas y tienen color");
  const pestanas = () => p.evaluar(() => document.querySelector(".hero-panel .tabs").getBoundingClientRect().top + window.scrollY);
  const lugar = await pestanas();
  await tocar(p, "[role=tab]", "Pronóstico");
  assert.equal(await pestanas(), lugar, "al cambiar de pestaña, las pestañas no se mueven");
  assert.deepEqual(await marcas(), Array(3).fill([true, true]));
  assert.match(await texto(p, PANEL), /^Pronóstico de cosecha 2026[\s\S]*Algún cultivo baja\s+1[\s\S]*Sin cambios claros\s+1[\s\S]*En 1 municipio de 3 bajaría al menos un cultivo/);
  assert.match(await nombre(), /3 municipios: en 1 bajaría/);
  await revisar(p, "Inicio con el pronóstico");
  await p.cerrar();
  const v = await abrir("vacia", "/");
  assert.match(await texto(v, PANEL), /Todavía no hay datos de lluvia/);
  await v.cerrar();
  const c = await abrir("caida", "/");
  assert.match(await texto(c, PANEL), /No pudimos cargar los datos de los municipios/);
  await c.cerrar();
});

test("elegir un departamento muestra lo que más se cosecha, queda en la dirección y «atrás» vuelve al país", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 1440, alto: 900, respuestas: INICIO });
  const productos = () => p.evaluar(() => [...document.querySelectorAll(".producto")].filter((e) => e.checkVisibility()).map((e) => e.innerText.replace(/\s+/g, " ")));
  await elegir(p, "#elegir-departamento", "Tolima");
  await conDireccion(p, "/?departamento=73");
  assert.deepEqual([await texto(p, "h1"), await elegida(p, "#elegir-departamento")], ["Tolima", "Tolima"]);
  const pestana = () => p.evaluar(() => document.title);
  assert.equal(await pestana(), "Tolima · Alpa", "la pestaña del navegador también dice cuál es");
  assert.match(await texto(p, ".portada-texto"), /300\.000 hectáreas cosechadas en 2025, de 59 cultivos en 47 municipios/);
  assert.match((await productos()).join(" | "), /^Arroz 96\.000 ha .*\| Café 82\.000 ha .*\| Maíz .*\| Plátano .*\| Aguacate .*\| Cacao 13\.000 ha/);
  assert.match(await p.evaluar(() => document.querySelector("#mapa").getAttribute("aria-label")), /^Mapa en relieve de Tolima/);
  await revisar(p, "Inicio con un departamento");
  await p.evaluar(() => [...document.querySelectorAll(".productos-orden label")].find((e) => e.innerText.includes("toneladas")).click());
  await p.reposo();
  assert.match((await productos()).join(" | "), /^Arroz 700\.000 t .*\| Yuca 300\.000 t/, "por toneladas manda otro producto");

  await elegir(p, "#elegir-departamento", "San Andrés");
  await conDireccion(p, "/?departamento=88");
  assert.match(await texto(p, ".portada-texto"), /La EVA de 2025 no trae cosechas de San Andrés y Providencia/);
  assert.deepEqual(await productos(), []);
  await p.evaluar(() => history.back());
  await conDireccion(p, "/?departamento=73");
  await tocar(p, ".volver-pais");
  await conDireccion(p, "/");
  assert.match(await texto(p, "h1"), /^Qué esperar/);
  assert.match(await pestana(), /^Alpa/);
  await elegir(p, "#elegir-departamento", "Tolima");
  await conDireccion(p, "/?departamento=73");
  await tocar(p, "a.brand");
  await conDireccion(p, "/");
  assert.match(await texto(p, "h1"), /^Qué esperar/, "el logo lleva a Inicio, con todo el país");
  assert.equal(await elegida(p, "#elegir-departamento"), "Elige un departamento");
  await p.cerrar();

  /* Un enlace directo: desde el primer cuadro se ve el departamento, nunca la portada del país. */
  const q = await navegador.abrirPagina({ ancho: 1440, alto: 900 });
  await q.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.vistos = new Set();
    const mirar = () => { for (const h of document.querySelectorAll("h1")) if (h.checkVisibility({ visibilityProperty: true })) window.vistos.add(h.innerText); requestAnimationFrame(mirar); };
    requestAnimationFrame(mirar);` });
  await q.ir(`${web.datos.url}/?departamento=73`);
  assert.deepEqual(await q.evaluar(() => [...window.vistos]), ["Tolima"]);
  await q.cerrar();
  const c = await abrir("caida", "/?departamento=73");
  assert.equal(await texto(c, "h1"), "Tolima");
  assert.match(await texto(c, ".portada-texto"), /No pudimos cargar lo que se cosecha[\s\S]*Reintentar/, "sin base se sabe qué se eligió y qué falta");
  assert.deepEqual(await c.evaluar(() => [...document.querySelectorAll("[data-hueco] img")].map((i) => i.getAttribute("src"))), ["/mapa3d/portadas/73.webp"]);
  await revisar(c, "Tolima, con la base caída");
  await c.cerrar();
});

test("en el teléfono, lo que se eligió se lee aunque la página estuviera bajada", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 390, alto: 844, respuestas: INICIO, movimientoReducido: true });
  const seVe = (selector) => p.evaluar((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= document.querySelector(".nav").offsetHeight && r.bottom <= innerHeight; }, selector);
  await p.evaluar(() => window.scrollTo(0, 420));
  await elegir(p, "#elegir-departamento", "Tolima");
  await conDireccion(p, "/?departamento=73");
  assert.ok(await seVe("h1"));
  await p.evaluar(() => window.scrollTo(0, 420));
  await tocar(p, "#elegir-departamento");
  await p.cdp("Input.insertText", { text: "dos rios" });
  await p.reposo();
  await tocar(p, "[role=option]", "Dos Ríos");
  await conDireccion(p, "/?municipio=73002");
  assert.ok(await seVe(".municipio-elegido"), "también cómo está el municipio");
  await p.cerrar();
});

test("el mapa se dibuja en 3D: el cursor dice el departamento, un toque lo abre y Escape vuelve al país", { skip: omitir }, async () => {
  const con3d = await abrirNavegador({ con3d: true });
  try {
    const p = await abrir("datos", "/", { ancho: 1440, alto: 900, respuestas: INICIO, movimientoReducido: true, desde: con3d });
    assert.equal(await estadoDelMapa(p), "listo");
    /* El Tolima queda cerca del centro del país: se busca con el cursor, como haría cualquiera. */
    const pais = await p.evaluar(() => { const r = document.querySelector("[data-hueco=pais]").getBoundingClientRect(); return { x: r.x, y: r.y, ancho: r.width, alto: r.height }; });
    const lugar = { type: "mouseMoved", x: 0, y: 0 };
    let rotulo = null;
    for (let fila = 0.44; fila < 0.64 && !rotulo?.startsWith("Tolima"); fila += 0.04) for (let col = 0.24; col < 0.48 && !rotulo?.startsWith("Tolima"); col += 0.03) {
      Object.assign(lugar, { x: pais.x + pais.ancho * col, y: pais.y + pais.alto * fila });
      await p.cdp("Input.dispatchMouseEvent", lugar);
      await new Promise((listo) => setTimeout(listo, 60));
      rotulo = await texto(p, ".rotulo");
    }
    assert.match(rotulo ?? "", /^Tolima\s+Arroz, Café y Maíz$/);
    for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { ...lugar, type, button: "right", clickCount: 1 });
    await conDireccion(p, "/");
    for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { ...lugar, type, button: "left", clickCount: 1 });
    await conDireccion(p, "/?departamento=73");
    assert.equal(await texto(p, "h1"), "Tolima");
    await revisar(p, "Inicio en 3D con un departamento");
    await p.tecla("Escape");
    await conDireccion(p, "/");
    /* Si la persona cambia «reducir movimiento» con la página abierta, el mapa se arma de nuevo. */
    await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await tocar(p, "[role=tab]", "Pronóstico");
    assert.equal(await estadoDelMapa(p), "listo");
    await revisar(p, "Inicio en 3D al cambiar el movimiento");
  } finally {
    await con3d.cerrar();
  }
});

test("por más que se gire el mapa, el rótulo del municipio no tapa los productos, y la brújula lo deja como estaba", { skip: omitir }, async () => {
  const con3d = await abrirNavegador({ con3d: true });
  /* En el borde oriental del Tolima, junto a los productos de la derecha. */
  const puntos = MAPA.sequia.puntos.map((m) => (m.id === "73002" ? { ...m, lon: -74.5, lat: 4.05 } : m));
  try {
    const p = await abrir("datos", "/?municipio=73002", { ancho: 1280, alto: 800, respuestas: { ...INICIO, "/api/mapa": { ...MAPA, sequia: { ...MAPA.sequia, puntos } } }, movimientoReducido: true, desde: con3d });
    assert.equal(await estadoDelMapa(p), "listo");
    const mirar = async () => {
      await new Promise((listo) => setTimeout(listo, 500));
      return p.evaluar(() => {
        const caja = (e) => { const { left, right, top, bottom } = e.getBoundingClientRect(); return [left, top + scrollY, right, bottom + scrollY].map(Math.round); };
        const r = caja(document.querySelector(".rotulo"));
        const tapados = [...document.querySelectorAll(".producto, .portada-texto, .mandos")].filter((e) => { const c = caja(e); return r[0] < c[2] && c[0] < r[2] && r[1] < c[3] && c[1] < r[3]; });
        return { rotulo: r, texto: document.querySelector(".rotulo").innerText, tapados: tapados.map((e) => e.innerText), aguja: parseFloat(document.querySelector(".mandos button span").style.rotate) };
      });
    };
    const inicio = await mirar();
    assert.match(inicio.texto, /^Dos Ríos, Tolima/);
    assert.deepEqual(inicio.tapados, []);
    for (let i = 0; i < 7; i++) {
      await tocar(p, ".mandos button[aria-label='Girar a la derecha']");
      const vuelta = await mirar();
      assert.deepEqual(vuelta.tapados, [], `con ${i + 1} giros`);
      assert.notEqual(vuelta.aguja, inicio.aguja, "la aguja gira con el mapa");
    }
    await tocar(p, ".mandos button[aria-label='Dejar el mapa como al comienzo']");
    assert.deepEqual(await mirar(), inicio);
    await tocar(p, ".mandos button[aria-label='Girar a la derecha']");
    await elegir(p, "#elegir-departamento", "San Andrés");
    await conDireccion(p, "/?departamento=88");
    await new Promise((listo) => setTimeout(listo, 500));
    assert.equal(await p.evaluar(() => parseFloat(document.querySelector(".mandos button span").style.rotate)), inicio.aguja, "otro departamento se ve de frente, también con menos movimiento");
  } finally {
    await con3d.cerrar();
  }
});

test("un enlace de Inicio a un lugar que no existe lo dice y deja elegir", { skip: omitir }, async () => {
  for (const [ruta, queda, aviso, titulo] of [
    ["/?departamento=00", "/", "un departamento", /^Qué esperar/], ["/?departamento=constructor", "/", "un departamento", /^Qué esperar/],
    ["/?municipio=abc", "/", "un municipio", /^Qué esperar/], ["/?municipio=73999", "/?departamento=73", "un municipio", /^Tolima$/],
  ]) {
    const p = await abrir("datos", ruta, { respuestas: INICIO });
    await conDireccion(p, queda);
    assert.equal(await texto(p, ".portada [role=alert]"), `El enlace no corresponde a ${aviso} con datos. Elige uno en la lista.`, ruta);
    assert.match(await texto(p, "h1"), titulo);
    await revisar(p, ruta);
    await elegir(p, "#elegir-departamento", "San Andrés");
    await conDireccion(p, "/?departamento=88");
    assert.equal(await texto(p, ".portada [role=alert]"), null, "al elegir, el aviso se va");
    await p.cerrar();
  }
});

test("Bogotá se nombra una sola vez, en la pestaña y para quien oye la página", { skip: omitir }, async () => {
  const bogota = { id: "11001", municipio: "Bogotá, D.C.", departamento: DEPARTAMENTOS["11"], lon: -74.1, lat: 4.6, spi_3: 0.1, nivel: "normal" };
  const respuestas = { ...INICIO, "/api/mapa": { ...MAPA, sequia: { ...MAPA.sequia, puntos: [...MAPA.sequia.puntos, bogota] } } };
  for (const ruta of ["/?municipio=11001", "/?departamento=11"]) {
    const p = await abrir("datos", ruta, { respuestas });
    assert.equal(await p.evaluar(() => document.title), "Bogotá, D.C. · Alpa", ruta);
    assert.match(await p.evaluar(() => document.querySelector(".portada .solo-lector[role=status]").textContent), /^Bogotá, D\.C\. (?!.*Bogotá)/, ruta);      // «D.C.. » también falla
    await p.cerrar();
  }
  /* No tiene pronósticos, y la EVA podría no traer cosechas suyas: esas frases acaban en su nombre. */
  const p = await abrir("datos", "/?departamento=11", { respuestas });
  assert.match(await texto(p, ".portada"), /no trae cosechas de Bogotá, D\.C\.(?!\.)/);
  await pulsar(p, "[role=tab]", "Pronóstico");
  assert.match(await texto(p, ".portada"), /No hay pronósticos para Bogotá, D\.C\.(?!\.)/);
  await p.cerrar();
});

test("si no llega la imagen del mapa, no queda el signo de imagen rota", { skip: omitir }, async () => {
  const p = await navegador.abrirPagina({ ancho: 1280, alto: 800 });
  await p.cdp("Network.setBlockedURLs", { urls: ["*/mapa3d/portadas/*"] });
  await p.ir(`${web.datos.url}/`);
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll("[data-hueco] img")].map((i) => i.checkVisibility())), [false]);
  await p.cerrar();
});

test("las listas desplegables se usan con el teclado, buscan sin tildes y se cierran con Escape", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: INICIO });
  const abierta = () => p.evaluar(() => document.querySelector("#elegir-departamento").getAttribute("aria-expanded"));
  const visibles = () => p.evaluar(() => [...document.querySelectorAll("[role=option]")].filter((e) => e.checkVisibility()).map((e) => e.innerText.replace(/\s+/g, " ")));
  await p.evaluar(() => document.querySelector("#elegir-departamento").focus());
  await p.tecla("ArrowDown");
  await p.reposo();
  assert.equal(await abierta(), "true");
  const nombres = (await visibles()).map((o) => Object.values(DEPARTAMENTOS).find((n) => o === n || o.startsWith(`${n} `)));
  assert.deepEqual(nombres, POR_NOMBRE.map(([, nombre]) => nombre), "todos, por orden alfabético");
  await p.cdp("Input.insertText", { text: "san andres" });
  await p.reposo();
  assert.deepEqual(await visibles(), ["San Andrés y Providencia Sin cosechas en la EVA", "San Andrés San Andrés y Providencia"], "también encuentra municipios");
  await p.tecla("Escape");
  await p.reposo();
  assert.deepEqual([await abierta(), await p.evaluar(() => document.activeElement.id)], ["false", "elegir-departamento"]);
  await p.tecla("ArrowDown");
  await p.reposo();
  await p.cdp("Input.insertText", { text: "tolima" });
  await p.reposo();
  await p.tecla("Enter");
  await conDireccion(p, "/?departamento=73");
  assert.equal(await abierta(), "false");
  await p.tecla("ArrowDown");
  await p.reposo();
  await p.tecla("Escape");
  await p.reposo();
  await conDireccion(p, "/?departamento=73");
  assert.equal(await abierta(), "false", "con la lista abierta, Escape cierra la lista y no el departamento");
  const lado = () => p.evaluar(() => document.querySelector(".selector-lista").dataset.side);
  await p.tecla("ArrowDown");
  await p.reposo();
  const antes = await lado();
  await p.cdp("Input.insertText", { text: "san" });
  await p.reposo();
  assert.deepEqual([await lado(), await elegida(p, "#elegir-departamento")], [antes, "Tolima"], "al escribir, la lista no salta de lado y el botón sigue diciendo lo elegido");
  await p.tecla("Escape");
  await p.reposo();
  await p.tecla("Escape");
  await conDireccion(p, "/");
  await p.tecla("ArrowDown");
  await p.reposo();
  await p.cdp("Input.insertText", { text: "santander" });
  await p.reposo();
  assert.deepEqual((await visibles()).map((o) => o.replace(/ Sin cosechas.*/, "")), ["Santander", "Norte de Santander"], "primero el que se llama así");
  await p.tecla("Enter");
  await conDireccion(p, "/?departamento=68");
  await p.cdp("Runtime.evaluate", { expression: axe.source });
  await tocar(p, "#elegir-departamento");
  assert.deepEqual(await accesibilidad(p), [], "la lista abierta");
  await p.evaluar(mirarTablas);
  assert.deepEqual(await p.evaluar(() => window.pistas()), [], "la pista cabe también con un departamento elegido, que deja el botón más angosto");
  await p.cerrar();
});

test("al escribir, la lista vuelve a empezar: lo que se elige con Enter está a la vista", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: INICIO });
  await tocar(p, "#elegir-departamento");
  const lugar = () => p.evaluar(() => {
    const lista = document.querySelector(".selector-opciones"), caja = lista.getBoundingClientRect(), primera = lista.querySelector("[role=option]").getBoundingClientRect();
    return { bajada: Math.round(lista.scrollTop), sobran: lista.scrollHeight - lista.clientHeight, seVe: primera.top >= caja.top && primera.bottom <= caja.bottom };
  });
  await p.evaluar(() => { const lista = document.querySelector(".selector-opciones"); lista.scrollTop = lista.scrollHeight; });
  assert.ok((await lugar()).bajada > 100);
  await p.cdp("Input.insertText", { text: "a" });
  await p.reposo();
  const { bajada, sobran, seVe } = await lugar();
  assert.ok(sobran > 100, "quedan más opciones de las que caben");
  assert.deepEqual([bajada, seVe], [0, true]);
  await p.cerrar();
});

test("el buscador de Inicio dice cómo está cada municipio, queda en la dirección y nunca deja a la vista otro", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: INICIO });
  const buscar = async (nombre) => { await tocar(p, "#elegir-departamento"); await p.cdp("Input.insertText", { text: nombre }); await p.reposo(); };
  const respuesta = () => texto(p, ".municipio-elegido p");
  const opciones = () => p.evaluar(() => [...document.querySelectorAll("[role=option]")].filter((e) => e.checkVisibility()).map((e) => e.innerText.replace(/\s+/g, " ")));
  await buscar("dos");
  assert.deepEqual(await opciones(), ["Dos Quebradas Risaralda", "Dos Ríos Tolima"]);
  await tocar(p, "[role=option]", "Dos Ríos");
  await conDireccion(p, "/?municipio=73002");
  assert.match(await respuesta(), /^Dos Ríos\s+Sequía moderada o severa \(SPI-3 de −1,00\)\. En 2026, de sus 9 cultivos, 2 bajarían y 1 subiría más de 3\s%\./);
  await buscar("dos");
  await tocar(p, "[role=option]", "Dos Quebradas");
  assert.match(await texto(p, PANEL), /Ningún municipio está en sequía\.$/);
  await buscar("providencia");
  await tocar(p, "[role=option]", "Providencia\n");
  assert.match(await respuesta(), /^Providencia\s+Sequía extrema \(SPI-3 de −2,24\)\. No tiene pronóstico de cosecha/);
  for (const anterior of ["66003", "73002"]) { await p.evaluar(() => history.back()); await conDireccion(p, `/?municipio=${anterior}`); }
  assert.deepEqual([await elegida(p, "#elegir-departamento"), (await respuesta()).split("\n")[0]], ["Dos Ríos", "Dos Ríos"], "«atrás» vuelve al anterior");
  await buscar("zzz");
  /* Base UI agrega a veces un carácter invisible para que el lector de pantalla lo repita. */
  assert.equal((await texto(p, ".selector-vacio")).replaceAll("\u2060", ""), "No hay un departamento ni un municipio con ese nombre.");
  await p.tecla("Escape");
  await p.evaluar(() => document.querySelector(".municipio-elegido button").focus());
  await p.tecla("Enter");
  await conDireccion(p, "/?departamento=73");
  assert.equal(await respuesta(), null);
  await p.evaluar(() => history.back());
  await conDireccion(p, "/?municipio=73002");
  assert.match(await respuesta(), /^Dos Ríos/, "«atrás» devuelve el municipio que se quitó");
  await p.evaluar(() => history.forward());
  await conDireccion(p, "/?departamento=73");
  await p.evaluar(() => document.querySelector(".volver-pais").focus());
  await p.tecla("Enter");
  await conDireccion(p, "/");
  assert.equal(await p.evaluar(() => document.activeElement.id), "elegir-departamento", "el foco no se pierde con lo que se quitó");
  await p.cerrar();
});

test("en el teléfono, la lista abierta no tapa el menú", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 390, alto: 844, respuestas: INICIO });
  await tocar(p, "#elegir-departamento");
  const [lista, menu] = await p.evaluar(() => [document.querySelector(".selector-lista").getBoundingClientRect().top, document.querySelector(".nav").getBoundingClientRect().bottom]);
  assert.ok(lista >= menu, `la lista empieza en ${lista} y el menú termina en ${menu}`);
  await p.cerrar();
});

test("si el equipo no dibuja en 3D, lo dice y no ofrece girar el mapa", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 1440, alto: 900, respuestas: INICIO });
  assert.equal(await estadoDelMapa(p), "sin-3d");
  await p.reposo();
  assert.match(await texto(p, ".mapa3d-fallo"), /no puede dibujar el mapa en 3D/);
  const sobra = () => p.evaluar(() => [...document.querySelectorAll(".mandos button, .solo-3d")].filter((e) => e.checkVisibility()).map((e) => e.innerText || e.ariaLabel));
  assert.deepEqual(await sobra(), []);
  assert.match(await texto(p, ".mandos"), /^Altura exagerada 15 veces\. Cómo se hizo/);
  await p.cerrar();
});

test("en la portada nada invisible tapa el mapa, todo lo que se pulsa responde y nada se sale", { skip: omitir }, async () => {
  for (const [ancho, alto] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 600], [1024, 768], [820, 1180], [390, 844]]) {
    for (const ruta of ["/", "/?municipio=73002"]) {
      const p = await abrir("datos", ruta, { ancho, alto, respuestas: INICIO });
      const { arriba, sordos, fuera, alLado, encima } = await p.evaluar((hueco) => {
        const c = document.querySelector(`[data-hueco=${hueco}]`).getBoundingClientRect(), h = document.querySelector(".portada h1").getBoundingClientRect();
        const letras = document.createRange();
        letras.selectNodeContents(document.querySelector(".portada h1"));
        const recibe = (e) => { const r = e.getClientRects()[0], x = r.x + r.width / 2, y = r.y + r.height / 2; return y < 0 || y > innerHeight - 1 || e.contains(document.elementFromPoint(x, y)); };
        return { sordos: [...document.querySelectorAll(".portada :is(a, button, label)")].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !recibe(e)).map((e) => e.innerText || e.ariaLabel),
          arriba: document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)?.id, alLado: c.top < h.bottom,
          encima: c.top < h.bottom && Math.max(...[...letras.getClientRects()].map((r) => r.right)) > c.left,
          fuera: [...document.querySelectorAll(".portada :is(h1, h2, p, a, button, label, .producto)")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.innerText) };
      }, ruta === "/" ? "pais" : "departamento");
      assert.deepEqual([arriba, sordos, fuera, alLado, encima], ["mapa", [], [], ancho > 1000, false], `${ruta} a ${ancho} px`);
      await p.cerrar();
    }
  }
});

test("en una pantalla baja la portada cabe entera, con las pestañas a la vista y sin que nada se pise", { skip: omitir }, async () => {
  for (const [ancho, alto] of [[1366, 641], [1280, 720], [1024, 690], [1133, 660], [1024, 768], [1180, 820], [1536, 730], [1366, 768], [1920, 940]]) {
    for (const ruta of ["/", "/?departamento=73", "/?municipio=73002"]) {
      const p = await abrir("datos", ruta, { ancho, alto, respuestas: INICIO, movimientoReducido: true });
      const { mide, pestanas, pisan } = await p.evaluar(() => {
        const caja = (e) => e.getBoundingClientRect();
        const piezas = [".depto-nombre, .portada h1", ".portada-texto p", ".elegir", ".municipio-elegido", ".hero-panel .tabs", ".hero-panel .panel[data-state=active]", ".mandos", ".productos-orden", ".producto"]
          .flatMap((s) => [...document.querySelectorAll(s)]).filter((e) => e.checkVisibility({ visibilityProperty: true }));
        const junta = (a, b) => { const x = caja(a), y = caja(b); return Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1; };
        const pisan = piezas.flatMap((a, i) => piezas.slice(i + 1).filter((b) => !a.contains(b) && !b.contains(a) && junta(a, b)).map((b) => `${a.className || a.tagName} y ${b.className || b.tagName}`));
        return { mide: Math.round(caja(document.querySelector(".portada")).bottom), pestanas: caja(document.querySelector(".hero-panel .tabs")).bottom <= innerHeight, pisan };
      });
      assert.ok(mide <= alto && pestanas, `${ruta} a ${ancho} × ${alto}: la portada llega a ${mide}`);
      assert.deepEqual(pisan, [], `${ruta} a ${ancho} × ${alto}`);
      await p.cerrar();
    }
  }
});

test("el título y su texto no caen sobre la foto, tampoco en una tableta", { skip: omitir }, async () => {
  for (const ancho of [641, 768, 900, 920, 1024, 1180, 1366]) {
    for (const ruta of ["/prioridades", "/prediccion", "/precios", "/precios/insumos", "/asistente"]) {
      const p = await abrir("datos", ruta, { ancho, alto: 900 });
      const entra = await p.evaluar(() => {
        const foto = document.querySelector(".cabeza > img").getBoundingClientRect(), texto = document.createRange();
        texto.selectNodeContents(document.querySelector(".cabeza > div"));
        return (Math.max(...[...texto.getClientRects()].map((r) => r.right)) - foto.left) / foto.width;
      });
      assert.ok(entra < 0.25, `${ruta} a ${ancho} px: el texto llega al ${Math.round(100 * entra)} % de la foto, donde ya se ve`);
      await p.cerrar();
    }
  }
});

test("ningún dibujo tapa el texto de su ficha ni el de la cabecera", { skip: omitir }, async () => {
  for (const ancho of [375, 700, 820, 1024, 1100, 1280, 1440]) {
    for (const ruta of ["/", "/precios/insumos/serie?insumo=1", "/precios/serie?producto=1&mercado=1"]) {
      const p = await abrir("datos", ruta, { ancho, alto: 900 });
      const tapados = await p.evaluar(async () => {
        const DIBUJOS = ".ficha-objeto, .cosecha img, .dispersas i, .cabeza-objeto", mal = [];
        /* El dibujo no llena su recuadro: se le quita un décimo por lado. */
        const visible = (e) => { const r = e.getBoundingClientRect(), x = r.width / 10, y = r.height / 10; return { left: r.left + x, right: r.right - x, top: r.top + y, bottom: r.bottom - y }; };
        const renglones = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()]; };
        for (const ficha of new Set([...document.querySelectorAll(DIBUJOS)].map((e) => e.closest(".ficha, .cabeza")))) {
          for (const block of ficha.matches(".cabeza") ? ["center"] : ["start", "center", "end"]) {
            ficha.scrollIntoView({ block, behavior: "instant" });
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const dibujos = [...ficha.querySelectorAll(DIBUJOS)].map(visible), f = ficha.getBoundingClientRect();
            for (const e of ficha.querySelectorAll("h1, h2, h3, p, strong, small, a")) {
              if (e.closest(".dispersas") || !e.checkVisibility()) continue;
              if (renglones(e).some((c) => dibujos.some((d) => d.left < c.right && c.left < d.right && d.top < c.bottom && c.top < d.bottom))) mal.push(e.innerText.slice(0, 40));
            }
            if (ficha.matches(".ficha") && dibujos.some((d) => d.left < f.left || d.right > f.right)) mal.push(`se sale de ${ficha.className}`);
          }
        }
        return [...new Set(mal)];
      });
      assert.deepEqual(tapados, [], `${ruta} a ${ancho} px`);
      await p.cerrar();
    }
  }
});

test("en un teléfono de 320 px no se corta el texto de Inicio", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 320, alto: 640 });
  const cortados = await p.evaluar(() => [...document.querySelectorAll(":is(.problema, .confianza, .precios-semana, .usos, .para-quien) :is(h2, h3, p, strong, small, dt, dd, em, b)")]
    .filter((e) => e.getBoundingClientRect().right > innerWidth).map((e) => e.innerText));
  assert.deepEqual(cortados, []);
  await p.cerrar();
});

test("las cifras del rango no se pisan ni se salen, aunque el rango sea muy angosto o muy ancho", { skip: omitir }, async () => {
  const real = await fetch(`${web.datos.url}/api/prediccion`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id_municipio: "73268", id_cultivo: 1, anio: 2026 }),
  }).then((r) => r.json());
  for (const [low, yhat, high] of [[4.36, 5.09, 6.35], [5.08, 5.09, 5.1], [0, 0.4, 60], [0, 0, 0]]) for (const ancho of [390, 1024, 1440]) {
    const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho, alto: 900, respuestas: { "/api/prediccion": { ...real, low, yhat, high } } });
    const { caja, cifras } = await p.evaluar(async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const lados = (e) => { const { left, right, top, bottom } = e.getBoundingClientRect(); return [left, right, top, bottom]; };
      return { caja: lados(document.querySelector(".ci-block")), cifras: [...document.querySelectorAll(".ci-block .rango b")].map(lados) };
    });
    const donde = `${low} a ${high} en ${ancho} px`;
    assert.equal(cifras.length, 3, donde);
    for (const [i, [izq, der, arr, aba]] of cifras.entries()) {
      assert.ok(izq >= caja[0] - 1 && der <= caja[1] + 1, `${donde}: una cifra se sale`);
      for (const [x0, x1, y0, y1] of cifras.slice(i + 1)) assert.ok(der <= x0 || x1 <= izq || aba <= y0 || y1 <= arr, `${donde}: dos cifras se pisan`);
    }
    await p.cerrar();
  }
});

test("en Inicio solo se mueve sola la portada, que tiene botón de pausa", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { ancho: 1280, alto: 900 });
  const solas = () => p.evaluar(() => document.getAnimations().filter((a) => a.playState === "running" && a.timeline instanceof DocumentTimeline && a.effect.getComputedTiming().iterations === Infinity)
    .map((a) => (a.effect.target.closest(".portada") ? "portada" : a.effect.target.className)));
  for (const lugar of [".problema", ".fuentes", ".usos", ".pie"]) {
    await p.evaluar((s) => document.querySelector(s).scrollIntoView({ block: "center", behavior: "instant" }), lugar);
    await p.reposo();
    assert.deepEqual((await solas()).filter((a) => a !== "portada"), [], lugar);
  }
  /* Los nombres de las fuentes pasan con la página. */
  const cinta = () => p.evaluar(() => document.querySelector(".fuentes-cinta > div").getBoundingClientRect().left);
  await p.evaluar(() => document.querySelector(".fuentes-cinta").scrollIntoView({ block: "end", behavior: "instant" }));
  await p.reposo();
  const antes = await cinta();
  await p.evaluar(() => document.querySelector(".fuentes-cinta").scrollIntoView({ block: "start", behavior: "instant" }));
  await p.reposo();
  assert.ok(await cinta() < antes, "la cinta avanza al bajar");
  await p.cerrar();
});

test("con menos movimiento, Inicio no sigue la página ni descarga los cuadros que no se ven", { skip: omitir }, async () => {
  const p = await abrir("datos", "/", { respuestas: INICIO, movimientoReducido: true });
  const cuadros = await p.evaluar(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    return performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((r) => /\/(vuelo|vuelo-alto|mazorca)\//.test(r));
  });
  assert.ok(cuadros.every((r) => r.endsWith("/000.webp")), cuadros.join());
  assert.deepEqual(await p.evaluar(() => [...document.querySelectorAll(".mandos button")].map((b) => b.ariaLabel)),
    ["Girar a la izquierda", "Girar a la derecha", "Dejar el mapa como al comienzo"], "sin balanceo no hay nada que pausar");
  const visibles = await p.evaluar(() => [...document.querySelectorAll(".vuelo-paradas li, .pasos li p")].map((e) => getComputedStyle(e).opacity));
  assert.deepEqual(visibles, Array(6).fill("1"), "todo se lee sin moverse");
  await p.cerrar();
});

test("la mazorca cabe en su lugar y no tapa el texto ni el botón, con movimiento o sin él", { skip: omitir }, async () => {
  for (const movimientoReducido of [true, false]) for (const ancho of [1440, 1024, 390]) {
    const p = await abrir("datos", "/", { ancho, alto: 900, movimientoReducido });
    const { fuera, tapados } = await p.evaluar(async () => {
      const ficha = document.querySelector(".precios-intro"), caja = (e) => e.getBoundingClientRect();
      ficha.scrollIntoView({ block: "center", behavior: "instant" });
      await new Promise((r) => setTimeout(r, 1200));
      /* Dónde se ve la mazorca: lo que no es transparente de la imagen o del lienzo que esté a la vista. */
      const visible = (e) => {
        const lienzo = Object.assign(document.createElement("canvas"), { width: 80, height: 120 }), pluma = lienzo.getContext("2d"), r = caja(e);
        pluma.drawImage(e, 0, 0, 80, 120);
        const { data } = pluma.getImageData(0, 0, 80, 120), xs = [], ys = [];
        for (let i = 3; i < data.length; i += 4) if (data[i] > 40) { xs.push((i >> 2) % 80); ys.push(Math.floor((i >> 2) / 80)); }
        return xs.length && { left: r.left + (r.width * Math.min(...xs)) / 80, right: r.left + (r.width * (Math.max(...xs) + 1)) / 80, top: r.top + (r.height * ys[0]) / 120, bottom: r.top + (r.height * (ys.at(-1) + 1)) / 120 };
      };
      const f = caja(ficha), dibujos = [...ficha.querySelectorAll(".mazorca :is(img, canvas)")].map(visible).filter(Boolean);
      const renglones = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()]; };
      return { fuera: !dibujos.length || dibujos.some((m) => m.left < f.left || m.right > f.right || m.top < f.top || m.bottom > f.bottom),
        tapados: [...ficha.querySelectorAll("h2, p, a")].filter((e) => renglones(e).some((c) => dibujos.some((m) => m.left < c.right && c.left < m.right && m.top < c.bottom && c.top < m.bottom))).map((e) => e.innerText) };
    });
    assert.deepEqual([fuera, tapados], [false, []], `a ${ancho} px${movimientoReducido ? ", con menos movimiento" : ""}`);
    await p.cerrar();
  }
});

test("cada departamento del cierre de Inicio abre en la portada, aunque se venga de abajo", { skip: omitir }, async () => {
  for (const medidas of [{ ancho: 1440, alto: 900 }, { ancho: 390, alto: 844 }]) {
    const p = await abrir("datos", "/", medidas);
    const piezas = await p.evaluar(async () => {
      document.querySelector(".coleccion").scrollIntoView({ block: "center", behavior: "instant" });
      const enlaces = [...document.querySelectorAll(".coleccion a")];
      const cargan = await Promise.all(enlaces.map(async (a) => (await fetch(a.querySelector("img").src)).ok));
      return enlaces.map((a, i) => [a.getAttribute("href").split("=")[1], a.innerText.trim(), cargan[i]]);
    });
    assert.deepEqual(piezas, POR_NOMBRE.map(([id, nombre]) => [id, nombre, true]));
    await tocar(p, ".coleccion a", "Arauca");
    await conDireccion(p, "/?departamento=81");
    await p.evaluar(async () => { for (let i = 0; i < 100 && (scrollY > 0 || document.querySelector("h1").innerText !== "Arauca"); i++) await new Promise((r) => setTimeout(r, 50)); });
    assert.deepEqual(await p.evaluar(() => [document.querySelector("h1").innerText, scrollY, document.activeElement.id]), ["Arauca", 0, "elegir-departamento"], `a ${medidas.ancho} px`);
    await revisar(p, `departamento desde el cierre a ${medidas.ancho} px`);
    await p.cerrar();
  }
});

test("la ficha del asistente dice «pronto» mientras no pueda responder", { skip: omitir }, async () => {
  const resumen = await fetch(`${web.datos.url}/api/resumen`).then((r) => r.json());
  for (const asistente of [true, false]) {
    const p = await abrir("datos", "/", { respuestas: { "/api/resumen": { ...resumen, asistente } } });
    assert.match(await texto(p, ".uso[href='/asistente'], .usos a[href='/asistente']"), asistente ? /El asistente responde solo con los datos de Alpa\.$/ : /Pronto: el asistente responderá solo con los datos de Alpa\.$/);
    await p.cerrar();
  }
});

test("en el teléfono los filtros se guardan en un botón, que dice cuántos y cuáles hay, y otro lleva a lo que queda", { skip: omitir }, async () => {
  const campos = (p) => p.evaluar(() => [...document.querySelectorAll(".prior-filtros :is(input, .selector-boton)")].filter((e) => e.checkVisibility()).map((e) => e.id));
  const boton = (p) => p.evaluar(() => { const b = document.querySelector(".filtrar"); return b.checkVisibility() ? [b.innerText.trim(), b.ariaExpanded] : null; });
  for (const [ruta, lista, opcion, siempre] of [["/prioridades", "#p-depto", "Tolima", []], ["/precios", "#pr-depto", "Tolima", ["pr-buscar"]]]) {
    const ancho = await abrir("datos", ruta, { ancho: 1280 });
    assert.equal(await boton(ancho), null, `${ruta}: en el computador todo está a la vista`);
    const todos = await campos(ancho);
    assert.ok(todos.length >= 4, todos.join());
    await ancho.cerrar();
    const p = await abrir("datos", ruta, { ancho: 390, alto: 844, movimientoReducido: true });
    assert.deepEqual([await boton(p), await campos(p)], [["Filtrar", "false"], siempre], ruta);
    await tocar(p, ".filtrar");
    assert.deepEqual([await boton(p), await campos(p)], [["Filtrar", "true"], todos], ruta);
    await elegir(p, lista, opcion);
    await conDireccion(p, `${ruta}?departamento=73`);
    assert.deepEqual(await boton(p), ["Filtrar (1)", "true"], ruta);
    await revisar(p, `${ruta} con los filtros abiertos`);
    assert.match(await texto(p, ".filtros-ver"), /^Ver \d+ (pronósticos?|precios?)$/);
    await tocar(p, ".filtros-ver");
    assert.deepEqual([await boton(p), await texto(p, ".filtros-puestos"), await campos(p)], [["Filtrar (1)", "false"], "Tolima", siempre], `${ruta}: cerrado dice cuántos y cuáles hay`);
    const [foco, arriba, menu] = await p.evaluar(() => [document.activeElement.id, document.querySelector("#resultados").getBoundingClientRect().top, document.querySelector(".nav").getBoundingClientRect().bottom]);
    assert.ok(foco === "resultados" && arriba >= menu && arriba < 300, `${ruta}: lo que queda empieza en ${arriba} y el foco está en «${foco}»`);
    await p.cerrar();
  }
});

test("con el teclado se llega al pronóstico del final del vuelo y se ve", { skip: omitir }, async () => {
  const p = await abrir("datos", "/");
  const { opacidad, dentro, base } = await p.evaluar(async () => {
    const enlace = document.querySelector(".vuelo-paradas a");
    enlace.focus();
    await new Promise((r) => setTimeout(r, 1200));
    const { top, bottom } = enlace.getBoundingClientRect();
    return { opacidad: getComputedStyle(enlace.closest("li")).opacity, dentro: top >= 0 && bottom <= innerHeight, base: [...document.querySelectorAll("canvas[data-listo]")].map((c) => getComputedStyle(c.previousElementSibling).visibility) };
  });
  assert.deepEqual([opacidad, dentro], ["1", true]);
  assert.ok(base.length && base.every((v) => v === "hidden"), "con el lienzo dibujado, debajo no queda el primer cuadro");
  await p.cerrar();
});

test("si una página falla, lo dice en español y deja volver a intentar", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prioridades", { respuestas: { "/api/prioridades?limite=20": { fromDB: true, conteo: {}, filas: [{}] } } });
  assert.match(await texto(p, "main"), /^Esta página no se pudo mostrar[\s\S]*Volver a intentar\s+Ir al inicio$/);
  await p.evaluar(() => { window.deAntes = true; });
  await pulsar(p, "main button", "Volver a intentar");
  assert.equal(await p.evaluar(() => window.deAntes ?? null), null, "se vuelve a cargar entera");
  await p.cerrar();
});

test("en el teléfono acostado, los botones del mapa van en una fila y su nota, justo debajo", { skip: omitir }, async () => {
  const con3d = await abrirNavegador({ con3d: true });
  try {
    for (const [ancho, alto] of [[844, 390], [667, 375], [932, 430]]) {
      const p = await abrir("datos", "/", { ancho, alto, respuestas: INICIO, movimientoReducido: true, desde: con3d });
      assert.equal(await estadoDelMapa(p), "listo");
      await p.reposo();
      const [alta, separa] = await p.evaluar(() => {
        const [botones, nota] = ["[role=group]", ":not([role=group])"].map((s) => document.querySelector(`.mandos > ${s}`).getBoundingClientRect());
        return [Math.round(botones.height), Math.round(nota.top - botones.bottom)];
      });
      assert.ok(alta <= 56 && separa >= 0 && separa <= 24, `a ${ancho} × ${alto}: los botones miden ${alta} px y la nota está a ${separa}`);
      await p.cerrar();
    }
  } finally {
    await con3d.cerrar();
  }
});

test("al bajar, el menú ya no deja ver el título cuando pasa por detrás", { skip: omitir }, async () => {
  for (const [ancho, alto] of [[1366, 768], [1366, 641], [390, 844]]) {
    const p = await abrir("datos", "/precios/insumos", { ancho, alto });
    const opaco = await p.evaluar(async () => {
      const titulo = document.querySelector("h1"), letras = titulo.getBoundingClientRect().top + 0.2 * parseFloat(getComputedStyle(titulo).fontSize);
      window.scrollTo({ top: letras - document.querySelector(".nav .logo, .nav a").getBoundingClientRect().bottom, behavior: "instant" });
      await new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo)));
      return Number(getComputedStyle(document.querySelector(".nav"), "::before").opacity);
    });
    assert.ok(opaco > 0.9, `a ${ancho} × ${alto}, el fondo del menú va en ${opaco}`);
    await p.cerrar();
  }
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
    const estado = () => p.evaluar(() => [document.querySelector(".video").controls, document.activeElement.className, document.querySelector(".video-marco button")?.innerText.replace(/\s+/g, " ") ?? null]);
    assert.deepEqual((await estado()).filter((_, i) => i !== 1), [false, "Ver el video 3 minutos"], "antes de empezar hay un solo botón");
    await p.evaluar(() => { HTMLMediaElement.prototype.play = async () => {}; });
    await tocar(p, ".video-marco button");
    assert.deepEqual(await estado(), [true, "video", null], "al empezar salen los controles y el foco queda en el video");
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
  const p = await abrir("datos", "/prediccion", { respuestas: { "/api/prediccion": real }, movimientoReducido: true });     // sin que la cifra cuente
  await pulsar(p, "form button[type=submit]");
  const vista = await texto(p, "main");
  assert.match(vista, /5,09\s*t\/ha[\s\S]*El rango estimado va de 4,36 a 6,35 t\/ha/);
  assert.doesNotMatch(vista, /6,4/, "6,3465 no puede acabar en 6,4 por redondearlo dos veces");
  await p.cerrar();
});

test("el índice de «Cómo funciona» lleva a cada parte y abre el glosario", { skip: omitir }, async () => {
  const p = await abrir("datos", "/metodologia");
  const partes = await p.evaluar(() => [...document.querySelectorAll(".indice a")].map((a) => a.getAttribute("href")));
  assert.ok(partes.length >= 5);
  for (const parte of partes) {
    await tocar(p, `.indice a[href='${parte}']`);
    const { arriba, indice, alto, abierto, marcada } = await p.evaluar((id) => {
      const e = document.querySelector(id);
      return { arriba: e.getBoundingClientRect().top, indice: document.querySelector(".indice").getBoundingClientRect().bottom, alto: innerHeight, abierto: !e.matches("details") || e.open,
        marcada: document.querySelector(".indice [aria-current]")?.getAttribute("href") };
    }, parte);
    assert.ok(arriba >= indice && arriba < alto / 2 && abierto, `${parte} queda a ${arriba} px y el índice llega a ${indice}`);
    assert.equal(marcada, parte, "el índice acompaña y marca en qué parte va");
  }
  for (const ancho of [1280, 390]) {
    const q = await abrir("datos", "/metodologia", { ancho, alto: 800 });
    const tapado = await q.evaluar(async () => {
      const mal = new Set(), pie = document.querySelector("main").getBoundingClientRect().bottom;      // al llegar al pie, el índice se va con la página
      for (let y = 0; y < pie - innerHeight; y += 60) {
        window.scrollTo({ top: y, behavior: "instant" });
        const fila = document.querySelector(".indice > div"), r = fila.getBoundingClientRect(), e = document.elementFromPoint(r.left + 40, r.top + r.height / 2);
        if (!fila.contains(e)) mal.add(`${e?.tagName}.${e?.className}`);
      }
      return [...mal];
    });
    assert.deepEqual(tapado, [], `nada tapa el índice al bajar, a ${ancho} px`);
    await q.cerrar();
  }
  for (const movimientoReducido of [false, true]) {
    const q = await abrir("datos", "/metodologia", { ancho: 390, alto: 800, movimientoReducido });
    assert.deepEqual(await q.evaluar(async () => {
      const original = Element.prototype.scrollTo, modos = new Set();
      Element.prototype.scrollTo = function (donde) { if (this.closest(".indice")) modos.add(donde.behavior); return original.call(this, donde); };
      document.querySelector("#fuentes").scrollIntoView({ behavior: "instant" });
      for (let i = 0; i < 40 && !modos.size; i++) await new Promise((listo) => setTimeout(listo, 50));
      return [...modos];
    }), [movimientoReducido ? "instant" : "smooth"], "la fila del índice se corre de golpe si se pide menos movimiento");
    await q.cerrar();
  }
  await p.cerrar();
});

test("la precisión es la del año que se muestra y, si el modelo no gana, la página lo dice", { skip: omitir }, async () => {
  const error = (n, mae, rmse, r2 = 0.95) => ({ n, mae, rmse, r2, error_relativo_mediano: 0.01 });
  const metricas = {
    validacion: "Año 2025, pronosticado sin conocerlo", anios_datos: [2019, 2025], cobertura_rango_90: 0.968, cifras_repetidas: 0.56,
    modelo: error(200, 0.762, 3.215),
    referencias: { modelo_mismas_filas: error(200, 0.762, 3.215), anio_anterior: error(200, 0.743, 3.608), mediana_historica: error(200, 1.632, 4.994) },
    actualizadas: { modelo: { ...error(88, 1.669, 4.828), error_relativo_mediano: 0.111 }, anio_anterior: error(88, 1.691, 5.444), mediana_historica: error(88, 2.189, 5.653), cobertura_rango_90: 0.927 },
    a_dos_anios: { modelo: error(180, 1.332, 4.258, 0.93), anio_anterior: error(180, 1.242, 4.661), mediana_historica: error(180, 1.701, 5.102), cobertura_rango_90: 0.943 },
  };
  const fila = (horizonte, anio, cobertura_actualizadas) => ({ horizonte, anio, n: 200, cobertura: 0.95, cobertura_actualizadas });
  metricas.cobertura_por_anio = [fila(1, 2024, 0.83), fila(1, 2025, 0.927), fila(2, 2025, 0.886)];
  const activo = (anio_proximo) => ({
    ...INICIO,
    "/api/modelo": { fromDB: true, version: { id: 9, fecha: "2026-12-30" }, metricas, anios: [2026, 2027].map((anio) => ({ anio, escenarios: ["Neutral"] })), anio_oficial: 2025, anio_proximo, enso: null, modelo_alertas: null },
  });
  const UNO = /no le gana a repetir la última cifra \(0,76 frente a 0,74 t\/ha\), pero reduce los errores grandes/, DOS = /no le gana a repetir la última cifra \(1,33 frente a 1,24 t\/ha\), pero reduce los errores grandes/;
  for (const [ruta, zona, proximo, estan, faltan] of [
    ["/metodologia", "#precision", 2027, [UNO, /El 56\s% de los rendimientos de 2025 es idéntico al anterior/, /96,8 %/, /A dos años, como el pronóstico de 2027, fueron el 94,3 %/, /el error medio pasa de 0,76 a 1,33 t\/ha/,
      /2025, a dos años\s+95 %\s+88,6 %/, /no es una prueba completamente ciega\. La primera será la EVA de 2026/, /En 2024 el rango acertó menos: contuvo el 83\s% de las cifras que cambiaron/], []],
    ["/datos", "[role=tabpanel]:not([hidden])", 2026, [UNO, /El 56\s% de los rendimientos/, /96,8 %/, /solo con los años anteriores/], [/dos años/]],
    ["/datos", "[role=tabpanel]:not([hidden])", 2027, [DOS, /94,3 %/, /lo que se sabía dos años antes[\s\S]*El de 2027 va con esa misma anticipación/], [/96,8/, /0,76/]],
    ["/", ".confianza", 2026, [UNO, /92,7/, /se desvió menos del 11,1\s%/], [/dos años/, /88,6/]],
    ["/", ".confianza", 2027, [DOS, /88,6/, /El pronóstico de 2027 se hizo con cosechas hasta 2025/, /A un año fue el 92,7\s%/], [/0,76/, /11,1/]],
  ]) {
    const p = await abrir("datos", ruta, { respuestas: activo(proximo) });
    await p.evaluar((z) => document.querySelector(z).scrollIntoView({ behavior: "instant" }), zona);
    await p.reposo();
    const leido = await texto(p, zona), nombre = `${ruta} con ${proximo}`;
    for (const e of estan) assert.match(leido, e, nombre);
    for (const e of faltan) assert.doesNotMatch(leido, e, nombre);
    await revisar(p, nombre);
    await p.cerrar();
  }

  /* El error de cada cultivo solo se midió a un año: el pronóstico que va a dos lo dice. */
  const { respuesta } = JSON.parse(readFileSync(path.join(RAIZ_WEB, "../docs/alpa/ejemplos/prediccion-disponible.json"), "utf8"));
  for (const [anio, aDos, anio_oficial] of [[2026, false, 2025], [2027, true, 2025], [2027, true, 2026]]) {
    const modelo = { ...activo(2027)["/api/modelo"], anio_oficial }, sinEntrenar = anio_oficial === 2026;      // la EVA de 2026 puede cargarse antes de volver a entrenar
    const ultimo_real = sinEntrenar ? { anio: 2026, valor: 6 } : respuesta.ultimo_real;
    const p = await abrir("datos", "/prediccion", { respuestas: { "/api/modelo": modelo, "/api/prediccion": { ...respuesta, anio, ultimo_real } } });
    await pulsar(p, "form button[type=submit]");
    const resultado = await texto(p, ".result-filled");
    assert.equal(/6,00 t\/ha en 2026, que el modelo no usó: se entrenó con cosechas hasta 2025\./.test(resultado), sinEntrenar, "por qué no usó la de 2026");
    assert.doesNotMatch(resultado, /error de reporte/);
    const leido = await texto(p, ".metrics-3");
    assert.match(leido, /Error típico en \S+ a un año, cuando la cifra cambió/);
    assert.equal(/El pronóstico de 2027 va a dos años, y ahí el modelo falló más\./.test(leido), aDos, String(anio));
    await p.cerrar();
  }
});

test("los precios mayoristas se buscan por producto o cultivo y empiezan con una lista corta", { skip: omitir }, async () => {
  const producto = (nombre, cultivo) => ({ producto: nombre, cultivo, promedio: 2000, minimo: 1500, maximo: 2500, centrales: 3 });
  const productos = [
    ...Array.from({ length: 18 }, (_, i) => producto(`Producto ${i + 1}`, null)), producto("Hartón verde", "Plátano"), producto("Papa criolla", "Papa"),
  ];
  const mayoristas = { periodo: "Noviembre de 2026", ciudades: ["Ibagué", "Neiva", "Pasto"], productos };
  /* Tres meses del índice: todavía no hay un año completo con el que comparar. */
  const indice = [1, 2, 3].map((mes) => ({ anio: 2021, mes, fertilizantes: 100 + mes, agroquimicos: 100 }));
  const corto = await abrir("datos", "/datos?vista=precios", { respuestas: { "/api/economia": { fromDB: true, indice, insumos: [], mayoristas } } });
  assert.deepEqual(await corto.evaluar(() => [...document.querySelectorAll(".kpi .l")].map((e) => e.innerText)), ["Índice de fertilizantes en marzo de 2021"]);
  await revisar(corto, "un índice sin ningún año completo");
  await corto.cerrar();
  const p = await abrir("datos", "/datos", { respuestas: { "/api/economia": { fromDB: true, indice: [], insumos: [], mayoristas } } });
  await pulsar(p, "[role=tab]", "Precios");
  const margenes = await p.evaluar(() => [...document.querySelectorAll("[aria-label='Tabla de precios mayoristas'] th:first-child, .buscador label")].map((e) => Math.round(e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft))));
  assert.equal(new Set(margenes).size, 1, `la tabla empieza donde empieza el texto: ${[...new Set(margenes)]}`);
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
  for (const ancho of [390, 360]) {
    const t = await abrir("datos", "/datos?vista=precios", { ancho, alto: 812, respuestas: { "/api/economia": { fromDB: true, indice, insumos: [], mayoristas } } });
    const sobra = await t.evaluar(() => { const caja = document.querySelector("[aria-label='Tabla de precios mayoristas']"); return caja.scrollWidth - caja.clientWidth; });
    assert.ok(sobra <= 0, `a ${ancho} px la tabla se sale ${sobra} px`);
    await t.cerrar();
  }
});

test("un enlace a una vista que no existe muestra el resumen y lo dice", { skip: omitir }, async () => {
  const p = await abrir("datos", "/datos?vista=noexiste");
  assert.match(await texto(p, "main [role=alert]"), /^El enlace pide una vista que no existe\. Este es el resumen\.$/);
  assert.equal(await p.evaluar(() => document.querySelector("[role=tab][aria-selected=true]").innerText.trim()), "Resumen");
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

test("la consulta mide lo mismo con el clima de hoy que sin él", { skip: omitir }, async () => {
  const actual = { temperatura_c: -12.4, humedad_pct: 100, precipitacion_mm: 112.4, viento_kmh: 109.3, es_de_dia: false };
  const p = await abrir("datos", "/prediccion", { ancho: 1366, alto: 900, respuestas: { "/api/clima/actual?*": { actual } } });
  const q = await abrir("datos", "/prediccion", { ancho: 1366, alto: 900 });
  assert.match(await texto(p, ".weather-now"), /en vivo[\s\S]*−?-?12,4 °C[\s\S]*100 %[\s\S]*112,4 mm[\s\S]*109,3 km\/h/);
  assert.match(await texto(q, ".weather-now"), /No está disponible[\s\S]*— °C/);
  const esTermometro = (pagina) => pagina.evaluar(() => document.querySelector(".weather-now > svg").innerHTML === document.querySelector(".weather-vals svg").innerHTML);
  assert.deepEqual([await esTermometro(p), await esTermometro(q)], [false, true], "el sol y la luna solo salen si se sabe si es de día");
  const medir = (pagina) => pagina.evaluar(() => { const c = document.querySelector(".weather-now"); return [document.querySelector("#consulta").offsetHeight, c.scrollWidth - c.clientWidth]; });
  for (const ancho of [320, 390, 768, 901, 1024, 1101, 1180, 1366]) {
    for (const pagina of [p, q]) { await pagina.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: 900, deviceScaleFactor: 1, mobile: ancho < 700 }); await pagina.reposo(); }
    const con = await medir(p), sin = await medir(q);
    assert.deepEqual([con, con[1]], [sin, 0], `a ${ancho} px`);
  }
  for (const pagina of [p, q]) await pagina.cerrar();
});

test("la consulta acompaña al pronóstico si cabe entera, y el menú nunca tapa lo que se enfoca en ella", { skip: omitir }, async () => {
  const clima = { "/api/clima/actual?*": { actual: { temperatura_c: 27.4, humedad_pct: 61, precipitacion_mm: 0.2, viento_kmh: 9.3, es_de_dia: true } } };
  for (const [ancho, alto, acompana] of [[1280, 585, false], [1366, 641, false], [920, 768, false], [920, 900, true], [1366, 768, true], [1440, 900, true]]) {
    const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho, alto, movimientoReducido: true, respuestas: clima });
    const { fija, entera, tapados } = await p.evaluar(async () => {
      const cuadros = () => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo)));
      const bajar = async () => { window.scrollTo({ top: 760, behavior: "instant" }); await cuadros(); };
      const seVe = (e) => { const r = e.getBoundingClientRect(); return r.top >= document.querySelector("header").getBoundingClientRect().bottom && r.bottom <= innerHeight; };
      const consulta = document.querySelector(".form-card"), tapados = [];
      await bajar();
      const entera = seVe(consulta), fija = getComputedStyle(consulta).position === "sticky";
      for (const campo of [...consulta.querySelectorAll("button, a, input")].filter((e) => e.checkVisibility() && e.tabIndex >= 0)) {
        await bajar();
        campo.focus();
        await cuadros();
        if (!seVe(campo)) tapados.push(campo.id || campo.innerText);
      }
      return { fija, entera, tapados };
    });
    assert.deepEqual([fija, entera, tapados], [acompana, acompana, []], `a ${ancho} × ${alto}`);
    await p.cerrar();
  }
});

test("la consulta empieza a la altura del resultado aunque no quepa en la ventana", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho: 1536, alto: 900, movimientoReducido: true });
  for (const [ancho, alto] of [[1536, 900], [1536, 730], [1366, 641], [1280, 585], [901, 700], [900, 700], [390, 844], [390, 664], [320, 568]]) {
    await p.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
    const corrida = await p.evaluar(async () => {
      for (let i = 0; i < 3; i++) await new Promise((listo) => requestAnimationFrame(listo));
      const arriba = (s) => document.querySelector(s).getBoundingClientRect().top;
      return [scrollY, Math.round(arriba("#consulta") - arriba(".predict-grid"))];
    });
    assert.deepEqual(corrida, [0, 0], `${ancho} × ${alto}`);
  }
  await p.cerrar();
});

test("la consulta no se va de la vista si crece mientras acompaña al pronóstico", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho: 1366, alto: 820, movimientoReducido: true });
  const ventana = (alto) => p.cdp("Emulation.setDeviceMetricsOverride", { width: 1366, height: alto, deviceScaleFactor: 1, mobile: false });
  const mirar = () => p.evaluar(async () => {
    for (let i = 0; i < 3; i++) await new Promise((listo) => requestAnimationFrame(listo));
    const consulta = document.querySelector("#consulta"), menu = document.querySelector("header").offsetHeight, { top, bottom, height } = consulta.getBoundingClientRect();
    return { justo: menu + Math.ceil(height) + 32, arriba: Math.round(top - menu), entra: bottom <= innerHeight - 15, campo: document.querySelector("#f-depto").getBoundingClientRect().top >= menu };
  });
  const bajar = () => p.evaluar(() => window.scrollTo({ top: 760, behavior: "instant" }));
  await ventana((await mirar()).justo);
  await bajar();
  const antes = await mirar();
  assert.deepEqual([antes.arriba, antes.entra], [16, true], "cabe justo");
  await p.evaluar(() => document.querySelector("#consulta .field-hint").append(" Un municipio de nombre más largo ocupa otro renglón.".repeat(2)));
  const despues = await mirar();
  assert.ok(despues.justo > antes.justo && despues.arriba < 16, "creció y subió");
  assert.deepEqual([despues.entra, despues.campo], [true, true], "se ve hasta el final y ningún campo queda detrás del menú");
  /* Si lo que cambia es la ventana, ya no cabe: vuelve a su sitio. */
  await ventana(antes.justo - 40);
  await bajar();
  assert.ok((await mirar()).arriba < 0, "no acompaña");
  await p.cerrar();
});

/* Con más de ocho cultivos la lista trae buscador. */
const conMuchosCultivos = async () => {
  const reales = await fetch(`${web.datos.url}/api/cultivos?muni=73268`).then((r) => r.json());
  return [reales, [...reales, ...Array.from({ length: 9 }, (_, i) => ({ ...reales[0], id: 900 + i, nombre: `Otro más ${i}` }))]];
};

test("en una ventana baja, o con el teclado abierto, la lista deja ver al menos tres opciones enteras", { skip: omitir }, async () => {
  const [, muchos] = await conMuchosCultivos();
  for (const [ancho, alto, queda] of [[740, 290], [667, 325], [740, 360], [360, 640, 256], [1280, 430], [1093, 496]]) {
    const p = await abrir("datos", "/prediccion", { ancho, alto, respuestas: { "/api/cultivos?muni=73268": muchos } }), dedo = ancho < 900;
    await tocar(p, "#f-cultivo", "", { dedo });
    if (queda) {       // al tocar el buscador sale el teclado, que se lleva buena parte del alto
      await tocar(p, ".selector-buscar input", "", { dedo: true });
      await p.cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: queda, deviceScaleFactor: 1, mobile: true });
      await p.reposo();
    }
    const enteras = await p.evaluar(() => {
      const caja = document.querySelector(".selector-opciones").getBoundingClientRect(), opciones = [...document.querySelectorAll("[role=option]")].map((e) => e.getBoundingClientRect());
      return opciones.filter((r) => r.height && r.top >= Math.max(0, caja.top) && r.bottom <= Math.min(innerHeight, caja.bottom)).length;
    });
    assert.ok(enteras >= 3, `a ${ancho} × ${queda ?? alto} se ven ${enteras}`);
    await p.cdp("Input.insertText", { text: "mas 7" });
    await p.reposo();
    await tocar(p, "[role=option]", "Otro más 7", { dedo });
    assert.equal(await elegida(p, "#f-cultivo"), "Otro más 7");
    await p.cerrar();
  }
});

test("en una ventana baja, un toque doble o un clic lento en una lista no elige nada ni mueve la página", { skip: omitir }, async () => {
  const [, muchos] = await conMuchosCultivos(), espera = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const [ruta, lista, ancho, alto, gesto] of [["/precios", "#pr-grupo", 740, 290, "toque doble"], ["/prediccion", "#f-cultivo", 740, 290, "toque doble"], ["/prediccion", "#f-cultivo", 360, 420, "toque doble"],
    ["/prediccion", "#f-cultivo", 1280, 430, "clic doble"], ["/prediccion", "#f-cultivo", 1093, 496, "clic lento"], ["/precios", "#pr-orden", 911, 413, "clic lento"]]) {
    const p = await abrir("datos", ruta, { ancho, alto, respuestas: { "/api/cultivos?muni=73268": muchos } });
    const punto = await p.evaluar((s) => {
      const boton = document.querySelector(s);
      boton.scrollIntoView({ block: "center", behavior: "instant" });
      const r = boton.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, lista);
    const estado = async () => [await elegida(p, lista), await p.evaluar(() => Math.round(scrollY))], antes = await estado(), dedo = gesto === "toque doble";
    if (dedo) await p.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    for (const clickCount of gesto === "clic lento" ? [1] : [1, 2]) {
      await (dedo ? p.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [punto] }) : p.cdp("Input.dispatchMouseEvent", { type: "mousePressed", ...punto, button: "left", clickCount }));
      await espera(gesto === "clic lento" ? 600 : 30);
      await (dedo ? p.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) : p.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...punto, button: "left", clickCount }));
      await espera(120);
    }
    await p.reposo();
    const abierta = await p.evaluar((s) => document.querySelector(s).ariaExpanded, lista);
    assert.deepEqual([abierta, ...(await estado())], [String(gesto !== "clic doble"), ...antes], `${gesto} en ${lista} a ${ancho} × ${alto}`);
    await p.cerrar();
  }
});

test("la tabla de una gráfica cabe en el teléfono y, si se corre, una sombra dice que hay cifras debajo de la primera columna", { skip: omitir }, async () => {
  const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho: 360, alto: 800 });
  const correr = (x) => p.evaluar(async (x) => {
    const tabla = [...document.querySelectorAll(".datos-tabla")].find((d) => d.checkVisibility()), caja = tabla.querySelector(".table-scroll"), primera = tabla.querySelector("tbody th");
    tabla.open = true;
    caja.scrollLeft = x;
    await new Promise((r) => setTimeout(r, 120));
    return { corrida: caja.scrollLeft > 0, fija: Math.round(primera.getBoundingClientRect().x - caja.getBoundingClientRect().x) === 0, sombra: getComputedStyle(primera, "::after").content !== "none" };
  }, x);
  assert.deepEqual(await correr(500), { corrida: false, fija: true, sombra: false }, "a 360 px cabe entera");
  await p.cdp("Emulation.setDeviceMetricsOverride", { width: 300, height: 800, deviceScaleFactor: 1, mobile: true });
  await p.reposo();
  assert.deepEqual(await correr(500), { corrida: true, fija: true, sombra: true });
  assert.deepEqual(await correr(0), { corrida: false, fija: true, sombra: false });
  await p.cerrar();
});

test("en el teléfono, de un pronóstico se pasa a otro cultivo sin volver al formulario", { skip: omitir }, async () => {
  /* Si al abrir la lista con el dedo el cursor cayera en su buscador, saldría el teclado. */
  const [reales, muchos] = await conMuchosCultivos();
  const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho: 390, alto: 844, respuestas: { "/api/cultivos?muni=73268": muchos } });
  await tocar(p, "#otro-cultivo", "", { dedo: true });
  const { abierta, buscador, escribiendo, opciones } = await p.evaluar(() => {
    const visibles = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility());
    return { abierta: document.querySelector("#otro-cultivo").getAttribute("aria-expanded"), buscador: visibles(".selector-buscar input").length, escribiendo: document.activeElement.tagName === "INPUT",
      opciones: visibles("[role=option]").map((e) => e.innerText) };
  });
  assert.deepEqual([abierta, buscador, escribiendo, opciones.includes("Maíz"), opciones.length], ["true", 1, false, false, muchos.length - 1]);

  /* La tarjeta no se mueve mientras llega el otro, y el aviso solo sale si tarda. */
  const otro = reales.find((c) => c.nombre !== "Maíz");
  await p.evaluar(() => {
    const original = window.fetch, arriba = () => Math.round(document.querySelector(".hoja").getBoundingClientRect().top + window.scrollY);
    const inicial = arriba();
    window.espera = [];
    window.fetch = async (url, ...resto) => {
      if (url !== "/api/prediccion" || window.espera.length) return original(url, ...resto);      // solo tarda la primera
      for (const ms of [300, 1200]) {
        await new Promise((r) => setTimeout(r, ms));
        window.espera.push([arriba() - inicial, document.querySelector(".hoja").matches("[data-vieja]"), document.querySelector(".result-aviso").checkVisibility({ visibilityProperty: true })]);
      }
      return original(url, ...resto);
    };
  });
  await tocar(p, "[role=option]", otro.nombre, { dedo: true });
  assert.deepEqual(await p.evaluar(async () => {
    for (let i = 0; i < 100 && window.espera.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
    return window.espera;
  }), [[0, true, false], [0, true, true]]);
  await p.reposo();
  await conDireccion(p, `/prediccion?municipio=73268&cultivo=${otro.id}&anio=2026`);
  const mirar = async () => [await texto(p, ".result-head h2"), await elegida(p, "#f-cultivo"), await texto(p, ".result-aviso"), await p.evaluar(() => document.activeElement.id)];
  assert.deepEqual(await mirar(), [otro.nombre, otro.nombre, null, "otro-cultivo"], "el formulario dice lo mismo y el foco sigue en la lista");
  await p.evaluar(() => history.back());
  await p.reposo();
  assert.deepEqual((await mirar()).slice(0, 3), ["Maíz", "Maíz", null], "«atrás» vuelve al anterior");
  /* Al girar una tableta el formulario queda al lado y la lista deja de estar: si estaba abierta, se cierra. */
  await tocar(p, "#otro-cultivo", "", { dedo: true });
  await p.cdp("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: true });
  await p.reposo();
  const seVeLaLista = () => p.evaluar(() => [...document.querySelectorAll("[role=option]")].some((e) => e.checkVisibility()));
  assert.equal(await seVeLaLista(), false);
  /* Las del formulario también se cierran al girar: en un teléfono acostado no quedaría sitio para verlas. Con el teclado, que solo quita alto, no. */
  for (const [width, height, queda] of [[390, 844, true], [390, 560, true], [844, 390, false]]) {
    await p.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await p.reposo();
    if (height === 844) await tocar(p, "#f-cultivo", "", { dedo: true });
    assert.equal(await seVeLaLista(), queda, `${width} × ${height}`);
  }
  await p.cerrar();
  const q = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho: 1366, alto: 900 });
  assert.equal(await q.evaluar(() => document.querySelector("#otro-cultivo").checkVisibility()), false, "al lado del formulario no hace falta");
  /* Si se cambia de cultivo y se vuelve al que estaba, el pronóstico deja de verse como viejo sin consultarlo otra vez. */
  await elegir(q, "#f-cultivo", otro.nombre);
  assert.match(await texto(q, ".result-aviso"), /^Cambiaste la consulta/);
  await elegir(q, "#f-cultivo", "Maíz");
  await conDireccion(q, "/prediccion?municipio=73268&cultivo=1&anio=2026");
  assert.deepEqual([await texto(q, ".result-aviso"), await q.evaluar(() => document.querySelectorAll("[data-vieja]").length)], [null, 0]);
  /* Y lo que ya se consultó deja de ser un cambio pendiente: «Predicción», en el menú, lleva al formulario sin resultado al primer clic. */
  await elegir(q, "#f-cultivo", otro.nombre);
  await pulsar(q, "form button[type=submit]");
  assert.equal(await texto(q, ".result-head h2"), otro.nombre);
  await pulsar(q, "header a", "Predicción");
  await conDireccion(q, "/prediccion");
  assert.equal(await q.evaluar(() => document.querySelectorAll(".hoja").length), 0);
  await q.cerrar();
});

test("cambiar de idea a mitad de una consulta no desordena la página", { skip: omitir }, async () => {
  const cultivos = await fetch(`${web.datos.url}/api/cultivos?muni=73268`).then((r) => r.json()), idDe = (nombre) => String(cultivos.find((c) => c.nombre === nombre).id);
  const direccion = (nombre) => `/prediccion?municipio=73268&cultivo=${idDe(nombre)}&anio=2026`;
  const p = await abrir("datos", direccion("Maíz"), { ancho: 390, alto: 844 });
  /* La red, a mano: qué cultivos se piden, cuál falla y si las respuestas se quedan en camino hasta soltarlas. */
  await p.evaluar(() => {
    const original = window.fetch;
    window.red = { pedidas: [], falla: null, enCamino: null };
    window.fetch = async (url, opciones, ...resto) => {
      if (url !== "/api/prediccion") return original(url, opciones, ...resto);
      const { id_cultivo } = JSON.parse(opciones.body);
      window.red.pedidas.push(id_cultivo);
      if (window.red.enCamino) await new Promise((llega) => window.red.enCamino.push(llega));
      if (id_cultivo === window.red.falla) throw new TypeError("sin red");
      return original(url, opciones, ...resto);
    };
  });
  const red = (cambios) => p.evaluar((c) => { Object.assign(window.red, c); }, cambios);
  const soltar = async () => { await p.evaluar(() => { const esperan = window.red.enCamino; window.red.enCamino = null; esperan.forEach((llega) => llega()); }); await p.reposo(); };
  /* Dónde queda la página cuando deja de moverse. */
  const lugar = () => p.evaluar(async () => {
    for (let antes = -1; antes !== scrollY;) { antes = scrollY; await new Promise((r) => setTimeout(r, 150)); }
    return scrollY;
  });
  const quedaEn = async (nombre, mensaje) => {
    await conDireccion(p, direccion(nombre));
    assert.deepEqual([await elegida(p, "#f-cultivo"), await texto(p, ".result-head h2"), await p.evaluar(() => document.querySelectorAll("[data-vieja]").length)], [nombre, nombre, 0], mensaje);
  };

  /* Tocar lo que ya estaba elegido no es un cambio. Elegir otro y volver tampoco pide nada ni mueve la página, que en el teléfono baja al
     llegar un resultado. */
  const entradas = await p.evaluar(() => history.length);
  await elegir(p, "#f-cultivo", "Maíz");
  assert.deepEqual([await p.evaluar(() => history.length), await texto(p, ".result-aviso")], [entradas, null]);
  await elegir(p, "#f-cultivo", "Arroz");
  const antes = await lugar();
  await elegir(p, "#f-cultivo", "Maíz");
  await quedaEn("Maíz", "se vuelve a lo que ya estaba");
  assert.deepEqual([await p.evaluar(() => window.red.pedidas), await lugar()], [[], antes]);

  /* Si lo nuevo falla y se vuelve al de antes, queda ese y no el que falló. */
  await red({ falla: idDe("Arroz") });
  await elegir(p, "#f-cultivo", "Arroz");
  await pulsar(p, "form button[type=submit]");
  assert.match(await texto(p, ".result-aviso"), /^No pudimos obtener el pronóstico/);
  await elegir(p, "#f-cultivo", "Maíz");
  await quedaEn("Maíz", "tras un fallo se vuelve al de antes");

  /* Se pide otro desde la tarjeta y, antes de que llegue, se cambia el formulario: la tarjeta no se vacía y el foco no salta a ella. */
  await red({ falla: null, enCamino: [] });
  await elegir(p, "#otro-cultivo", "Arroz");
  await elegir(p, "#f-cultivo", "Papaya");
  assert.deepEqual([await texto(p, ".result-head h2"), (await texto(p, ".result-aviso")).slice(0, 21)], ["Maíz", "Cambiaste la consulta"]);
  await pulsar(p, "form button[type=submit]");
  await soltar();
  await quedaEn("Papaya", "vale lo último que se pidió");
  assert.equal(await p.evaluar(() => document.activeElement.type), "submit");

  /* Con la lista de la tarjeta abierta se pulsa «atrás» y se elige otro antes de que llegue el anterior. */
  await elegir(p, "#otro-cultivo", "Maíz");
  await quedaEn("Maíz");
  await red({ enCamino: [] });
  await tocar(p, "#otro-cultivo");
  await p.evaluar(() => history.back());
  await conDireccion(p, direccion("Papaya"));
  await tocar(p, "[role=option]", "Arroz");
  await soltar();
  await quedaEn("Arroz", "la lista que quedó abierta sigue sirviendo");

  /* «Predicción», en el menú, lleva al formulario sin resultado al primer toque, pase lo que pase con la consulta. */
  const alMenu = async (mensaje) => {
    await pulsar(p, "header a", "Predicción");
    await conDireccion(p, "/prediccion");
    assert.equal(await p.evaluar(() => document.querySelectorAll(".hoja").length), 0, mensaje);
  };
  const pedir = async (nombre) => { await elegir(p, "#f-cultivo", nombre); await pulsar(p, "form button[type=submit]"); };
  await red({ enCamino: [] });
  await pedir("Papaya");
  await alMenu("con la consulta en camino");
  await soltar();
  await pulsar(p, "form button[type=submit]");
  await quedaEn("Papaya");
  await red({ falla: idDe("Arroz") });
  await pedir("Arroz");
  await alMenu("tras un fallo");
  await pedir("Papaya");
  await quedaEn("Papaya");
  await pedir("Arroz");
  await red({ enCamino: [] });
  await elegir(p, "#f-cultivo", "Papaya");
  await alMenu("mientras se vuelve a lo que ya estaba");
  await soltar();
  await red({ falla: null });
  await pedir("Papaya");
  await quedaEn("Papaya");
  await elegir(p, "#f-cultivo", "Arroz");
  await alMenu("con un cambio sin consultar");

  /* Si la respuesta llega con una lista abierta, la página no se mueve debajo del dedo y lo que se toca es lo que queda elegido. */
  await red({ enCamino: [] });
  await pedir("Arroz");
  assert.equal(await texto(p, ".result-head h2"), null, "mientras llega no vuelve la tarjeta que se quitó");
  await tocar(p, "#f-cultivo");
  const quieta = await lugar();
  await soltar();
  assert.deepEqual([await texto(p, ".result-head h2"), await lugar()], ["Arroz", quieta]);
  await tocar(p, "[role=option]", "Maíz");
  assert.equal(await elegida(p, "#f-cultivo"), "Maíz");
  /* Y con la guía abierta se sigue viendo el campo que explica. */
  await red({ enCamino: [] });
  await pulsar(p, "form button[type=submit]");
  await pulsar(p, ".btn-tour-start");
  const conGuia = await lugar();
  await soltar();
  assert.deepEqual([await texto(p, ".result-head h2"), await lugar()], ["Maíz", conGuia]);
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

test("la guía no tapa el campo que explica, tampoco con el teléfono acostado", { skip: omitir }, async () => {
  for (const [ancho, alto] of [[844, 390], [740, 290], [667, 325], [568, 320], [915, 412], [932, 430], [390, 450], [360, 512], [390, 664], [375, 553], [800, 500], [900, 800], [1366, 641]]) {
    const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho, alto, movimientoReducido: true });
    await pulsar(p, ".btn-tour-start");
    for (let paso = 1; paso <= 4; paso++) {
      const { tapa, sale } = await p.evaluar(() => {
        const campo = document.querySelector(".tour-spotlight").getBoundingClientRect(), globo = document.querySelector(".tour-tooltip").getBoundingClientRect();
        return { tapa: globo.top < campo.bottom && globo.bottom > campo.top && globo.left < campo.right && globo.right > campo.left, sale: globo.top < 0 || globo.left < 0 || globo.bottom > innerHeight || globo.right > innerWidth };
      });
      assert.deepEqual([tapa, sale], [false, false], `paso ${paso} a ${ancho} × ${alto}`);
      await pulsar(p, ".tour-next");
    }
    await p.cerrar();
  }
});

test("si se gira el teléfono con la guía abierta, se sigue viendo el campo que explica", { skip: omitir }, async () => {
  /* También si la ventana cambia mucho de alto: en el paso 4 y en el último, sin haber consultado. */
  for (const [antes, despues, paso = 1] of [[[844, 390], [390, 844]], [[390, 844], [844, 390]], [[768, 1024], [1024, 768]], [[1280, 450], [1280, 800], 4], [[390, 844], [390, 420], 5]]) {
    const p = await abrir("datos", `/prediccion${paso === 1 ? "?municipio=73268&cultivo=1&anio=2026" : ""}`, { ancho: antes[0], alto: antes[1], movimientoReducido: true });
    await pulsar(p, ".btn-tour-start");
    for (let i = 1; i < paso; i++) await pulsar(p, ".tour-next");
    await p.cdp("Emulation.setDeviceMetricsOverride", { width: despues[0], height: despues[1], deviceScaleFactor: 1, mobile: true });
    await p.reposo();
    const r = await p.evaluar(() => {
      const [campo, globo, menu] = [".tour-spotlight", ".tour-tooltip", "header"].map((s) => document.querySelector(s).getBoundingClientRect());
      const tapa = globo.top < campo.bottom && globo.bottom > campo.top && globo.left < campo.right && globo.right > campo.left;
      return { tapa, visible: campo.top >= menu.bottom && campo.bottom <= innerHeight };
    });
    assert.deepEqual(r, { tapa: false, visible: true }, `de ${antes.join(" × ")} a ${despues.join(" × ")}`);
    await p.cerrar();
  }
  /* Cuando el navegador del teléfono esconde su barra solo cambia el alto: la página se queda donde la persona la dejó. */
  const p = await abrir("datos", "/prediccion?municipio=73268&cultivo=1&anio=2026", { ancho: 390, alto: 700, movimientoReducido: true });
  await pulsar(p, ".btn-tour-start");
  const lugar = await p.evaluar(() => { window.scrollBy({ top: 60, behavior: "instant" }); return scrollY; });
  await p.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 756, deviceScaleFactor: 1, mobile: true });
  await p.reposo();
  assert.equal(await p.evaluar(() => scrollY), lugar);
  await p.cerrar();
});

test("el último paso de la guía muestra la cifra principal o, sin consulta, dónde saldrá", { skip: omitir }, async () => {
  const CON = "?municipio=73268&cultivo=1&anio=2026", tamanos = [[1280, 720], [900, 800], [800, 500], [375, 812], [375, 553], [360, 512], [320, 568], [915, 412], [844, 390], [740, 290], [667, 375], [568, 320]];
  for (const [ancho, alto, consulta] of [...tamanos.map((t) => [...t, CON]), [390, 844, ""], [740, 290, ""], [568, 320, ""]]) {
    const p = await abrir("datos", `/prediccion${consulta}`, { ancho, alto, movimientoReducido: true });
    await pulsar(p, ".btn-tour-start");
    for (let i = 0; i < 4; i++) await pulsar(p, ".tour-next");
    const r = await p.evaluar(() => {
      const [globo, menu] = [".tour-tooltip", "header"].map((s) => document.querySelector(s).getBoundingClientRect()), escrito = document.createRange();
      escrito.selectNodeContents(document.querySelector(".result-num, .result-empty .head"));
      const cifra = escrito.getBoundingClientRect();
      const tapada = cifra.left < globo.right && cifra.right > globo.left && cifra.top < globo.bottom && cifra.bottom > globo.top;
      return { titulo: document.getElementById("tour-titulo").innerText, tapada, visible: cifra.top >= menu.bottom && cifra.bottom <= innerHeight, sale: globo.left < 0 || globo.right > innerWidth || globo.bottom > innerHeight };
    });
    assert.deepEqual(r, { titulo: "Tu resultado", tapada: false, visible: true, sale: false }, `a ${ancho} × ${alto}${consulta && ", con pronóstico"}`);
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
  const filas = [fila("73268", "Espinal", 179.28, { actual: true }), fila("73671", "San Sebastián de Mariquita", 5.09, { ultimo_real: { anio: 2025, valor: 1.75 } }),
    fila("73001", "Ibagué", 180.2, { ultimo_real: { anio: 2026, valor: 181 } })];      // la EVA de 2026 puede cargarse antes de volver a entrenar
  const p = await abrir("datos", "/prediccion", { ancho: 375, alto: 812,
    respuestas: { [`/api/comparativo?muni=73268&cultivo=1&anio=${ANIO}`]: { fromDB: true, departamento: "Tolima", posicion: 1, total: 3, filas } } });
  await pulsar(p, "form button[type=submit]");
  await pulsar(p, "[role=tab]", "Comparar con la región");
  const tabla = await p.evaluar(() => {
    const marco = document.querySelector("[aria-label='Tabla comparativa']");
    return { sobra: marco.scrollWidth - marco.clientWidth, celdas: [...marco.querySelectorAll("tbody tr:nth-child(2) td")].map((c) => [c.dataset.th, c.innerText.replace(/\s+/g, " ")]) };
  });
  assert.deepEqual(tabla, { sobra: 0, celdas: [["Esperado", "5,09 t/ha"], ["Frente a su referencia", "−4,1 % 187,04 t/ha en 2024*"]] });
  /* Cada cifra que el modelo no usó lleva la marca de su motivo. */
  assert.match(await texto(p, "[aria-label='Tabla comparativa'] tbody tr:nth-child(3)"), /en 2024\*\*$/);
  assert.match(await texto(p, ".followup .panel-foot"), / \* La EVA trae una cifra más reciente que el modelo no usó: el rendimiento o el área parecen un error de reporte\. \*\* La EVA trae una cifra más reciente que el modelo no usó: se entrenó con cosechas hasta 2025\./);
  await revisar(p, "comparación en el teléfono");
  await p.cerrar();
});
