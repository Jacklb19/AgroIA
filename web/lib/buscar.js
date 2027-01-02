/* Buscar por nombre como lo escribe la gente: con o sin tildes, mayúsculas, puntos o artículo. */

const llano = (t) => t.normalize("NFD").replace(/\p{M}|\./gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sinArticulo = (t) => t.replace(/^(el|la|los|las) /, "");

/* Lo que hay en `lista` con ese texto: primero lo que se llama igual, luego lo que empieza así, lo que tiene otra palabra que empieza
   así y, al final, lo que solo lo lleva adentro. En cada grupo se respeta el orden que traía. */
export function buscarEn(lista, texto, nombre = (x) => x) {
  const escrito = llano(texto), grupos = [[], [], [], []];
  if (!escrito) return lista;
  for (const x of lista) {
    const n = llano(nombre(x));
    if (n.includes(escrito)) grupos[n === escrito ? 0 : n.startsWith(escrito) ? 1 : n.includes(` ${escrito}`) ? 2 : 3].push(x);
  }
  return grupos.flat();
}

/* El municipio con su departamento, salvo que se llamen igual: «Bogotá, D.C.» o «San Andrés». */
export const nombreDe = ({ municipio, departamento }) => (departamento.startsWith(municipio) ? municipio : `${municipio}, ${departamento}`);

/* Qué tanto se parece lo escrito a un nombre: 0 si es igual, 1 si empieza con esas palabras completas, 2 si las lleva adentro,
   3 si empieza así y 4 si así empieza otra de sus palabras. Null si no se parece. */
function parecido(escrito, nombre, departamento) {
  if (escrito.length < 2) return null;
  const todo = `${nombre} ${departamento}`, i = ` ${todo}`.indexOf(` ${escrito}`);
  if (i < 0 || i > nombre.length) return null;
  if (escrito === nombre || escrito === todo) return 0;
  return (`${todo} `[i + escrito.length] === " " ? 1 : 3) + (i > 0);
}

/* Municipios que se llaman como lo que se escribió, también con su departamento: «el espinal», «cali», «saldana, tolima». `elegido` es
   el único que coincide mejor; si hay varios es null. `opciones` trae los primeros y `total`, cuántos hay. */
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
