# Marco metodológico

El trabajo sigue las etapas de CRISP-DM: entender el problema, entender y preparar los datos, modelar, evaluar y desplegar. Este documento explica **por qué** se decidió cada cosa. El cómo está en los documentos que enlaza.

## 1. Datos

Detalle en [Datos](alpa/datos.md) y [Fuentes](fuentes_datos.md).

| Decisión | Por qué |
|---|---|
| Una fuente oficial por tema, sin mezclar cifras equivalentes | Mezclarlas impide decir de dónde sale un número |
| Descargar todo de nuevo y reemplazar cada tabla en una transacción | Las entidades corrigen años anteriores; agregar solo lo nuevo deja errores viejos |
| Rendimiento = producción ÷ área cosechada, después de sumar semestres | Promediar o sumar rendimientos de dos cosechas da cifras imposibles |
| El dato que falta queda vacío, con su razón | Un cero o un promedio se confunde con una medición |
| Clima municipal estimado con satélite, normales del IDEAM y altitud | Pocos municipios tienen una estación con serie abierta y completa |
| Error del clima medido en estaciones que no participan en el cálculo | Es la única forma de saber cuánto se equivoca donde no hay estación |

## 2. Pronóstico

Detalle en [Modelo de pronóstico](modelo_pronostico.md).

| Decisión | Por qué |
|---|---|
| Un modelo por horizonte, a uno y dos años | Encadenar pronósticos acumula el error y lo esconde |
| Predecir el cambio frente al último rendimiento | Obliga al modelo a justificar cualquier diferencia con la referencia |
| Solo variables conocidas al emitir el pronóstico | Usar la lluvia del año que se pronostica daría un error que en la práctica no se logra |
| Comparar siempre con repetir la última cifra, en los mismos casos | Es lo que haría cualquiera sin modelo; un R² alto no demuestra nada si esa regla también lo tiene |
| Calibrar el rango solo con las cifras que cambiaron | El 56 % se repite; incluirlas da un rango demasiado estrecho donde más importa |
| El Niño como escenario y no en el valor central | Con siete años de producción su efecto no se distingue del de cada año |
| Publicar versiones completas y poder volver a la anterior | Una cifra mostrada debe poder rastrearse a su entrenamiento |

**Validación.** Para cada año de prueba, el modelo se entrena solo con lo anterior. Los parámetros se eligieron con 2022 a 2024 y las métricas publicadas son de 2025. Una salvedad: los resultados de 2025 estaban a la vista mientras se comparaban diseños, así que pueden ser algo optimistas. La prueba limpia será la EVA de 2026.

## 3. Prioridad de revisión

`Revisar` si el extremo alto del rango queda por debajo del último rendimiento conocido; `Monitorear` si no; `Sin evidencia` si falta un dato para decidir. Es deliberadamente exigente: señala pocos casos y con alta confianza. **Es una propuesta**: el equipo debe validarla con personal técnico del piloto antes de llamarla definitiva.

## 4. El Niño y la lluvia

`validate/lluvia_enso.py` compara la lluvia de cada región con la normal en los meses de El Niño, La Niña y neutros. La significancia sale de correr la serie de fases en el tiempo, no de un ANOVA: los meses de un mismo episodio y los municipios vecinos no son datos independientes, y tratarlos así vuelve significativa casi cualquier diferencia. Resultados en la [guía de validación](validation_guide.md#4-el-niño-cambia-la-lluvia).

## 5. Asistente

El modelo de lenguaje no conoce los datos ni escribe consultas. Elige entre consultas preparadas, y su respuesta debe salir de lo que devuelven. Si no hay dato, lo dice. No guarda las conversaciones.

## 6. Calidad

- Una prueba automática por cada regla que podría romperse sin que se note: corte temporal, códigos con cero inicial, permisos, vacíos.
- Las migraciones se prueban desde cero y sobre una réplica del esquema desplegado, en PostgreSQL 15, 16 y 17.
- `validate.auditar_nulos` falla si aparece un vacío sin explicación.
- Las pruebas corren en cada cambio.
