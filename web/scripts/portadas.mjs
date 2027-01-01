/* Las imágenes del mapa que se ven mientras carga el 3D, o si el equipo no puede dibujarlo: una del país y una de cada departamento.
   Se rehacen cuando cambian las piezas de arte/relieve/mapa3d.py, con la página levantada:
   node scripts/portadas.mjs http://127.0.0.1:3000 [pais 73 …] */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { abrirNavegador } from "../tests/navegador.mjs";

const publico = (ruta) => new URL(`../public/mapa3d/${ruta}`, import.meta.url);
const [PAGINA = "http://127.0.0.1:3000", ...pedidas] = process.argv.slice(2);
const TODAS = ["pais", ...Object.keys(JSON.parse(readFileSync(publico("mapa.json"))).departamentos)], cuales = pedidas.length ? pedidas : TODAS;
const ANCHO = 1180, ALTO = 1000;
const MARGEN = 0.12;       // lo que sobra a cada lado, para que quepa la sombra; es el mismo de `.mapa3d [data-hueco] img`

/* En la página, antes de que abra: el mapa ocupa toda la ventana y nada más se ve. */
function soloElMapa() {
  const hoja = new CSSStyleSheet();
  hoja.replaceSync(`.portada .mapa3d { position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important; margin: 0 !important; }
    .mapa3d [data-hueco] { inset: 12% !important; }
    *, *::before, *::after { background: none !important; } body { visibility: hidden; } #mapa { visibility: visible; }`);
  document.adoptedStyleSheets = [hoja];
}

/* En la página: recorta la foto alrededor del relieve, que es lo que no deja ver nada detrás, con un margen donde la sombra se desvanece. */
async function recortar(png, margen) {
  const foto = new Image();
  foto.src = `data:image/png;base64,${png}`;
  await foto.decode();
  const lienzo = new OffscreenCanvas(foto.width, foto.height), ctx = lienzo.getContext("2d");
  ctx.drawImage(foto, 0, 0);
  const { data } = ctx.getImageData(0, 0, foto.width, foto.height), caja = [Infinity, Infinity, 0, 0];
  for (let i = 3, k = 0; i < data.length; i += 4, k++) {
    if (data[i] < 250) continue;
    const x = k % foto.width, y = Math.floor(k / foto.width);
    caja[0] = Math.min(caja[0], x); caja[1] = Math.min(caja[1], y); caja[2] = Math.max(caja[2], x + 1); caja[3] = Math.max(caja[3], y + 1);
  }
  const [x0, y0, x1, y1] = caja, [mx, my] = [(x1 - x0) * margen, (y1 - y0) * margen].map(Math.round);
  const ancho = x1 - x0 + 2 * mx, alto = y1 - y0 + 2 * my, sale = new OffscreenCanvas(ancho, alto), c = sale.getContext("2d");
  c.drawImage(foto, mx - x0, my - y0);
  c.globalCompositeOperation = "destination-in";
  for (const [x, y, m] of [[ancho, 0, mx / ancho], [0, alto, my / alto]]) {
    const g = c.createLinearGradient(0, 0, x, y);
    for (const [donde, alfa] of [[0, 0], [m * 0.5, 0.4], [m, 1], [1 - m, 1], [1 - m * 0.5, 0.4], [1, 0]]) g.addColorStop(donde, `rgb(0 0 0 / ${alfa})`);
    c.fillStyle = g;
    c.fillRect(0, 0, ancho, alto);
  }
  const bytes = new Uint8Array(await (await sale.convertToBlob({ type: "image/webp", quality: 0.8 })).arrayBuffer());
  return { ancho, alto, webp: btoa(bytes.reduce((t, b) => t + String.fromCharCode(b), "")) };
}

mkdirSync(publico("portadas/"), { recursive: true });
const navegador = await abrirNavegador({ con3d: true });
for (const cual of cuales) {
  const p = await navegador.abrirPagina({ ancho: ANCHO, alto: ALTO, movimientoReducido: true });
  await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(${soloElMapa})()` });
  await p.cdp("Network.setBlockedURLs", { urls: ["*/api/mapa*", "*/api/precios*"] });         // sin municipios: sus puntos cambian con los datos
  await p.ir(`${PAGINA}/${cual === "pais" ? "" : `?departamento=${cual}`}`);
  await p.evaluar(async () => {
    while (document.querySelector(".mapa3d").dataset.estado === "cargando") await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 2500));
  });
  await p.cdp("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const { data } = await p.cdp("Page.captureScreenshot"), { ancho, alto, webp } = await p.evaluar(recortar, data, MARGEN), imagen = Buffer.from(webp, "base64");
  writeFileSync(publico(`portadas/${cual}.webp`), imagen);
  console.log(`${cual}: ${ancho} × ${alto}, ${Math.round(imagen.length / 1024)} KB`);
  await p.cerrar();
}
await navegador.cerrar();
