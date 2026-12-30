/* La petición no se puede atender tal como llegó. Las rutas responden 400 (o el estado indicado) con este mensaje. */
export class ErrorEntrada extends Error {
  constructor(mensaje, estado = 400) {
    super(mensaje);
    this.name = "ErrorEntrada";
    this.estado = estado;
  }
}

/* PostgreSQL no está disponible. Las rutas responden 503 sin contar el motivo. */
export class ErrorBD extends Error {
  constructor(causa) {
    super(causa?.message || "Fallo de la base de datos", { cause: causa });
    this.name = "ErrorBD";
    this.code = causa?.code;
  }
}
