/* Registro del servidor: una línea JSON por evento, con un identificador para seguir una petición.
   No se registran direcciones IP, credenciales ni el texto de las conversaciones. */

export function idPeticion(request) {
  const recibido = request?.headers?.get("x-request-id") || "";
  return /^[\w:.-]{8,80}$/.test(recibido) ? recibido : crypto.randomUUID();
}

export function log(nivel, evento, campos = {}) {
  const linea = JSON.stringify({ t: new Date().toISOString(), nivel, evento, ...campos });
  (nivel === "error" ? console.error : nivel === "aviso" ? console.warn : console.log)(linea);
}
