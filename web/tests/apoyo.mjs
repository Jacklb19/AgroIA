import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import addFormats from "ajv-formats";
import Ajv2020 from "ajv/dist/2020.js";
import { consultar } from "../lib/db.js";

export const RAIZ_WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* El año que se muestra si no se pide otro: el que está en curso en Colombia. La semilla pronostica de 2026 a 2028. */
const EN_CURSO = Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" }).slice(0, 4));
export const ANIO = Math.min(Math.max(EN_CURSO, 2026), 2028);

const escuchar = (servidor) => new Promise((listo) => servidor.listen(0, "127.0.0.1", () => listo(servidor.address().port)));

export async function exigirSemilla() {
  const [version] = await consultar("SELECT ejecucion FROM model_version WHERE nombre_modelo = 'xgboost_pronostico' AND activo");
  assert.equal(version?.ejecucion, "semilla_prueba", "La base de prueba debe tener la semilla sintética.");
}

/* Reemplaza los precios diarios por los de precios.sql. Solo en la base de prueba: borra los que haya. */
export async function sembrarPrecios() {
  await exigirSemilla();
  await consultar(readFileSync(path.join(RAIZ_WEB, "tests", "precios.sql"), "utf8"), [], { reintentar: false });
}

/* Compara respuestas reales con el OpenAPI publicado. Un campo que el OpenAPI no describe también es un error. */
export function validadorOpenapi(spec) {
  const cerrar = (nodo) => {
    if (nodo === null || typeof nodo !== "object") return;
    if (nodo.type === "object" && nodo.properties) nodo.additionalProperties ??= false;
    Object.values(nodo).forEach(cerrar);
  };
  cerrar(spec);
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema(spec, "api");

  const vistas = new Set();
  return {
    vistas,
    validar(metodo, ruta, estado, cuerpo) {
      const camino = ruta.replace(/^\/api|\?.*$/g, "");
      const nombre = `${metodo} ${camino} ${estado}`;
      assert.ok(spec.paths[camino]?.[metodo]?.responses[estado]?.content, `${nombre} no está en el OpenAPI`);
      const cumple = ajv.getSchema(`api#/paths/${camino.replaceAll("/", "~1")}/${metodo}/responses/${estado}/content/application~1json/schema`);
      assert.ok(cumple(cuerpo), `${nombre} no cumple el OpenAPI: ${ajv.errorsText(cumple.errors)}`);
      vistas.add(`${camino} ${estado}`);
    },
  };
}

/* Espera a que todo termine de arrancar, aunque algo falle: así `after` puede cerrar lo que sí arrancó. Un proceso abierto
   dejaría las pruebas esperando para siempre. */
export async function arrancarTodo(tareas) {
  const fallida = (await Promise.allSettled(tareas)).find((r) => r.status === "rejected");
  if (fallida) throw fallida.reason;
}

/* Imita la API de un proveedor de modelos: responde con cada elemento de `guion`, en orden (el último se repite), y
   guarda lo recibido. Un elemento es el cuerpo de una respuesta 200, { estado, cabeceras, cuerpo o texto } o
   { silencio: true } para no contestar. */
export async function proveedorFalso(guion) {
  const recibidas = [];
  const servidor = http.createServer(async (req, res) => {
    let texto = "";
    for await (const parte of req) texto += parte;
    recibidas.push({ ruta: req.url, cabeceras: req.headers, cuerpo: JSON.parse(texto || "null") });
    const siguiente = guion.length > 1 ? guion.shift() : guion[0];
    if (siguiente.silencio) return;
    const { estado, cabeceras, cuerpo, texto: crudo } = siguiente.estado ? siguiente : { estado: 200, cuerpo: siguiente };
    res.writeHead(estado, { "content-type": "application/json", ...cabeceras }).end(crudo ?? JSON.stringify(cuerpo));
  });
  const url = `http://127.0.0.1:${await escuchar(servidor)}`;
  return {
    url, recibidas, guion,
    cerrar: () => new Promise((listo) => { servidor.close(listo); servidor.closeAllConnections(); }),
  };
}

/* Intermediario TCP hacia PostgreSQL que se puede cortar y restaurar, para probar una caída real de la base. */
export async function intermediario(host, puertoDestino) {
  let cortado = false;
  const abiertas = new Set();
  const servidor = net.createServer((cliente) => {
    if (cortado) return cliente.destroy();
    const destino = net.connect(puertoDestino, host);
    for (const s of [cliente, destino]) {
      abiertas.add(s);
      s.on("error", () => {});
      s.on("close", () => { abiertas.delete(s); cliente.destroy(); destino.destroy(); });
    }
    cliente.pipe(destino).pipe(cliente);
  });
  const puerto = await escuchar(servidor);
  const cortar = () => { cortado = true; abiertas.forEach((s) => s.destroy()); };
  return {
    puerto,
    cortar,
    restaurar: () => { cortado = false; },
    cerrar: () => new Promise((listo) => { cortar(); servidor.close(listo); }),
  };
}

function lanzar(argumentos, entorno) {
  const proceso = spawn(process.execPath, argumentos, { cwd: RAIZ_WEB, env: { ...process.env, ...entorno } });
  const partes = [];
  for (const flujo of [proceso.stdout, proceso.stderr]) flujo.setEncoding("utf8").on("data", (t) => partes.push(t));
  return { proceso, salida: () => partes.join(""), fin: new Promise((listo) => proceso.on("close", listo)) };
}

export async function ejecutarNode(argumentos, entorno) {
  const { salida, fin } = lanzar(argumentos, entorno);
  return { codigo: await fin, salida: salida() };
}

/* Arranca la web ya construida (npm run build) en un puerto libre y espera a que responda. */
export async function arrancarWeb(entorno) {
  if (!existsSync(path.join(RAIZ_WEB, ".next", "BUILD_ID"))) throw new Error("Falta la construcción: ejecuta npm run build.");
  const reserva = net.createServer();
  const puerto = await escuchar(reserva);
  await new Promise((listo) => reserva.close(listo));

  const { proceso, salida, fin } = lanzar(["node_modules/next/dist/bin/next", "start", "-p", String(puerto)], entorno);
  const url = `http://127.0.0.1:${puerto}`;
  for (let intento = 0; !(await fetch(`${url}/api/openapi`).then((r) => r.ok, () => false)); intento++) {
    if (proceso.exitCode !== null || intento > 150) {
      proceso.kill();
      throw new Error(`La web no arrancó:\n${salida()}`);
    }
    await new Promise((listo) => setTimeout(listo, 200));
  }
  return { url, registro: salida, cerrar: () => { proceso.kill(); return fin; } };
}
