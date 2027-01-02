# Modelo de pronóstico de rendimiento

Código: `models/train_pronostico.py` (entrena) y `models/versiones.py` (publica y revierte).
Tablas: `model_version` (nombre `xgboost_pronostico`) y `pred_pronostico`.

## Qué entrega

Para cada cultivo cosechado en un municipio en 2024 o 2025, el rendimiento esperado de 2026 y 2027 en toneladas por hectárea
cosechada, con:

- un rango del 90 %;
- tres escenarios: año neutral, El Niño y La Niña;
- los tres grupos de variables que más movieron ese pronóstico;
- el último rendimiento conocido, con su año, que sirve de referencia para la prioridad de revisión.

Son 16.269 combinaciones de municipio y cultivo. Las que llevan dos años sin cosecha reportada no se pronostican.

## Qué tan bueno es

Medido en 2025, un año que el modelo no conocía. Las tres filas de cada bloque usan los mismos casos.

| Un año adelante | Casos | Error medio (MAE, t/ha) | Error cuadrático (RMSE, t/ha) |
|---|---:|---:|---:|
| **Todas las cifras** | | | |
| Modelo | 15.355 | 0,762 | **3,215** |
| Repetir la última cifra | 15.355 | **0,743** | 3,608 |
| Mediana histórica | 15.355 | 1,632 | 4,994 |
| **Solo las cifras que cambiaron** | | | |
| Modelo | 6.747 | **1,669** | **4,828** |
| Repetir la última cifra | 6.747 | 1,691 | 5,444 |
| Mediana histórica | 6.747 | 2,189 | 5,653 |

A dos años, con 14.864 casos: modelo 1,332 de MAE y 4,258 de RMSE; repetir la última cifra, 1,242 y 4,661.

El rango del 90 % contuvo el valor real en el 96,8 % de los casos de 2025. Lo exigente son las cifras que cambiaron, y ahí
depende del año:

| Pronóstico | Todas las cifras | Solo las que cambiaron |
|---|---:|---:|
| 2023, a un año | 95,5 % | 90,7 % |
| 2024, a un año | 94,6 % | **82,9 %** |
| 2025, a un año | 96,8 % | 92,7 % |
| 2025, a dos años | 93,9 % | 88,6 % |

En 2024 el rango se quedó corto: uno de cada seis cambios cayó por fuera, cuando debía ser uno de cada diez. En Power BI estas
cifras están en `v_metricas_modelo` y `v_cobertura_modelo`.

**Cómo leerlo.** El 56 % de los rendimientos de 2025 es idéntico al anterior. Repetir la última cifra acierta por completo en
esos casos y por eso gana en error medio. El modelo reduce cerca de un 11 % el error cuadrático, que pesa más los errores
grandes, y agrega algo que la repetición no da: un rango con cobertura medida. No es un modelo que "acierta más que nadie", y no
debe presentarse así.

## Datos

- **Objetivo:** producción entre área cosechada de `fact_produccion_agricola`, 2019 a 2025. Si un cultivo tiene varias filas en
  un año (semestres o variedades), se suman antes de dividir.
- **Se descarta como error de reporte:**
  - un rendimiento a más de 3,5 desviaciones robustas (MAD, en logaritmo) de la mediana del cultivo, o mayor de 500 t/ha;
  - un año en que el área cae por debajo del 40 % del máximo de la serie y el rendimiento supera 2,5 veces el de sus años
    normales, como el arroz de Puerto Concordia entre 2022 y 2024.
- Los umbrales salen solo de los años anteriores al que se pronostica.
- La tabla de arriba tampoco cuenta esas cifras cuando aparecen en el año de prueba. Son 95 casos: con ellos, el error de 2025
  sería 0,814 de MAE y 3,558 de RMSE para el modelo, y 0,795 y 3,922 para repetir la última cifra. La ventaja se mantiene.
- Con datos marcados como sintéticos el entrenamiento se detiene.

## Variables

Todas se conocían al emitir el pronóstico. XGBoost admite valores faltantes: ninguno se rellena.

| Grupo | Variables | Peso |
|---|---|---:|
| Historia del cultivo allí | promedio, mediana, uno y dos años antes, variación, años con dato, antigüedad del último | 28 % |
| El cultivo en el país | mediana histórica y del último año, ciclo, cultivo | 24 % |
| El cultivo en el departamento | mediana histórica y del último año, departamento | 24 % |
| Área cosechada | la del último año | 8 % |
| Aptitud del suelo (UPRA) | porcentaje del municipio con aptitud alta y no apto | 7 % |
| Ubicación | latitud, longitud, altitud | 6 % |
| Clima habitual | lluvia y temperatura normales, 1991-2020 | 4 % |

El peso es la parte media del aporte (SHAP) de cada grupo en los pronósticos de 2026. Mide cuánto usa el modelo cada grupo, no
qué causa el rendimiento.

## Cómo funciona

1. **Punto de partida:** el último rendimiento observado. El modelo aprende el cambio, en logaritmo, frente a esa cifra.
2. **Un modelo por horizonte:** el de 2027 se entrena para saltar dos años. No usa el pronóstico de 2026 como si fuera un dato.
3. **Valor central:** pérdida absoluta con todas las cifras. Se aplica el 70 % del cambio estimado (`ALPHA`).
4. **Rango:** cuantiles 5 % y 95 % ajustados solo con las cifras que cambiaron, ensanchados según el error de los años de
   validación (predicción conforme). Con todas las cifras, la repetición parecía certeza y el rango cubría apenas el 85 %.
   Cada año se calibra solo con errores que ya se conocían al emitir su pronóstico. Si el valor central cae por fuera de los
   cuantiles, el rango se extiende hasta él antes de ensancharlo: siempre queda margen a los dos lados.
5. **Escenarios:** al valor central y a su rango se les suma el efecto que tuvo el índice ONI en los años de la EVA (ONI de +1
   y de −1).

### El Niño y La Niña casi no mueven el pronóstico

La diferencia mediana entre un escenario y el año neutral es cero, y rara vez pasa del 2 %. Hay siete años de EVA, muchas cifras
repetidas y muy pocos episodios distintos: los datos no permiten medir un efecto mayor. **Eso no significa que El Niño no afecte
los cultivos.** Significa que este modelo no puede demostrarlo. Por eso la fase de El Niño y la sequía observada se muestran aparte.

También se probó agregar el clima del año (lluvia, sequía y temperatura) y no mejoró la validación. Un análisis de panel con
efectos fijos apunta a pérdidas de maíz de −4,7 % (± 7,6) con sequía todo el año y de −5,2 % (± 4,4) por cada grado adicional: van en
la dirección esperada, con demasiada incertidumbre para usarlas en el pronóstico.

## Validación

Para cada año de 2022 a 2025 se entrena con lo que se conocía antes, incluida la limpieza, y se pronostica ese año. 2022 solo
calibra el rango de los siguientes.

Los parámetros se eligieron con 2022-2024. Los resultados de 2025 estaban a la vista mientras se comparaban diseños, así que
2025 no es una prueba completamente ciega. La primera será la EVA de 2026: el pronóstico ya quedó emitido, con su fecha de corte.

## Prioridad de revisión

- **Revisar:** el límite superior del rango queda por debajo del último rendimiento conocido.
- **Monitorear:** hay evidencia suficiente y no se cumple lo anterior.
- **Sin evidencia:** falta la referencia, el rango, una fuente o la fecha de corte.

Con un rango honesto, `revisar` aparece en 8 de 32.538 pronósticos. En el piloto todo queda en `monitorear`. La regla es la del
contrato (`docs/alpa/contrato-api.md`) y falta que el equipo la valide con un técnico agrícola antes de darla por definitiva.

## Uso

```bash
python -m models.train_pronostico            # entrena y evalúa, no escribe
python -m models.train_pronostico --write    # además publica la versión y la activa

python -m models.versiones listar
python -m models.versiones activar 3         # vuelve a una versión anterior

# Sin acceso a la base, por ejemplo en ModelArts
python -m models.versiones exportar datos/
python -m models.train_pronostico --datos datos/ --salida version/
python -m models.versiones publicar version/
```

Publicar revisa unidades, llaves, nulos y que cada rango contenga su valor central. Si algo falla no se escribe nada y sigue
activa la versión anterior. Cada versión guarda sus fuentes, la fecha de corte, el commit y, si vino de ModelArts, la instancia que la
entrenó.
Cómo hacerlo en Huawei Cloud: [Entrenar en ModelArts](alpa/modelarts.md).
