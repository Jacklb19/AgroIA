import { CACHE_5_MIN, anioDe, divipola, entero, parametros, redondear, ruta } from "@/lib/api";
import { consultar } from "@/lib/db";
import { REFERENCIA, REFERENCIA_ANIO, ULTIMO_REAL, VERSION_ACTIVA, titulo, ultimoReal } from "@/lib/modelo";

const MAX_FILAS = 6;

/* Pronóstico (escenario neutral) del mismo cultivo en los municipios del departamento. Devuelve los seis mejores e
   incluye siempre el municipio consultado. */
export const GET = ruta("comparativo", async (request) => {
  const q = parametros(request);
  const muni = divipola(q.get("muni"), "muni");
  const cultivo = entero(q.get("cultivo"), "cultivo");
  const anio = anioDe(q.get("anio"));

  const filas = await consultar(`
    WITH dep AS (SELECT id_departamento, nombre_departamento FROM dim_municipio WHERE id_municipio = $1)
    SELECT m.id_municipio, m.nombre_municipio, dep.nombre_departamento, p.rendimiento_predicho AS yhat,
           ${REFERENCIA} AS referencia, ${REFERENCIA_ANIO} AS referencia_anio, ${ULTIMO_REAL} AS ultimo_real
    FROM pred_pronostico p
    JOIN dim_municipio m ON m.id_municipio = p.id_municipio
    JOIN dep ON dep.id_departamento = m.id_departamento
    WHERE p.id_version = ${VERSION_ACTIVA} AND p.tipo = 'pronostico' AND p.escenario = 'Neutral'
      AND p.id_cultivo = $2 AND p.anio = $3
    ORDER BY p.rendimiento_predicho DESC, m.id_municipio
  `, [muni, cultivo, anio]);

  const todas = filas.map((r) => ({
    id: r.id_municipio.trim(),
    municipio: titulo(r.nombre_municipio),
    rendimiento: redondear(r.yhat),
    cambio_pct: r.referencia ? redondear((r.yhat / r.referencia - 1) * 100, 1) : null,
    referencia_t_ha: redondear(r.referencia),
    referencia_anio: r.referencia_anio,
    ultimo_real: ultimoReal(r.ultimo_real),
    actual: r.id_municipio.trim() === muni,
  }));
  const posicion = todas.findIndex((f) => f.actual) + 1;
  const visibles = posicion > MAX_FILAS ? [...todas.slice(0, MAX_FILAS - 1), todas[posicion - 1]] : todas.slice(0, MAX_FILAS);

  return {
    fromDB: true,
    departamento: filas[0] ? titulo(filas[0].nombre_departamento) : null,
    total: todas.length,
    posicion: posicion || null,
    filas: visibles,
  };
}, { cache: CACHE_5_MIN });
