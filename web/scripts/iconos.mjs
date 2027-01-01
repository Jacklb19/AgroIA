/* Escribe app/components/trazos.js con los íconos que usa Alpa.   node scripts/iconos.mjs
   Vienen de Phosphor en su versión de dos tonos; los signos (flechas, equis, visto bueno) van en trazo grueso. El paquete trae seis
   grosores de cada uno: aquí queda solo el que se usa, y la página pesa menos. */
import { writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

const DOS_TONOS = {
  alert: "Warning", barChart: "ChartBar", book: "BookOpenText", calendar: "CalendarDots", checkCircle: "CheckCircle", cloudRain: "CloudRain", code: "Code", download: "DownloadSimple",
  drop: "Drop", info: "Info", layers: "Stack", message: "ChatCircleDots", mic: "Microphone", moon: "Moon", pausa: "Pause", play: "Play", send: "PaperPlaneTilt", shield: "ShieldCheck",
  sparkles: "Sparkle", sprout: "Plant", stop: "Stop", sun: "Sun", thermo: "ThermometerSimple", trend: "TrendUp", trendDown: "TrendDown", volume: "SpeakerHigh", wheat: "Grains", wind: "Wind",
  filtro: "SlidersHorizontal", mapa: "MapTrifold", canasta: "Basket", saco: "Package", reloj: "Clock", balanza: "Scales", montana: "Mountains", github: "GithubLogo",
  ojo: "Eye", tractor: "Tractor", acuerdo: "Handshake", alcaldia: "Bank", microscopio: "Microscope",
};
const SIGNOS = {
  arrow: "ArrowRight", check: "Check", chevron: "CaretDown", close: "X", external: "ArrowSquareOut", girarDerecha: "ArrowClockwise", girarIzquierda: "ArrowCounterClockwise", maximize: "CornersOut",
  menu: "List", refresh: "ArrowCounterClockwise", search: "MagnifyingGlass",
};

const trazos = {};
for (const [lista, grosor] of [[DOS_TONOS, "duotone"], [SIGNOS, "bold"]]) {
  for (const [nombre, phosphor] of Object.entries(lista)) {
    const { default: grosores } = await import(`../node_modules/@phosphor-icons/react/dist/defs/${phosphor}.es.js`);
    const partes = [...renderToStaticMarkup(grosores.get(grosor)).matchAll(/<path ([^>]*)>/g)].map(([, a]) => ({ d: a.match(/d="([^"]+)"/)[1], tono: a.includes("opacity") }));
    const unir = (tono) => partes.filter((p) => p.tono === tono).map((p) => p.d).join("");
    trazos[nombre] = [unir(true), unir(false)];
  }
}
const filas = Object.entries(trazos).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`);
writeFileSync(new URL("../app/components/trazos.js", import.meta.url),
  `/* Lo escribe scripts/iconos.mjs: de cada ícono, el tono suave y el trazo. Phosphor Icons, licencia MIT, © 2020 Phosphor Icons. */\nexport default {\n${filas.join("\n")}\n};\n`);
console.log(filas.length, "íconos");
