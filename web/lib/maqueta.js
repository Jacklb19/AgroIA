/* Los puntos del mapa, el buscador de municipios y el vuelo de Inicio. Los cuadros del vuelo se dibujan en Blender
   (arte/relieve/maqueta.py) y aquí se calcula dónde cae cada municipio en cada uno, para pintar encima el último dato. */

/* Color y forma de cada tipo de punto. La leyenda usa los mismos. */
export const TIPOS = {
  extrema: { color: "#ff6a1f", forma: "abajo", r: 4.2 },
  sequia:  { color: "#ffcf9e", forma: "rombo", r: 3.6 },
  normal:  { color: "#dcebdd", forma: "circulo", r: 1.5, fondo: true },
  lluvia:  { color: "#ffffff", forma: "arriba", r: 4.2 },
  sube:    { color: "#ffffff", forma: "arriba", r: 4.2 },
  estable: { color: "#dcebdd", forma: "circulo", r: 1.7, fondo: true },
  baja:    { color: "#ff6a1f", forma: "abajo", r: 4.2 },
};

/* Posición de un municipio en la maqueta. San Andrés y Providencia están a 700 km: van cerca de la costa, como en el
   informe de Power BI. */
export function ubicar(p, { lon0, lat0, alto, alturas, islas }) {
  const [lon, lat] = p.lon < -80 ? islas[p.lat < 13 ? 0 : 1] : [p.lon, p.lat];
  return [lon - lon0, lat - lat0, (alturas[p.id] ?? 0) * alto + 0.015];
}

/* Qué parte de un bloque se ha recorrido, de 0 a 1. Si es más alto que la pantalla, cuenta mientras la llena; si cabe en ella,
   desde que asoma la mitad por abajo hasta que llega arriba. */
export function avanceDe({ top, height }, alto) {
  const [desde, hasta] = height > alto ? [0, alto - height] : [alto - height / 2, alto * 0.12];
  return Math.min(1, Math.max(0, (desde - top) / (desde - hasta)));
}

const llano = (t) => t.normalize("NFD").replace(/\p{M}|\./gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sinArticulo = (t) => t.replace(/^(el|la|los|las) /, "");
export const nombreDe = ({ municipio, departamento }) => (municipio === departamento ? municipio : `${municipio}, ${departamento}`);

/* Qué tanto se parece lo escrito a un nombre: 0 si es igual, 1 si empieza con esas palabras completas, 2 si las lleva adentro,
   3 si empieza así y 4 si así empieza otra de sus palabras. Null si no se parece. */
function parecido(escrito, nombre, departamento) {
  if (escrito.length < 2) return null;
  const todo = `${nombre} ${departamento}`, i = ` ${todo}`.indexOf(` ${escrito}`);
  if (i < 0 || i > nombre.length) return null;
  if (escrito === nombre || escrito === todo) return 0;
  return (`${todo} `[i + escrito.length] === " " ? 1 : 3) + (i > 0);
}

/* Municipios que se llaman como lo que se escribió, con o sin tildes, artículo y departamento: «el espinal», «cali», «saldana,
   tolima». `elegido` es el único que coincide mejor; si hay varios es null. `opciones` trae los primeros y `total`, cuántos hay. */
export function buscarMunicipio(lugares, texto, limite = 5) {
  const escrito = llano(texto), niveles = [[], [], [], [], []];
  for (const p of lugares) {
    const nombre = llano(p.municipio), departamento = llano(p.departamento);
    const casos = [parecido(escrito, nombre, departamento), parecido(sinArticulo(escrito), sinArticulo(nombre), departamento)].filter((n) => n !== null);
    if (casos.length) niveles[Math.min(...casos)].push(p);
  }
  const [iguales, empiezan, contienen, ...parciales] = niveles;
  const mejores = [iguales, [...empiezan, ...contienen], parciales.flat()].find((n) => n.length) ?? [];
  const todos = niveles.flatMap((n) => n.sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), "es")));
  return { elegido: mejores.length === 1 ? mejores[0] : null, opciones: todos.slice(0, limite), total: todos.length };
}

/* Proyecta un punto con las filas x, y, w de la cámara de un cuadro. Devuelve la posición de 0 a 1 desde arriba a la
   izquierda, o null si queda detrás de la cámara. */
export function proyectar(m, [x, y, z]) {
  const w = m[8] * x + m[9] * y + m[10] * z + m[11];
  if (w <= 0) return null;
  return [((m[0] * x + m[1] * y + m[2] * z + m[3]) / w + 1) / 2, (1 - (m[4] * x + m[5] * y + m[6] * z + m[7]) / w) / 2];
}

/* La cámara entre dos cuadros: `cuadro` acepta decimales. */
export function camaraEn(m, cuadro) {
  const i = Math.min(m.length - 1, Math.max(0, Math.floor(cuadro))), t = Math.min(1, Math.max(0, cuadro - i));
  const a = m[i], b = m[i + 1];
  return t && b ? a.map((v, n) => v + (b[n] - v) * t) : a;
}

/* El punto del suelo (z = 0) que se ve en la posición `u`, `v` de la imagen, o null si ahí se ve el cielo. */
function suelo(m, [u, v]) {
  const X = 2 * u - 1, Y = 1 - 2 * v;
  const a = m[0] - X * m[8], b = m[1] - X * m[9], c = X * m[11] - m[3];
  const d = m[4] - Y * m[8], e = m[5] - Y * m[9], f = Y * m[11] - m[7];
  const det = a * e - b * d;
  const p = [(c * e - b * f) / det, (a * f - c * d) / det, 0];
  return m[8] * p[0] + m[9] * p[1] + m[11] > 0 ? p : null;
}

/* Cómo mover, girar y estirar la imagen de la cámara `de` para que se vea casi como desde la cámara `a`: así la maqueta
   se mueve de forma continua con pocos cuadros. Devuelve [a, b, c, d, e, f] para posiciones de 0 a 1, o null. */
export function ajusteEntre(de, a) {
  const antes = [[0.25, 0.4], [0.75, 0.4], [0.5, 0.85]], despues = [];
  for (const q of antes) {
    const p = suelo(de, q), r = p && proyectar(a, p);
    if (!r) return null;
    despues.push(r);
  }
  const [[x0, y0], [x1, y1], [x2, y2]] = antes, det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  const eje = (n) => {
    const [q0, q1, q2] = despues.map((q) => q[n]);
    const gx = ((q1 - q0) * (y2 - y0) - (q2 - q0) * (y1 - y0)) / det, gy = ((q2 - q0) * (x1 - x0) - (q1 - q0) * (x2 - x0)) / det;
    return [gx, gy, q0 - gx * x0 - gy * y0];
  };
  const [ax, cx, ex] = eje(0), [by, dy, fy] = eje(1);
  return [ax, by, cx, dy, ex, fy];
}

/* Orden de carga de los cuadros: primero unos pocos repartidos y luego los de en medio. Así se puede girar enseguida. */
export function ordenDeCarga(total) {
  const orden = new Set();
  for (let salto = 16; salto >= 1; salto /= 2) for (let i = 0; i < total; i += salto) orden.add(i);
  return [...orden];
}

/* El cuadro cargado más cercano al pedido, o -1. */
export function masCercano(cargados, i) {
  for (let d = 0; d < cargados.length; d++) {
    if (cargados[i - d]) return i - d;
    if (cargados[i + d]) return i + d;
  }
  return -1;
}
