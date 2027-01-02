"use client";
import { PILOTO } from "./contenido";
import useConsulta from "./useConsulta";

/* El cultivo del caso piloto y su pronóstico para `anio`; vacíos mientras llegan o si no están en los datos. */
export default function usePiloto(anio) {
  const cultivo = useConsulta(`/api/cultivos?muni=${PILOTO.municipio}`).datos?.find?.((c) => PILOTO.cultivo.test(c.nombre)), hay = cultivo && anio;
  const { datos: pronostico } = useConsulta(hay ? "/api/prediccion" : null, hay ? { id_municipio: PILOTO.municipio, id_cultivo: cultivo.id, anio } : undefined);
  return { cultivo, pronostico };
}
