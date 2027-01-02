/* El mapa 3D en la pantalla, con three.js. Cada departamento es una pieza aparte: se levanta al pasar el cursor y, al elegirla, las
   demás se hunden y se desvanecen mientras la cámara vuela hasta ella y se cambia por otra con más detalle. Solo se dibuja cuando
   algo se mueve. */
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Mesh, NoColorSpace, PerspectiveCamera, PlaneGeometry,
  Points, Scene, ShaderMaterial, Texture, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer,
} from "three";
import { animate } from "motion";
import { CAMPO, alturaEn, camino, corteDe, ejesDe, encuadrar, leerPieza, proyector, salientes } from "@/lib/mapa3d";
import { TIPOS } from "@/lib/maqueta";

const RUTA = "/mapa3d";
const PAIS = { giro: -11, altura: 50 }, CERCA = { giro: -9, altura: 47 };
const SUAVE = [0.22, 0.9, 0.24, 1];
const GROSOR_PAIS = 0.46, SOMBRA_PAIS = 0.62, SOMBRA_SOLA = 0.55;
/* Entre un departamento y otro se alcanza a ver el país: hasta aquí baja `foco`, que es 1 cuando solo se ve el elegido. */
const FOCO_DE_PASO = 0.1;
const REPOSO_MS = 32;             // cada cuánto se dibuja cuando el mapa solo se mece
const DETALLES = 8;               // departamentos con detalle que se guardan: cada uno ocupa unos 10 MB en la tarjeta gráfica
const FORMAS = ["circulo", "rombo", "arriba", "abajo"], CRECE = 1.75;
const tramo = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const VERTICE = /* glsl */`
  uniform float metro, alza;
  varying vec2 lugar;
  void main() {
    lugar = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, position.z * metro + alza, 1.0);
  }`;
const SUELO = /* glsl */`
  uniform sampler2D pais, cerca;
  uniform vec4 cajaPais, cajaCerca;
  uniform float mezcla, queda, brillo, pieza;
  uniform vec3 fondo;
  varying vec2 lugar;
  void main() {
    if (pieza > 0.0) { gl_FragColor = vec4(pieza / 255.0, 0.0, 0.0, 1.0); return; }
    vec3 c = texture2D(pais, (lugar - cajaPais.xy) / cajaPais.zw).rgb;
    if (mezcla > 0.0) c = mix(c, texture2D(cerca, (lugar - cajaCerca.xy) / cajaCerca.zw).rgb, mezcla);
    float gris = dot(c, vec3(0.3, 0.59, 0.11));
    c = mix(fondo * (0.62 + 0.75 * gris), c, queda);
    c += brillo * (0.05 + 0.13 * c);
    gl_FragColor = vec4(c, 1.0) * queda;
  }`;
const VERTICE_CORTE = /* glsl */`
  attribute vec4 senal;
  uniform float metro, alza, grosor;
  varying vec4 dato;
  varying float sube;
  void main() {
    dato = senal;
    float z = mix(position.z * metro, min(-grosor, position.z * metro - 0.01), senal.x);
    sube = position.z * metro;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, z + alza, 1.0);
  }`;
/* Humus arriba y capas de arcilla y arena que ondulan hacia abajo. */
const CORTE = /* glsl */`
  uniform float queda, brillo, trama, pieza;
  uniform vec3 fondo;
  varying vec4 dato;
  float azar(float x) { return fract(sin(x * 127.1) * 43758.5453); }
  float onda(float x) { float i = floor(x), f = fract(x); return mix(azar(i), azar(i + 1.0), f * f * (3.0 - 2.0 * f)); }
  void main() {
    if (pieza > 0.0) { gl_FragColor = vec4(pieza / 255.0, 0.0, 0.0, 1.0); return; }
    float u = dato.y * trama;
    float capa = dato.x + 0.10 * (onda(u * 3.0) - 0.5) + 0.05 * (onda(u * 11.0) - 0.5);
    vec3 c = mix(vec3(0.17, 0.12, 0.08), vec3(0.42, 0.26, 0.15), smoothstep(0.05, 0.16, capa));
    c = mix(c, vec3(0.62, 0.40, 0.23), smoothstep(0.26, 0.36, capa));
    c = mix(c, vec3(0.74, 0.54, 0.33), smoothstep(0.43, 0.48, capa));
    c = mix(c, vec3(0.50, 0.30, 0.17), smoothstep(0.55, 0.62, capa));
    c = mix(c, vec3(0.24, 0.15, 0.10), smoothstep(0.76, 1.0, capa));
    c *= 0.88 + 0.24 * onda(u * 60.0 + capa * 40.0);
    float luz = 0.50 + 0.62 * max(0.0, dot(normalize(dato.zw), normalize(vec2(-0.62, -0.78))));
    c *= luz * (1.0 - 0.35 * dato.x);
    c = mix(fondo * (0.40 + 0.5 * dot(c, vec3(0.3, 0.59, 0.11))), c, queda);
    c += brillo * 0.05;
    gl_FragColor = vec4(c, 1.0) * queda;
  }`;
/* Un punto por municipio. `punto` trae su departamento, su forma, su radio y su número; `piezas`, cuánto ha subido cada departamento,
   cuánto se ve su detalle y si es el elegido. */
const VERTICE_PUNTOS = /* glsl */`
  attribute float fina;
  attribute vec4 punto;
  attribute vec3 tinta;
  uniform vec3 piezas[33];
  uniform float metro, densidad, talla, crece, foco, hasta, brota, marcado;
  varying vec3 color;
  varying vec4 dato;
  varying float medio;
  void main() {
    vec3 p = piezas[int(punto.x)];
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, mix(position.z, fina, p.y) * metro + p.x, 1.0);
    float aro = punto.w == marcado ? 1.0 : 0.0, r = punto.z * talla * mix(1.0, crece, p.z) * brota;
    float y = 0.5 - 0.5 * gl_Position.y / gl_Position.w;
    medio = r + 2.0 + aro * 6.0;
    gl_PointSize = medio * 2.0 * densidad;
    color = tinta;
    dato = vec4(punto.y, r, max(p.z, 1.0 - smoothstep(0.04, 0.45, foco)) * (1.0 - smoothstep(hasta - 0.04, hasta, y)), aro);
  }`;
const PUNTOS = /* glsl */`
  uniform float densidad;
  varying vec3 color;
  varying vec4 dato;
  varying float medio;
  void main() {
    vec2 q = (gl_PointCoord - 0.5) * 2.0 * medio;
    float r = dato.y, d = length(q) - r;
    if (dato.x > 1.5) { float y = dato.x > 2.5 ? -q.y : q.y; d = max((1.75 * abs(q.x) - y - r) / 2.0156, y - 0.75 * r); }
    else if (dato.x > 0.5) d = (abs(q.x) + abs(q.y) - r) * 0.7071;
    float dentro = clamp(0.5 - d * densidad, 0.0, 1.0), orilla = clamp(0.5 - (d - min(1.2, r * 0.3)) * densidad, 0.0, 1.0) * 0.5;
    float aro = dato.w * clamp(0.5 - (abs(length(q) - r - 5.0) - 1.25) * densidad, 0.0, 1.0);
    float a = max(max(dentro, orilla), aro);
    if (a * dato.z < 0.004) discard;
    gl_FragColor = vec4(mix(mix(vec3(0.03, 0.13, 0.09), color, dentro), vec3(1.0), aro), a * dato.z);
  }`;
const SOMBRA = {
  transparent: true, depthWrite: false,
  vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "uniform sampler2D tinta; uniform float fuerza; varying vec2 v; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(tinta, v).a * fuerza); }",
};

async function bajar(nombre) {
  const r = await fetch(`${RUTA}/${nombre}`);
  if (!r.ok) throw new Error(`No se pudo bajar ${nombre}`);
  return r;
}
const bajarPieza = async (nombre) => {
  const { body } = await bajar(nombre);
  return new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
};

/* La silueta borrosa de una pieza, para la sombra que da cuando está sola. */
function silueta(bordes, [x, y], lado) {
  const canvas = document.createElement("canvas"), L = canvas.width = canvas.height = 256, ctx = canvas.getContext("2d"), fuera = 4 * L;
  Object.assign(ctx, { shadowColor: "#000", shadowBlur: L * 0.1, shadowOffsetX: fuera });
  ctx.beginPath();
  for (const borde of bordes) borde.forEach(([a, b], i) => ctx[i ? "lineTo" : "moveTo"](((a - x) / lado + 0.5) * L - fuera, (0.5 - (b - y) / lado) * L));
  ctx.fill();
  return new CanvasTexture(canvas);
}

/* Crea el mapa en `canvas`. `mapa` es mapa.json y `fondo`, el color que toman las piezas al desvanecerse. `alDibujar(lugarDe, rumbo)` se
   llama después de cada cuadro: `lugarDe(id)` da la posición de un municipio en el lienzo y `rumbo`, hacia dónde queda el norte, en grados. */
export async function crearMapa(canvas, { mapa, fondo, quieto, alDibujar }) {
  const render = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  /* Si algo no llega, la tarjeta gráfica no queda ocupada. */
  try { return await armar(render, canvas, { mapa, fondo, quieto, alDibujar }); } catch (e) { render.dispose(); throw e; }
}

async function armar(render, canvas, { mapa, fondo, quieto, alDibujar }) {
  const ligero = window.innerWidth < 700 || navigator.connection?.saveData;
  render.outputColorSpace = LinearSRGBColorSpace;      // las imágenes ya traen el color final
  const nitidez = Math.min(8, render.capabilities.getMaxAnisotropy());

  const textura = async (nombre) => {
    const blob = await (await bajar(nombre)).blob();
    const imagen = await createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const t = new Texture(imagen);
    Object.assign(t, { flipY: false, colorSpace: NoColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: nitidez, needsUpdate: true });
    return t;
  };
  const soltar = (t) => { t?.image?.close?.(); t?.dispose(); };
  const [bytes, pais, tinta] = await Promise.all([bajarPieza("pais.bin"), textura(ligero ? "pais-chica.webp" : "pais.webp"), textura("sombra.webp")]);

  const escena = new Scene(), camara = new PerspectiveCamera(CAMPO * 180 / Math.PI, 1, 0.1, 200);
  const cajaDe = ([o, s, e, n]) => new Vector4(o - mapa.lon0, s - mapa.lat0, e - o, n - s);
  const comun = {
    metro: { value: 0 }, grosor: { value: GROSOR_PAIS }, trama: { value: 1 }, fondo: { value: new Color().setStyle(fondo, NoColorSpace) },
    pais: { value: pais }, cajaPais: { value: cajaDe(mapa.caja) },
  };

  const construir = (pieza, propios) => {
    const suelo = new BufferGeometry();
    suelo.setAttribute("position", new BufferAttribute(pieza.puntos, 3));
    suelo.setIndex(new BufferAttribute(pieza.triangulos, 1));
    const c = corteDe(pieza), corte = new BufferGeometry();
    corte.setAttribute("position", new BufferAttribute(c.posicion, 3));
    corte.setAttribute("senal", new BufferAttribute(c.senal, 4));
    corte.setIndex(new BufferAttribute(c.triangulos, 1));
    const uniforms = { ...comun, ...propios };
    const partes = [
      new Mesh(suelo, new ShaderMaterial({ uniforms, vertexShader: VERTICE, fragmentShader: SUELO })),
      new Mesh(corte, new ShaderMaterial({ uniforms, vertexShader: VERTICE_CORTE, fragmentShader: CORTE })),
    ];
    for (const p of partes) { p.frustumCulled = false; escena.add(p); }
    return partes;
  };

  const piezas = {};
  Object.entries(mapa.departamentos).forEach(([codigo, d], i) => {
    const pieza = leerPieza(bytes, d.pais, mapa.caja, mapa);
    const propios = { alza: { value: 0 }, queda: { value: 1 }, brillo: { value: 0 }, mezcla: { value: 0 }, pieza: { value: 0 }, cerca: { value: null }, cajaCerca: { value: new Vector4(0, 0, 1, 1) } };
    const bordes = pieza.bordes.map((b) => [...b].map((k) => [pieza.puntos[k * 3], pieza.puntos[k * 3 + 1], pieza.puntos[k * 3 + 2]]));
    piezas[codigo] = { codigo, numero: i + 1, d, propios, bordes, contorno: bordes.flat(), puntos: pieza.puntos, gruesa: construir(pieza, propios), fina: null, sola: 0, luz: 0, sombra: null };
  });

  const [o, s, e, n] = mapa.caja, MARGEN = 1.2;
  const sombrear = (ancho, alto, textura) => {
    const plano = new Mesh(new PlaneGeometry(ancho, alto), new ShaderMaterial({ ...SOMBRA, uniforms: { tinta: { value: textura }, fuerza: { value: 0 } } }));
    plano.renderOrder = -1;
    plano.frustumCulled = false;
    escena.add(plano);
    return plano;
  };
  const mesa = sombrear(e - o + 2 * MARGEN, n - s + 2 * MARGEN, tinta);
  const corrida = [(o + e) / 2 - mapa.lon0 + 0.35, (s + n) / 2 - mapa.lat0 - 0.3];
  const centroDe = ({ d }) => [d.centro[0] - mapa.lon0, d.centro[1] - mapa.lat0];

  /* Todo lo que se ve ahora: la cámara, la exageración de la altura, el grosor de la tierra, cuánto sube el elegido y cuánto se hunden
     y se van los demás (`foco`, de 0 a 1). */
  const vista = { x: 0, y: 0, z: 0, ancho: 20, giro: PAIS.giro, altura: PAIS.altura, corrido: [0, 0], exageracion: mapa.exageracion, grosor: GROSOR_PAIS, foco: 0, trama: 1, levanta: 0, hunde: 0 };
  const mano = { giro: 0, altura: 0, metaGiro: 0, metaAltura: 0 };         // lo que la persona giró
  const lienzo = { ancho: 1, alto: 1 };
  let elegido = null, dejado = null, mirado = null, vuelo = null, entrada = null, cuadro = 0, antes = 0, visible = true, cerrado = false, enReposo = false, vaiven = !quieto, reloj = 0, huecos = {}, municipios = [];
  let densidad = 1, calidad = 1, lentos = 0;

  const actual = () => ({ ...vista, giro: vista.giro + mano.giro + Math.sin(reloj / 5200) * 7 * (1 - 0.6 * vista.foco), altura: vista.altura + mano.altura });
  const lugarDe = ({ x, y, z, fina, pieza }, llevar = proyector(actual(), lienzo)) => {
    const { alza, mezcla } = pieza.propios;
    return llevar([x, y, (fina == null ? z : z + (fina - z) * mezcla.value) * comun.metro.value + alza.value]);
  };

  const suyos = { piezas: { value: Object.values(piezas).map(() => new Vector3()) }, densidad: { value: 1 }, talla: { value: 1 }, crece: { value: 1 }, foco: { value: 0 }, hasta: { value: 0 }, brota: { value: 1 }, marcado: { value: -1 } };
  const marcas = new Points(new BufferGeometry(), new ShaderMaterial({ uniforms: { metro: comun.metro, ...suyos }, vertexShader: VERTICE_PUNTOS, fragmentShader: PUNTOS, transparent: true, depthTest: false, depthWrite: false }));
  marcas.frustumCulled = false;
  marcas.renderOrder = 1;
  escena.add(marcas);
  /* Los que están como siempre van debajo; encima, los que dicen algo. */
  const marcar = () => {
    const orden = [...municipios.keys()].sort((a, b) => Boolean(TIPOS[municipios[b].tipo].fondo) - Boolean(TIPOS[municipios[a].tipo].fondo));
    const poner = (nombre, cuantos, de) => marcas.geometry.setAttribute(nombre, new BufferAttribute(new Float32Array(orden.flatMap((i) => de(municipios[i], i))), cuantos));
    const tintas = Object.fromEntries(Object.entries(TIPOS).map(([k, t]) => [k, new Color().setStyle(t.color, NoColorSpace).toArray()]));
    poner("position", 3, (m) => [m.x, m.y, m.z]);
    poner("fina", 1, (m) => [m.fina ?? m.z]);
    poner("punto", 4, (m, i) => [m.pieza.numero - 1, FORMAS.indexOf(TIPOS[m.tipo].forma), TIPOS[m.tipo].r, i]);
    poner("tinta", 3, (m) => tintas[m.tipo]);
  };
  const colocar = (ancho = lienzo.ancho, alto = lienzo.alto, dx = 0, dy = 0) => {
    const v = actual(), { atras } = ejesDe(v), d = v.ancho / 2 / Math.tan(CAMPO / 2);
    camara.up.set(0, 0, 1);
    camara.position.set(v.x + atras[0] * d, v.y + atras[1] * d, v.z + atras[2] * d);
    camara.lookAt(new Vector3(v.x, v.y, v.z));
    camara.aspect = lienzo.ancho / lienzo.alto;
    camara.near = Math.max(0.02, d * 0.2);
    camara.far = d * 4 + 40;
    camara.setViewOffset(lienzo.ancho, lienzo.alto, -v.corrido[0] + dx, -v.corrido[1] + dy, ancho, alto);
  };
  const dibujar = () => {
    comun.metro.value = vista.exageracion / mapa.grado;
    comun.grosor.value = vista.grosor;
    comun.trama.value = vista.trama;
    Object.values(piezas).forEach((p, i) => suyos.piezas.value[i].set(p.propios.alza.value, p.propios.mezcla.value, p.sola));
    suyos.densidad.value = densidad;
    suyos.talla.value = Math.min(1.15, Math.max(0.8, lienzo.ancho / 1300));
    suyos.crece.value = 1 + (CRECE - 1) * vista.foco;
    suyos.foco.value = vista.foco;
    mesa.position.set(...corrida, -vista.grosor - 0.02 - vista.hunde * vista.foco);
    mesa.material.uniforms.fuerza.value = SOMBRA_PAIS * (1 - tramo(0, 0.6, vista.foco));
    for (const p of Object.values(piezas)) {
      if (!p.sombra) continue;
      const { lado } = p.d, [x, y] = centroDe(p);
      p.sombra.position.set(x + lado * 0.07, y - lado * 0.06, vista.levanta - vista.grosor - lado * 0.1);
      p.sombra.material.uniforms.fuerza.value = SOMBRA_SOLA * p.sola * tramo(0.3, 0.9, vista.foco);
    }
    colocar();
    render.render(escena, camara);
    alDibujar((id) => { const m = municipios.find((x) => x.id === id); return m && lugarDe(m); }, actual().giro);
  };

  const paso = (ahora) => {
    cuadro = 0;
    if (enReposo && ahora - antes < REPOSO_MS) return pedir();
    const dt = Math.min(200, ahora - (antes || ahora));
    antes = ahora;
    /* Si el equipo no alcanza a dibujar fluido, se baja un poco la nitidez. */
    if (!enReposo) lentos = dt > 34 ? lentos + 1 : Math.max(0, lentos - 0.25);
    if (lentos > 24 && densidad > 1) { lentos = 0; calidad *= 0.8; afinarNitidez(); }
    let sigue = Boolean(vuelo);
    const parte = quieto ? 1 : 1 - Math.exp(-dt / 110);
    const acercar = (de, k, meta, minimo) => {
      const d = meta - de[k];
      if (Math.abs(d) > minimo) { de[k] += d * parte; sigue = true; } else de[k] = meta;
    };
    for (const p of Object.values(piezas)) {
      const { alza, queda, brillo } = p.propios;
      acercar(p, "sola", p.codigo === elegido || p.codigo === dejado ? 1 : 0, 0.002);
      acercar(p, "luz", p.codigo === mirado && p.codigo !== elegido ? 1 : 0, 0.002);
      const fuera = (1 - p.sola) * vista.foco;
      alza.value = p.sola * vista.levanta + p.luz * 0.1 * (vista.ancho / 20) ** 0.8 - fuera * vista.hunde;
      queda.value = 1 - tramo(0.16, 0.8, fuera);
      brillo.value = p.luz;
      mostrar(p);
    }
    const estabaGirado = girado();
    acercar(mano, "giro", mano.metaGiro, 0.02);
    acercar(mano, "altura", mano.metaAltura, 0.02);
    if (!vuelo && estabaGirado) Object.assign(vista, encuadre(elegido, mano));
    if (vaiven) reloj += dt;
    dibujar();
    enReposo = vaiven && !sigue;
    if ((sigue || vaiven) && visible && !cerrado) pedir();
    else antes = 0;
  };
  const pedir = () => { if (!cuadro && !cerrado) cuadro = requestAnimationFrame(paso); };
  const despertar = () => { enReposo = false; pedir(); };
  canvas.addEventListener("webglcontextrestored", despertar);       // el teléfono puede quitarle la tarjeta gráfica a una página que no se ve

  /* Lo que mide un departamento cuando está solo: la base queda un poco por debajo de su parte más baja. */
  const medidas = ({ d }) => ({ metro: d.exageracion / mapa.grado, levanta: d.lado * 0.05, grosor: d.lado * 0.065 - (d.alturas[0] * d.exageracion) / mapa.grado });
  const puntosDe = (codigo) => {
    if (!codigo) return Object.values(piezas).flatMap((p) => p.contorno.filter((_, i) => i % 6 === 0).flatMap(([x, y, z]) => [[x, y, (z * mapa.exageracion) / mapa.grado], [x, y, -GROSOR_PAIS]]));
    const p = piezas[codigo], { metro, levanta, grosor } = medidas(p), [cx, cy] = centroDe(p);
    return [...p.contorno.flatMap(([x, y, z]) => [[x, y, z * metro + levanta], [x, y, levanta - grosor]]), [cx, cy + p.d.lado * 0.12, p.d.alturas[1] * metro + levanta]];
  };
  const bordes = {}, bordeDe = (codigo) => (bordes[codigo] ??= salientes(puntosDe(codigo)));
  /* Dónde va la cámara para llenar el hueco que dejan los textos, también cuando la persona ha girado el mapa: así nunca queda debajo de ellos. */
  const encuadre = (codigo, { giro, altura } = { giro: 0, altura: 0 }) => {
    const hueco = huecos[codigo ? "departamento" : "pais"] ?? { x: 0, y: 0, ancho: lienzo.ancho, alto: lienzo.alto }, desde = codigo ? CERCA : PAIS;
    const { x, y, z, ancho, corrido } = encuadrar(bordeDe(codigo), hueco, lienzo, { giro: desde.giro + giro, altura: desde.altura + altura });
    return { x, y, z, ancho, corrido };
  };
  const girado = () => Boolean(mano.giro || mano.altura || mano.metaGiro || mano.metaAltura);
  const destino = (codigo) => {
    if (!codigo) return { ...encuadre(null), ...PAIS, exageracion: mapa.exageracion, grosor: GROSOR_PAIS, foco: 0, trama: 1, levanta: 0, hunde: vista.hunde };
    const { d } = piezas[codigo], { levanta, grosor } = medidas(piezas[codigo]);
    return { ...encuadre(codigo), ...CERCA, exageracion: d.exageracion, grosor, foco: 1, trama: 2.4 / d.lado, levanta, hunde: d.lado * 0.8 };
  };
  /* Las vueltas completas no se deshacen: se vuelve por el lado más corto. */
  const sinVueltas = () => { const vueltas = Math.round(mano.metaGiro / 360) * 360; mano.giro -= vueltas; mano.metaGiro -= vueltas; };

  const afinar = async (codigo) => {
    const p = piezas[codigo];
    p.usada = performance.now();
    if (p.fina || p.bajando) return;
    p.bajando = true;
    try {
      const [b, t] = await Promise.all([bajarPieza(`${codigo}.bin`), textura(`${codigo}.webp`)]);
      if (cerrado) return soltar(t);
      p.propios.cerca.value = t;
      p.propios.cajaCerca.value = cajaDe(p.d.caja);
      const pieza = leerPieza(b, p.d.cerca, p.d.caja, mapa);
      p.fina = construir(pieza, p.propios);
      p.finos = pieza.puntos;
      medirAlturas();
      marcar();
      mostrar(p);
      cambiarPieza(p);
      aligerar();
      despertar();
    } catch { /* se queda con la pieza del país, que ya se ve */ } finally { p.bajando = false; }
  };
  /* Quita el detalle de los que hace más tiempo no se ven. */
  const aligerar = () => {
    const quietas = Object.values(piezas).filter((p) => p.fina && p.codigo !== elegido && !p.esFina && !p.propios.mezcla.value);
    for (const p of quietas.sort((a, b) => b.usada - a.usada).slice(DETALLES)) {
      const { cerca } = p.propios;
      for (const m of p.fina) { escena.remove(m); m.geometry.dispose(); m.material.dispose(); }
      soltar(cerca.value);
      cerca.value = p.fina = p.finos = null;
    }
  };
  const medirAlturas = () => {
    for (const m of municipios) {
      m.z ??= alturaEn(m.pieza.puntos, m.x, m.y);
      if (m.pieza.finos) m.fina ??= alturaEn(m.pieza.finos, m.x, m.y);
    }
  };
  const mostrar = (p) => {
    const hay = p.propios.queda.value > 0.004;
    for (const m of p.gruesa) m.visible = hay && !p.esFina;
    for (const m of p.fina ?? []) m.visible = hay && p.esFina;
  };
  /* La pieza con detalle entra cuando la cámara ya va cerca, y su imagen se funde con la otra. */
  const cambiarPieza = (p) => {
    const fina = Boolean(p.fina) && (p.codigo === elegido || p.codigo === dejado) && vista.foco > 0.45;
    if (Boolean(p.esFina) === fina) return;
    p.esFina = fina;
    mostrar(p);
    p.fundido?.stop();
    p.fundido = animate(p.propios.mezcla.value, fina ? 1 : 0, { duration: quieto ? 0 : 0.5, onUpdate: (v) => { p.propios.mezcla.value = v; despertar(); } });
  };

  const volar = (rapido) => {
    vuelo?.stop();
    vuelo = null;
    sinVueltas();
    const a = { ...vista, corrido: [...vista.corrido] }, b = destino(elegido);
    const fin = () => {
      Object.assign(vista, b, girado() && encuadre(elegido, mano));
      dejado = null;
      for (const p of Object.values(piezas)) { p.sola = Number(p.codigo === elegido); cambiarPieza(p); }
      despertar();
    };
    if (quieto && !rapido) mano.giro = mano.altura = mano.metaGiro = mano.metaAltura = 0;
    if (rapido || quieto) return fin();
    const ruta = camino([a.x, a.y, a.ancho], [b.x, b.y, b.ancho]);
    const manoAntes = [mano.metaGiro, mano.metaAltura], baja = Math.max(0, (a.foco + b.foco) / 2 - FOCO_DE_PASO) * (elegido ? 1 : 0);
    vuelo = animate(0, 1, {
      duration: Math.min(2.6, Math.max(1.1, 0.7 + ruta.largo * 0.62 + baja * 0.5)), ease: SUAVE,
      onUpdate: (t) => {
        const entre = (k) => a[k] + (b[k] - a[k]) * t;
        [vista.x, vista.y, vista.ancho] = ruta.en(t);
        for (const k of ["z", "giro", "altura", "exageracion", "grosor", "foco", "trama", "levanta", "hunde"]) vista[k] = entre(k);
        vista.foco -= baja * Math.sin(Math.PI * t);
        if (vista.foco < FOCO_DE_PASO * 1.6) dejado = null;       // el anterior vuelve a ser uno más
        vista.corrido = [0, 1].map((i) => a.corrido[i] + (b.corrido[i] - a.corrido[i]) * t);
        mano.metaGiro = manoAntes[0] * (1 - t);
        mano.metaAltura = manoAntes[1] * (1 - t);
        for (const p of Object.values(piezas)) if (p.fina) cambiarPieza(p);
        despertar();
      },
      onComplete: () => { vuelo = null; fin(); },
    });
  };

  /* Qué departamento hay en un punto de la pantalla: se dibuja ese píxel con un color por pieza. */
  const pixel = new WebGLRenderTarget(1, 1), leido = new Uint8Array(4);
  const queHay = (x, y) => {
    for (const p of Object.values(piezas)) p.propios.pieza.value = p.numero;
    mesa.visible = marcas.visible = false;
    colocar(1, 1, Math.floor(x), Math.floor(y));
    render.setRenderTarget(pixel);
    render.setClearColor(0, 0);
    render.clear();
    render.render(escena, camara);
    render.readRenderTargetPixels(pixel, 0, 0, 1, 1, leido);
    render.setRenderTarget(null);
    for (const p of Object.values(piezas)) p.propios.pieza.value = 0;
    mesa.visible = marcas.visible = true;
    return Object.values(piezas).find((p) => p.numero === leido[0])?.codigo ?? null;
  };

  const medir = () => {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    lienzo.ancho = clientWidth;
    lienzo.alto = clientHeight;
    afinarNitidez();
    render.setSize(clientWidth, clientHeight, false);
  };
  /* `calidad` baja si el equipo no alcanza a dibujar fluido, y se queda así aunque cambie el tamaño de la ventana. */
  const afinarNitidez = () => { densidad = Math.max(1, Math.min(ligero ? 1.75 : 2, window.devicePixelRatio || 1) * calidad); render.setPixelRatio(densidad); };

  return {
    /* Municipios que van encima: [{ id, lon, lat, tipo }]. San Andrés y Providencia van en el lugar donde se dibujan. La primera vez
       aparecen de norte a sur; después, los nuevos crecen en su sitio. Uno de un departamento que no está en el mapa no se dibuja.
       Los que ya estaban conservan su altura: medirla en el relieve es lo que más tarda. */
    municipios(lista) {
      const de = new Map(municipios.map((m) => [m.id, m]));
      municipios = lista.filter(({ id }) => piezas[id.slice(0, 2)]).map(({ id, lon, lat, tipo }) => {
        const [a, b] = lon < -80 ? mapa.islas[lat < 13 ? 0 : 1] : [lon, lat];
        return { ...de.get(id), id, tipo, x: a - mapa.lon0, y: b - mapa.lat0, pieza: piezas[id.slice(0, 2)] };
      });
      medirAlturas();
      marcar();
      entrada?.stop();
      if (!municipios.length) return despertar();
      const u = suyos.hasta.value ? suyos.brota : suyos.hasta;
      if (u === suyos.brota) suyos.hasta.value = 1.05;
      entrada = animate(0, 1.05, { duration: quieto ? 0 : u === suyos.hasta ? 1.5 : 0.5, ease: u === suyos.hasta ? "easeInOut" : SUAVE, onUpdate: (v) => { u.value = Math.max(0.001, Math.min(1.05, v)); despertar(); }, onComplete: () => { suyos.hasta.value = 1.05; suyos.brota.value = 1; despertar(); } });
    },
    /* El municipio que lleva un aro, o nada. */
    marcar(id) { suyos.marcado.value = municipios.findIndex((m) => m.id === id); despertar(); },
    /* El municipio más cercano a un lugar del lienzo, entre los del departamento elegido. */
    cerca(x, y, radio) {
      const llevar = proyector(actual(), lienzo);
      let mejor = null, d = radio;
      for (const m of elegido ? municipios : []) {
        if (m.pieza.codigo !== elegido) continue;
        const [a, b] = lugarDe(m, llevar), h = Math.hypot(a - x, b - y);
        if (h < d) { d = h; mejor = m.id; }
      }
      return mejor;
    },
    /* Los huecos de la portada donde van el país y el departamento, en píxeles del lienzo. Si la portada cambia de alto en pleno vuelo,
       lo que se ve se queda en su sitio y el vuelo sigue hacia el lugar nuevo. */
    acomodar(nuevos) {
      const { ancho, alto } = lienzo, volaba = Boolean(vuelo);
      vuelo?.stop();
      vuelo = null;
      huecos = nuevos;
      medir();
      if (volaba) {
        vista.ancho *= lienzo.alto / alto;
        vista.corrido = [vista.corrido[0] + (ancho - lienzo.ancho) / 2, vista.corrido[1] + (alto - lienzo.alto) / 2];
      }
      volar(!volaba);
      dibujar();
    },
    /* Lleva la cámara a un departamento, o al país con null; con `yaEsta`, sin vuelo. Termina cuando llega su detalle. */
    async elegir(codigo, yaEsta = false) {
      if (codigo === elegido) return;
      if (elegido && vista.foco > 0.3) dejado = elegido;
      elegido = codigo && piezas[codigo] ? codigo : null;
      if (elegido) {
        const p = piezas[elegido], lado = p.d.lado * 1.5;
        p.sombra ??= sombrear(lado, lado, silueta(p.bordes, centroDe(p), lado));
      }
      volar(yaEsta);
      despertar();
      if (elegido) await afinar(elegido);
    },
    adelantar(codigo) { if (piezas[codigo]) afinar(codigo); },
    mirar(x, y) {
      const codigo = x == null ? null : queHay(x, y);
      if (codigo !== mirado) { mirado = codigo; despertar(); }
      return codigo;
    },
    girar(dx, dy) {
      mano.metaGiro -= dx;
      mano.metaAltura = Math.max(-22, Math.min(32, mano.metaAltura + dy));
      despertar();
    },
    alFrente() {
      sinVueltas();
      mano.metaGiro = mano.metaAltura = 0;
      despertar();
    },
    mecer(si) { vaiven = si && !quieto; pedir(); },
    ver(si) { visible = si; if (si) pedir(); },
    redibujar: despertar,
    cerrar() {
      cerrado = true;
      canvas.removeEventListener("webglcontextrestored", despertar);
      cancelAnimationFrame(cuadro);
      vuelo?.stop();
      entrada?.stop();
      escena.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); });
      for (const t of [pais, tinta, ...Object.values(piezas).flatMap((p) => [p.propios.cerca.value, p.sombra?.material.uniforms.tinta.value])]) soltar(t);
      pixel.dispose();
      render.dispose();
    },
  };
}
