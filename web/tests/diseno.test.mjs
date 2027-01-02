/* El sistema de diseño se cumple: todo valor tiene nombre, todo nombre se usa y todo texto se lee. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { leerPropiedades } from "../lib/propiedades.js";

const raiz = new URL("../", import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, raiz), "utf8");
const sinComentarios = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
const HOJAS = readdirSync(new URL("app/estilos/", raiz)).filter((f) => f !== "propiedades.css");
const hojas = HOJAS.map((f) => [f, sinComentarios(leer(`app/estilos/${f}`))]);
const codigo = ["app/", "lib/"].flatMap((d) => readdirSync(new URL(d, raiz), { recursive: true }).filter((f) => /\.jsx?$/.test(f)).map((f) => [d + f.replaceAll("\\", "/"), leer(d + f)]));
const css = leer("app/estilos/propiedades.css"), propiedades = leerPropiedades(css).flatMap((g) => g.propiedades);
const ESCALAS = [...css.matchAll(/colors\/(\w+)\.css/g)].map((m) => m[1]);
const declaraciones = hojas.flatMap(([f, texto]) => texto.split("\n").flatMap((l, i) =>
  [...l.matchAll(/(?<![\w-])([a-z-]+):\s*([^;{}]+)[;}]/g)].map(([, prop, valor]) => ({ donde: `${f}:${i + 1}`, prop, valor: valor.trim() }))));

test("el punto que separa dos datos se queda con el primero: ningún renglón empieza con él", () => {
  const textos = codigo.filter(([f]) => f.endsWith(".jsx") || f.endsWith("contenido.js"));
  assert.deepEqual(textos.flatMap(([f, texto]) => sinComentarios(texto).split("\n").flatMap((l, i) => (l.includes(" · ") ? [`${f}:${i + 1}`] : []))), []);
});

test("una cifra va pegada a su unidad: no quedan en renglones distintos", () => {
  const suelta = /(?:\}|\d|\/>)(?:<\/\w+>)? (?:<\w+[^>]*>)?(?:(?:%|t\/ha|ha|mm|km\/h|°C|m|km|metros|toneladas|hectáreas|municipios|vez|veces|años?|mes|meses|días?|horas?|minutos?)(?![\wáéíóúñ])|\$?\{[\w.]*unidad\})/;
  const textos = codigo.filter(([f]) => f.startsWith("app/components/"));
  assert.deepEqual(textos.flatMap(([f, texto]) => sinComentarios(texto).split("\n").flatMap((l, i) => (suelta.test(l) ? [`${f}:${i + 1}`] : []))), []);
});

test("«El Niño» y «La Niña» no se parten entre dos renglones", () => {
  /* Solos entre comillas son el nombre de la fase en la base de datos. */
  const textos = codigo.filter(([f]) => f.startsWith("app/components/") || ["lib/labels.js", "lib/glosario.js"].includes(f));
  assert.deepEqual(textos.flatMap(([f, texto]) => sinComentarios(texto).split("\n").flatMap((l, i) => (/(El|La) Niñ[oa]/.test(l.replace(/"(El Niño|La Niña)"/g, "")) ? [`${f}:${i + 1}`] : []))), []);
});

test("los fotogramas de la mazorca son los que pide la página, y cada foto tiene su versión pequeña", () => {
  const cuadros = Number(leer("app/components/PreciosSemana.jsx").match(/CUADROS = (\d+)/)[1]);
  assert.deepEqual(readdirSync(new URL("public/mazorca/", raiz)).sort(), Array.from({ length: cuadros }, (_, i) => `${String(i).padStart(3, "0")}.webp`));
  const fotos = (carpeta) => readdirSync(new URL(carpeta, raiz)).filter((f) => f.endsWith(".webp")).sort();
  assert.deepEqual(fotos("public/fotos/chicas/"), fotos("public/fotos/"));
});

test("cada propiedad tiene un nombre único y dice para qué se usa", () => {
  assert.ok(propiedades.length > 60);
  assert.equal(new Set(propiedades.map((p) => p.nombre)).size, propiedades.length);
  assert.deepEqual(propiedades.filter((p) => !p.uso).map((p) => p.nombre), []);
});

test("letra, espacio, redondeo y tiempos salen solo de propiedades.css", () => {
  /* Lo relativo a la letra (em) y lo fluido (clamp, vw, svh) sí puede ir en cada hoja; hasta 3 px son ajustes ópticos.
     Un tamaño de letra puede achicarse para que quepa un nombre largo, pero parte de uno de la escala: min(var(--letra-…), …). */
  const suelto = (v) => [...v.matchAll(/(?<![\w.-])(\d*\.?\d+)px/g)].some(([, n]) => +n > 3);
  const fallas = declaraciones.filter(({ prop, valor }) => {
    if (/^(font-size|font-weight|line-height|letter-spacing|z-index)$/.test(prop)) return !/^(var\(--[\w-]+\)|min\(var\(--letra-[\w-]+\), [^;]*\)|inherit|normal|auto)( !important)?$/.test(valor) || suelto(valor);
    if (/^(margin|padding|gap|row-gap|column-gap|border-radius)(-|$)/.test(prop)) return suelto(valor.replace(/(clamp|calc)\(([^()]|\([^()]*\))*\)/g, ""));
    if (prop === "transition") return /(?<![\w-])\d*\.?\d+m?s/.test(valor);
    return false;
  });
  assert.deepEqual(fallas.map((d) => `${d.donde} ${d.prop}: ${d.valor}`), []);
});

test("ningún color va suelto en las hojas ni en los componentes", () => {
  const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|(?<![\w-])(?:white|black)(?![\w-])/i;
  /* #000 en una máscara no es un color: marca lo que se ve. Lo que se dibuja en un lienzo no lee propiedades, y el color de cada cultivo sale de su foto. */
  const enCss = declaraciones.filter((d) => !/mask/.test(d.prop) && COLOR.test(d.valor)).map((d) => `${d.donde} ${d.valor}`);
  const LIENZOS = ["lib/maqueta.js", "lib/coloresCultivos.js", "app/components/secuencia.js", "app/components/escena3d.js"];
  const enJsx = codigo.filter(([f]) => !LIENZOS.includes(f)).flatMap(([f, t]) => [...t.matchAll(/["'](#[0-9a-f]{3,8}|white|black|rgba?\([^"']*)["']/gi)].map((m) => `${f} ${m[1]}`));
  assert.deepEqual([enCss, enJsx], [[], []]);
});

test("toda propiedad que se usa existe y toda la que existe se usa", () => {
  const todo = [...hojas, ...codigo, ["propiedades", sinComentarios(css)]], usadas = new Set(todo.flatMap(([, t]) => [...t.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])));
  const definidas = new Set([...todo.flatMap(([, t]) => [...t.matchAll(/["']?(--[\w-]+)["']?:/g)].map((m) => m[1])), "--letra-archivo", "--letra-manuale"]);
  const radix = ESCALAS.flatMap((c) => [...leer(`node_modules/@radix-ui/colors/${c}.css`).matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  const BASE_UI = ["--anchor-width", "--available-width", "--available-height", "--transform-origin"];      // las pone en cada lista desplegable
  assert.deepEqual([...usadas].filter((v) => !definidas.has(v) && ![...radix, ...BASE_UI].includes(v)), [], "se usan y no existen");
  assert.deepEqual(propiedades.map((p) => p.nombre).filter((n) => !usadas.has(n)), [], "existen y no se usan");
});

test("toda clase de las hojas se usa en la página, y todo ícono, fuera de /sistema", () => {
  /* Una clase se escribe entera o, si depende de un dato, con su comienzo: `nivel-${nivel}`. */
  const sinNotas = (js) => js.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
  const textos = codigo.map(([, t]) => sinNotas(t)).join("\n"), palabras = new Set(textos.match(/[\w-]+/g)), comienzos = [...textos.matchAll(/([\w-]+-)\$\{/g)].map((m) => m[1]);
  const clases = new Set(hojas.flatMap(([, t]) => [...t.replace(/\([^()]*\.(webp|woff2)[^()]*\)|url\([^)]*\)/g, "").replace(/\{[^{}]*\}/g, "{}").matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1])));
  assert.deepEqual([...clases].filter((c) => !palabras.has(c) && !comienzos.some((k) => c.startsWith(k))), [], "clases que nadie usa");
  const iconos = [...leer("app/components/trazos.js").matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
  const fuera = codigo.filter(([f]) => !/PageSistema|trazos|icons/.test(f)).map(([, t]) => sinNotas(t)).join("\n");
  assert.ok(iconos.length > 20);
  assert.deepEqual(iconos.filter((i) => !new RegExp(`Icon\\.${i}\\b|icono?: "${i}"`).test(fuera)), [], "íconos que nadie usa");
});

/* ── Contraste (WCAG 2.2): 4,5 en el texto y 3 en los bordes de los controles y las marcas ── */
const escala = Object.fromEntries(ESCALAS.flatMap((c) =>
  [...leer(`node_modules/@radix-ui/colors/${c}.css`).split("@supports")[0].matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]])));
const color = (nombre) => { const v = propiedades.find((p) => p.nombre === `--${nombre}`).valor; return v.startsWith("#") ? v : escala[v.slice(4, -1)]; };
const luz = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contraste = (a, b) => { const [x, y] = [luz(color(a)), luz(color(b))].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test("todo texto contrasta con el fondo donde va", () => {
  const SUPERFICIES = ["fondo", "panel", "tarjeta", "hueco"];
  const pares = [
    ...["tinta", "tinta-suave", "bien", "aviso", "hoja"].flatMap((t) => SUPERFICIES.map((s) => [t, s, 4.5])),
    ...["bien", "atencion", "riesgo", "aviso"].flatMap((t) => [[t, `${t}-fondo`, 4.5], ["tinta", `${t}-fondo`, 4.5]]),
    ...["campo", "campo-hondo", "campo-claro", "hoja"].map((s) => ["claro", s, 4.5]), ["tinta", "naranja", 4.5], ["tinta", "naranja-claro", 4.5],
    ["tinta", "rocio", 4.5], ["tinta-suave", "rocio", 4.5], ["hoja", "rocio", 4.5], ["tinta", "durazno", 4.5], ["tinta-suave", "durazno", 4.5],
    ...["maiz", "agua", "cafe", "cacao"].flatMap((t) => [[`${t}-hondo`, `${t}-claro`, 4.5], ["tinta", `${t}-claro`, 4.5], ["tinta-suave", `${t}-claro`, 4.5], [`${t}-hondo`, "tarjeta", 4.5]]),
    ["contorno", "tarjeta", 3], ["hoja", "pista", 3], ["atencion-viva", "tarjeta", 3], ["aviso-vivo", "tarjeta", 3], ["estable", "tarjeta", 3],
    ...["campo", "campo-hondo", "campo-claro"].map((s) => ["naranja-claro", s, 3]), ...SUPERFICIES.map((s) => ["atencion", s, 3]),       // el borde del foco
  ];
  assert.deepEqual(pares.filter(([a, b, min]) => contraste(a, b) < min).map(([a, b]) => `${a} sobre ${b}: ${contraste(a, b).toFixed(2)}`), []);
});
