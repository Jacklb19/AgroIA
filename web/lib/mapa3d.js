/* El mapa 3D de la portada: cómo se leen sus piezas, que escribe arte/relieve/mapa3d.py, y cómo se mueve la cámara. Aquí no hay
   nada de la pantalla; eso está en app/components/escena3d.js. Las posiciones van en grados desde el centro del mapa. */

const DE_GRADOS = Math.PI / 180;
export const CAMPO = 24 * DE_GRADOS;      // ángulo de visión de la cámara, de arriba abajo

/* `n` números de 16 bits, primero sus bytes bajos y luego los altos. Con `suma`, cada uno es la diferencia con el anterior. */
function leer(bytes, desde, n, suma) {
  const sale = new Uint16Array(n);
  for (let i = 0, antes = 0; i < n; i++) {
    const z = bytes[desde + i] | (bytes[desde + n + i] << 8);
    const d = z & 1 ? -((z + 1) >> 1) : z >> 1;
    sale[i] = suma ? antes + d : d;
    antes = sale[i];
  }
  return sale;
}

/* Una pieza del mapa: sus puntos [x, y, metros], sus triángulos y sus bordes, que son listas de puntos con la pieza a la izquierda.
   `ficha` y `caja` vienen en mapa.json. */
export function leerPieza(bytes, { n, t, b, desde = 0 }, [oeste, sur, este, norte], { lon0, lat0 }) {
  let pos = desde;
  const tomar = (cuantos, suma = true) => { const v = leer(bytes, pos, cuantos, suma); pos += cuantos * 2; return v; };
  const [x, y, z] = [tomar(n), tomar(n), tomar(n)];
  const [p, q, r] = [tomar(t), tomar(t, false), tomar(t, false)];
  const puntos = new Float32Array(n * 3), triangulos = new Uint16Array(t * 3);
  for (let i = 0; i < n; i++) {
    puntos[i * 3] = oeste - lon0 + (x[i] / 65_535) * (este - oeste);
    puntos[i * 3 + 1] = sur - lat0 + (y[i] / 65_535) * (norte - sur);
    puntos[i * 3 + 2] = z[i];
  }
  for (let i = 0; i < t; i++) {
    triangulos[i * 3] = p[i];
    triangulos[i * 3 + 1] = p[i] + q[i];
    triangulos[i * 3 + 2] = p[i] + r[i];
  }
  return { puntos, triangulos, bordes: b.map((cuantos) => tomar(cuantos)) };
}

/* Altura en un lugar del mapa: la de los tres puntos más cercanos de la pieza, según qué tan cerca está cada uno. */
export function alturaEn(puntos, x, y) {
  const cerca = [[Infinity, 0], [Infinity, 0], [Infinity, 0]];
  for (let i = 0; i < puntos.length; i += 3) {
    const d = (puntos[i] - x) ** 2 + (puntos[i + 1] - y) ** 2;
    if (d >= cerca[2][0]) continue;
    cerca[2] = [d, puntos[i + 2]];
    cerca.sort((a, b) => a[0] - b[0]);
  }
  const peso = cerca.map(([d]) => 1 / (d + 1e-9)), total = peso[0] + peso[1] + peso[2];
  return cerca.reduce((s, [, z], i) => s + z * peso[i], 0) / total;
}

/* El corte de tierra de una pieza: una franja que baja desde cada borde. De cada punto da su posición, si es de arriba (0) o de
   abajo (1), cuánto se ha recorrido del borde y hacia dónde mira. */
export function corteDe({ puntos, bordes }) {
  const total = bordes.reduce((s, b) => s + b.length + 1, 0) * 2;
  const posicion = new Float32Array(total * 3), senal = new Float32Array(total * 4), triangulos = [];
  let k = 0;
  for (const borde of bordes) {
    const m = borde.length, en = (i) => borde[(i + m) % m] * 3;
    const lado = (i) => {
      const a = en(i), b = en(i + 1), dx = puntos[b] - puntos[a], dy = puntos[b + 1] - puntos[a + 1], l = Math.hypot(dx, dy) || 1;
      return [dy / l, -dx / l, l];
    };
    for (let i = 0, largo = 0; i <= m; i++) {
      const a = en(i), antes = lado(i - 1), despues = lado(i);
      const nx = antes[0] + despues[0], ny = antes[1] + despues[1], l = Math.hypot(nx, ny) || 1;
      for (const abajo of [0, 1]) {
        posicion.set([puntos[a], puntos[a + 1], puntos[a + 2]], k * 3);
        senal.set([abajo, largo, nx / l, ny / l], k * 4);
        k++;
      }
      if (i < m) triangulos.push(k - 2, k - 1, k, k, k - 1, k + 1);
      largo += despues[2];
    }
  }
  return { posicion, senal, triangulos: new Uint32Array(triangulos) };
}

/* Hacia dónde mira la cámara. `giro` son los grados al oriente del sur y `altura`, los que sube sobre el horizonte. */
export function ejesDe({ giro, altura }) {
  const g = giro * DE_GRADOS, a = altura * DE_GRADOS;
  const atras = [Math.cos(a) * Math.sin(g), -Math.cos(a) * Math.cos(g), Math.sin(a)];
  const derecha = [Math.cos(g), Math.sin(g), 0];
  const arriba = [atras[1] * derecha[2] - atras[2] * derecha[1], atras[2] * derecha[0] - atras[0] * derecha[2], atras[0] * derecha[1] - atras[1] * derecha[0]];
  return { atras, derecha, arriba };
}

/* Función que lleva un punto [x, y, z] del mapa a la pantalla: [izquierda, arriba, cercanía]. `ancho` es cuánto mapa cabe de arriba
   abajo a la altura de lo que se mira, y `corrido`, los píxeles que se mueve la imagen para dejar sitio a los textos. */
export function proyector({ x, y, z, ancho, giro, altura, corrido = [0, 0] }, lienzo) {
  const { atras, derecha, arriba } = ejesDe({ giro, altura });
  const distancia = ancho / 2 / Math.tan(CAMPO / 2), foco = lienzo.alto / 2 / Math.tan(CAMPO / 2);
  return ([px, py, pz]) => {
    const a = px - x, b = py - y, c = pz - z;
    const lejos = distancia - (a * atras[0] + b * atras[1] + c * atras[2]);
    const k = foco / lejos;
    return [
      lienzo.ancho / 2 + corrido[0] + (a * derecha[0] + b * derecha[1] + c * derecha[2]) * k,
      lienzo.alto / 2 + corrido[1] - (a * arriba[0] + b * arriba[1] + c * arriba[2]) * k,
      k,
    ];
  };
}

/* De muchos puntos, los que pueden quedar en un borde de la pantalla al mirarlos desde cualquier lado: con ellos basta para encuadrar. */
export function salientes(puntos) {
  const quedan = new Set();
  for (let g = 0; g < 360; g += 7.5) {
    for (const alto of [-2, -1, -0.4, 0, 0.4, 1, 2]) {
      const a = Math.cos(g * DE_GRADOS), b = Math.sin(g * DE_GRADOS);
      let cual, lejos = -Infinity;
      for (const p of puntos) { const d = p[0] * a + p[1] * b + p[2] * alto; if (d > lejos) { lejos = d; cual = p; } }
      quedan.add(cual);
    }
  }
  return [...quedan];
}

/* Coloca la cámara para que unos puntos llenen un hueco de la pantalla { x, y, ancho, alto }, sin salirse. */
export function encuadrar(puntos, hueco, lienzo, { giro, altura }) {
  const medio = [0, 1, 2].map((e) => { const v = puntos.map((p) => p[e]); return (Math.min(...v) + Math.max(...v)) / 2; });
  const camara = { x: medio[0], y: medio[1], z: medio[2], ancho: 10, giro, altura, corrido: [0, 0] };
  const limites = () => {
    const p = puntos.map(proyector(camara, lienzo));
    const [xs, ys] = [p.map((q) => q[0]), p.map((q) => q[1])];
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  };
  for (let i = 0; i < 8; i++) {
    const [a, b, c, d] = limites();
    camara.ancho *= Math.max((b - a) / hueco.ancho, (d - c) / hueco.alto);
  }
  const [a, b, c, d] = limites();
  camara.corrido = [hueco.x + hueco.ancho / 2 - (a + b) / 2, hueco.y + hueco.alto / 2 - (c + d) / 2];
  return camara;
}

/* Dónde va el rótulo de un punto para que no se salga de un hueco { x, y, ancho, alto }: a su derecha; si no cabe, a su izquierda; y si
   tampoco, debajo o encima. Devuelve [izquierda, arriba]. */
export function lugarDelRotulo([x, y], { ancho, alto }, hueco, aire = 18) {
  const derecha = hueco.x + hueco.ancho, abajo = hueco.y + hueco.alto;
  const lado = x + aire + ancho <= derecha ? x + aire : x - aire - ancho, cabe = lado >= hueco.x;
  const arriba = cabe ? y - alto / 2 : y + aire + alto <= abajo ? y + aire : y - aire - alto;
  const entre = (v, desde, hasta) => Math.round(Math.max(desde, Math.min(v, hasta)));
  return [entre(cabe ? lado : x - ancho / 2, hueco.x, derecha - ancho), entre(arriba, hueco.y, abajo - alto)];
}

/* El camino suave entre dos vistas [x, y, ancho]: se aleja lo justo, cruza y se acerca, sin que nada pase demasiado rápido
   (van Wijk y Nuij, 2003). `largo` dice qué tan lejos queda una de otra. */
export function camino([x0, y0, a0], [x1, y1, a1], rho = 1.25) {
  const dx = x1 - x0, dy = y1 - y0, d2 = dx * dx + dy * dy, r2 = rho * rho;
  if (d2 < 1e-9) {
    const s = Math.log(a1 / a0) / rho;
    return { largo: Math.abs(s), en: (t) => [x0 + t * dx, y0 + t * dy, a0 * Math.exp(rho * t * s)] };
  }
  const d1 = Math.sqrt(d2);
  const b0 = (a1 * a1 - a0 * a0 + r2 * r2 * d2) / (2 * a0 * r2 * d1), b1 = (a1 * a1 - a0 * a0 - r2 * r2 * d2) / (2 * a1 * r2 * d1);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), fin = Math.log(Math.sqrt(b1 * b1 + 1) - b1), s = (fin - r0) / rho;
  return {
    largo: Math.abs(s),
    en: (t) => {
      const u = (a0 / (r2 * d1)) * (Math.cosh(r0) * Math.tanh(rho * t * s + r0) - Math.sinh(r0));
      return [x0 + u * dx, y0 + u * dy, (a0 * Math.cosh(r0)) / Math.cosh(rho * t * s + r0)];
    },
  };
}
