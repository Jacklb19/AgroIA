/* Abre páginas en el Chrome, Chromium o Edge instalado mediante su protocolo de depuración, sin dependencias.
   CHROME_PATH permite indicar otro ejecutable. */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export const EJECUTABLE = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].find((ruta) => ruta && existsSync(ruta));

const TECLAS = { Tab: 9, Enter: 13, Escape: 27, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));

/* Sin `con3d` el navegador no dibuja en 3D, como en un equipo que no puede: las pruebas van más rápido y el mapa muestra su imagen. */
export async function abrirNavegador({ con3d = false } = {}) {
  const perfil = mkdtempSync(path.join(tmpdir(), "alpa-navegador-"));
  const proceso = spawn(EJECUTABLE, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${perfil}`, "--no-first-run",
    "--no-default-browser-check", "--hide-scrollbars", ...(con3d ? ["--enable-unsafe-swiftshader"] : ["--disable-gpu", "--disable-3d-apis"]),
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",     // nada sale a internet, tampoco desde un marco incrustado
    ...(process.env.CI ? ["--no-sandbox"] : []),      // el contenedor de CI ya está aislado y solo abre esta web
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const cerrado = new Promise((listo) => proceso.once("close", listo));
  /* Si una prueba falla antes de cerrar el navegador, tampoco quedan ni él ni su carpeta, que tarda un momento en soltar. */
  const limpiar = () => {
    proceso.kill();
    const reloj = new Int32Array(new SharedArrayBuffer(4));
    for (let i = 0; i < 50 && existsSync(perfil); i++) {
      try { rmSync(perfil, { recursive: true, force: true }); } catch { Atomics.wait(reloj, 0, 0, 100); }
    }
  };
  process.once("exit", limpiar);

  const direccion = await new Promise((listo, fallo) => {
    let salida = "";
    proceso.stderr.setEncoding("utf8").on("data", (texto) => {
      salida += texto;
      const url = salida.match(/ws:\/\/\S+/);
      if (url) listo(url[0]);
    });
    cerrado.then(() => fallo(new Error(`El navegador no arrancó:\n${salida}`)));
  });
  const socket = new WebSocket(direccion);
  await new Promise((listo, fallo) => { socket.onopen = listo; socket.onerror = fallo; });

  let ultimo = 0;
  const pendientes = new Map();
  const oyentes = new Map();
  socket.onmessage = ({ data }) => {
    const mensaje = JSON.parse(data);
    if (!mensaje.id) return oyentes.get(mensaje.sessionId)?.(mensaje);
    const { listo, fallo } = pendientes.get(mensaje.id);
    pendientes.delete(mensaje.id);
    if (mensaje.error) fallo(new Error(mensaje.error.message)); else listo(mensaje.result);
  };
  const enviar = (method, params, sessionId) => new Promise((listo, fallo) => {
    pendientes.set(++ultimo, { listo, fallo });
    socket.send(JSON.stringify({ id: ultimo, method, params, sessionId }));
  });

  /* Una pestaña nueva. `errores` reúne las excepciones, los console.error y los bloqueos de la CSP; `fallidas`, las
     peticiones a la API que no respondieron 2xx. */
  async function abrirPagina({ ancho = 1280, alto = 900, movimientoReducido = false } = {}) {
    const { targetId } = await enviar("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await enviar("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (metodo, parametros = {}) => enviar(metodo, parametros, sessionId);
    const errores = [];
    const fallidas = [];
    const enVuelo = new Map();
    let ultimaActividad = Date.now();
    let cargada = false;

    oyentes.set(sessionId, ({ method, params }) => {
      if (method.startsWith("Network.")) ultimaActividad = Date.now();
      if (method === "Network.requestWillBeSent") enVuelo.set(params.requestId, params.request.url);
      /* responseReceived también cuenta: Chrome no siempre avisa del final de una respuesta. */
      if (/^Network\.(responseReceived|loadingFinished|loadingFailed)$/.test(method)) enVuelo.delete(params.requestId);
      if (method === "Network.responseReceived" && params.response.status >= 400 && params.response.url.includes("/api/")) {
        fallidas.push(`${params.response.status} ${new URL(params.response.url).pathname}`);
      }
      if (method === "Page.loadEventFired") cargada = true;
      if (method === "Runtime.exceptionThrown") {
        const { exception, text } = params.exceptionDetails;
        errores.push(exception?.description ?? text);
      }
      if (method === "Runtime.consoleAPICalled" && params.type === "error") {
        errores.push(params.args.map((a) => a.description ?? a.value).join(" "));
      }
      if (method === "Log.entryAdded" && params.entry.level === "error" && params.entry.source !== "network") {
        errores.push(params.entry.text);
      }
    });
    await Promise.all([
      cdp("Page.enable"), cdp("Runtime.enable"), cdp("Log.enable"), cdp("Network.enable"),
      cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: ancho < 768 }),
      cdp("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: movimientoReducido ? "reduce" : "no-preference" }],
      }),
    ]);

    /* Espera a que la página termine de cargar, pase medio segundo sin peticiones y no le quede trabajo: con el equipo
       cargado puede tardar más que eso en hacer la siguiente petición. El margen inicial le deja reaccionar a lo último
       que se hizo, aunque no pida nada a la red. */
    async function reposo() {
      await esperar(100);
      const limite = Date.now() + 45_000;
      const activa = () => !cargada || enVuelo.size > 0 || Date.now() - ultimaActividad < 500;
      /* Las cifras cuentan hasta su valor: se espera a que el texto deje de cambiar. */
      const sinCambios = () => evaluar(async () => {
        const leer = () => document.querySelector("main")?.textContent;
        for (let i = 0, iguales = 0, antes = leer(); i < 40 && iguales < 2; i++) {
          await new Promise((listo) => setTimeout(listo, 80));
          iguales = antes === (antes = leer()) ? iguales + 1 : 0;
        }
      }).catch(() => {});
      const sinTrabajo = () => evaluar(() => new Promise((listo) => requestIdleCallback(() => listo(), { timeout: 5000 }))).catch(() => {});
      while (activa() || (await sinTrabajo(), activa())) {
        if (Date.now() > limite) throw new Error(`La página no terminó de cargar. Peticiones abiertas: ${[...enVuelo.values()].join(", ") || "ninguna"}`);
        await esperar(50);
      }
      await sinCambios();
    }

    /* Ejecuta una función en la página y devuelve su resultado. */
    async function evaluar(funcion, ...argumentos) {
      const { result, exceptionDetails } = await cdp("Runtime.evaluate", {
        expression: `(${funcion})(${argumentos.map((a) => JSON.stringify(a)).join(",")})`, awaitPromise: true, returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    }

    return {
      cdp, errores, fallidas, reposo, evaluar,
      async ir(url) {
        cargada = false;
        await cdp("Page.navigate", { url });
        await reposo();
      },
      async tecla(key) {
        const datos = { key, code: key, windowsVirtualKeyCode: TECLAS[key], ...(key === "Enter" && { text: "\r" }) };
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", ...datos });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...datos });
      },
      cerrar: () => enviar("Target.closeTarget", { targetId }),
    };
  }

  return {
    abrirPagina,
    async cerrar() {
      await enviar("Browser.close").catch(() => {});
      await cerrado;
      await rm(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
      process.off("exit", limpiar);
    },
  };
}
