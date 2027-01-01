import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";

const carpeta = mkdtempSync(join(tmpdir(), "alpa-prueba-"));
const archivo = join(carpeta, "alpa.gz");
after(async () => {
  await (await globalThis._alpaPool)?.close();
  rmSync(carpeta, { recursive: true, force: true });
});
const crear = (sql) => spawnSync(process.execPath, ["scripts/crear-copia.mjs", archivo], { input: sql, encoding: "utf8" });

const VOLCADO = `
\\restrict clave
CREATE TABLE public.model_version (id_version bigint, activo boolean);
INSERT INTO public.model_version VALUES (1, true);
CREATE TABLE public.dato (total bigint, precio numeric, fecha date, nombre text);
ALTER TABLE ONLY public.dato ALTER COLUMN total SET (pg_attver=2);
INSERT INTO public.dato VALUES (3, 4.50, '2026-11-01', 'Ñame'), (4, 1, '2026-11-02', '\r\u2028\n\\. no es una orden');
GRANT SELECT ON public.dato TO alpa_web;
--
-- PostgreSQL database dump complete
--
`;

test("la web lee la copia con los mismos tipos que en PostgreSQL y no la puede modificar", async () => {
  const { status, stderr } = crear(VOLCADO);
  assert.equal(status, 0, stderr);
  process.env.DB_COPIA = archivo;
  const { consultar } = await import("../lib/db.js");
  /* pg entrega bigint y numeric como texto, y las fechas a medianoche local. */
  assert.deepEqual(await consultar("SELECT * FROM dato WHERE nombre = ANY($1)", [["Ñame"]]),
    [{ total: "3", precio: "4.50", fecha: new Date(2026, 10, 1), nombre: "Ñame" }]);
  assert.deepEqual(await consultar("SELECT nombre FROM dato WHERE total = 4"), [{ nombre: "\r\u2028\n\\. no es una orden" }]);
  await assert.rejects(consultar("DELETE FROM dato", [], { reintentar: false }), /permission denied/);
  const { CACHE_5_MIN } = await import("../lib/api.js");
  assert.match(CACHE_5_MIN, /s-maxage=86400/, "sus datos no cambian: la red puede guardar las respuestas más tiempo");
});

test("de los precios, la copia lleva solo la historia reciente, contada desde el último dato", async () => {
  const { MESES_EN_COPIA, recorte } = await import("../lib/copia.js");
  const { consultar } = await import("../lib/db.js");
  const corte = (meses) => { const d = new Date(Date.UTC(2026, 10 - meses, 1)); return d.toISOString().slice(0, 10); };
  const fechas = [corte(0), corte(MESES_EN_COPIA.precios - 1), corte(MESES_EN_COPIA.precios), corte(MESES_EN_COPIA.insumos - 1), corte(MESES_EN_COPIA.insumos)];
  const { status, stderr } = crear(VOLCADO.replace("GRANT", `
    CREATE TABLE public.fact_precio_diario (fecha date);
    CREATE TABLE public.dim_tiempo (id_tiempo int, fecha date);
    CREATE TABLE public.fact_precio_insumo_departamento (id_tiempo int);
    ${fechas.map((f, i) => `INSERT INTO public.fact_precio_diario VALUES ('${f}'); INSERT INTO public.dim_tiempo VALUES (${i}, '${f}');
      INSERT INTO public.fact_precio_insumo_departamento VALUES (${i});`).join("\n")}
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO alpa_web;\nGRANT`));
  assert.equal(status, 0, stderr);
  await (await globalThis._alpaPool)?.close();
  globalThis._alpaPool = undefined;
  process.env.DB_COPIA = archivo;
  assert.deepEqual(await consultar("SELECT fecha::text FROM fact_precio_diario ORDER BY 1 DESC"), fechas.slice(0, 2).map((fecha) => ({ fecha })));
  assert.deepEqual(await consultar("SELECT id_tiempo FROM fact_precio_insumo_departamento ORDER BY 1"), [0, 1, 2, 3].map((id_tiempo) => ({ id_tiempo })));
  assert.equal(recorte("precios"), MESES_EN_COPIA.precios);
  delete process.env.DB_COPIA;
  assert.equal(recorte("precios"), null, "con la base completa no hay recorte que avisar");
  process.env.DB_COPIA = archivo;
});

test("no se crea una copia sin modelo activo, con conversaciones o con el volcado cortado", () => {
  const casos = [
    [VOLCADO.replace("(1, true)", "(1, false)"), /no tiene un modelo activo/],
    [VOLCADO.replace("GRANT", "CREATE TABLE public.chat_message (texto text); INSERT INTO public.chat_message VALUES ('hola');\nGRANT"),
      /chat_message tiene conversaciones/],
    [VOLCADO.slice(0, VOLCADO.indexOf("GRANT")), /llegó cortado/],
  ];
  for (const [volcado, motivo] of casos) {
    rmSync(archivo, { force: true });
    const { status, stderr } = crear(volcado);
    assert.equal(status, 1);
    assert.match(stderr, motivo);
    assert.deepEqual(readdirSync(carpeta), []);
  }
});

test("si la copia no abre se informa, no deja restos y la siguiente consulta lo intenta de nuevo", async () => {
  await (await globalThis._alpaPool)?.close();
  globalThis._alpaPool = undefined;
  const temporales = () => readdirSync(tmpdir()).filter((n) => /^alpa-[A-Za-z0-9]{6}$/.test(n)).sort();
  const antes = temporales();
  writeFileSync(archivo, "no es una copia");
  const { consultar } = await import("../lib/db.js");
  await assert.rejects(consultar("SELECT 1"), { name: "ErrorBD" });
  assert.deepEqual(temporales(), antes);
  const { status, stderr } = crear(VOLCADO);
  assert.equal(status, 0, stderr);
  assert.deepEqual(await consultar("SELECT 1 AS uno"), [{ uno: 1 }]);
});

test("una copia no puede escribir fuera de su carpeta", async () => {
  const { empacar, desempacar } = await import("../lib/copia.js");
  const mala = join(carpeta, "mala.gz");
  writeFileSync(mala, empacar([["../escapo.txt", Buffer.from("x")]]));
  assert.throws(() => desempacar(mala, join(carpeta, "destino")), /fuera de su carpeta/);
  assert.equal(readdirSync(carpeta).includes("escapo.txt"), false);
});
