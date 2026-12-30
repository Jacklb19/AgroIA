-- 009 · Rendimiento observado con el que se compara cada pronóstico para decidir su prioridad de revisión.
-- Lo guarda el entrenador porque solo él sabe qué valores de la EVA descartó por parecer errores de reporte.
-- Las versiones anteriores quedan sin referencia y la API responde "sin evidencia" para ellas.

ALTER TABLE pred_pronostico
    ADD COLUMN IF NOT EXISTS referencia_t_ha DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS referencia_anio SMALLINT
        CONSTRAINT pred_pronostico_referencia_valida
        CHECK ((referencia_anio IS NULL) = (referencia_t_ha IS NULL) AND referencia_anio < anio);

COMMENT ON COLUMN pred_pronostico.referencia_t_ha IS 'Último rendimiento observado que el modelo aceptó y que ya estaba disponible en la fecha de corte';
COMMENT ON COLUMN pred_pronostico.referencia_anio IS 'Año de referencia_t_ha; siempre anterior al año pronosticado';
