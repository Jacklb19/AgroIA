import { SIN_CACHE, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { ErrorBD } from "@/lib/errores";
import { log } from "@/lib/log";

/* Commit de la versión en ejecución: lo fija la imagen (APP_VERSION) o Vercel. */
const version = (process.env.APP_VERSION || process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 12);

/* 200 si la web y PostgreSQL responden, 503 si la base no está. El motivo queda solo en el registro del servidor. */
export const GET = ruta("health", async () => {
  try {
    await consultar("SELECT 1");
    return { ok: true, version };
  } catch (err) {
    if (!(err instanceof ErrorBD)) throw err;
    log("error", "health_bd", { codigo: err.code, detalle: err.message });
    return Response.json({ ok: false, version }, { status: 503, headers: { "Cache-Control": SIN_CACHE } });
  }
});
