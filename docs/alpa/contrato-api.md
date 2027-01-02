# Contrato de la API del pronóstico

Lo acuerdan producto (tarjeta de revisión), datos (versión y procedencia) y plataforma (rutas). Si cambia un campo, el PR lo dice y lo revisan los tres. La especificación completa de las rutas está en `/api/openapi`.

## Recorrido

1. `GET /api/municipios` → `[{ id, nombre, departamento }]`, solo municipios con pronóstico.
2. `GET /api/cultivos?muni=<DIVIPOLA>` → `[{ id, nombre, ciclo }]`, solo cultivos con pronóstico en ese municipio.
3. `POST /api/prediccion` con `{ id_municipio, id_cultivo, anio }`.

`id_municipio` es el código DIVIPOLA **como texto de cinco dígitos**: enviado como número pierde el cero inicial (`05001` → `5001`) y se rechaza. `id_cultivo` y `anio` son enteros; también se aceptan como texto (`"87"`).

## Respuestas de `/api/prediccion`

| Caso | HTTP | Cuerpo |
|---|---|---|
| Hay pronóstico | 200 | pronóstico, evidencia y prioridad |
| Combinación sin pronóstico, o municipio o cultivo que no existe | 200 | `sin_datos: true` y `motivo` |
| Entrada inválida | 400 | `error` con el motivo |
| Cuerpo demasiado grande | 413 | `error` con el motivo |
| PostgreSQL no disponible | 503 | `error` genérico y `request_id` |
| Cualquier otro fallo | 500 | `error` genérico y `request_id` |

Nunca se rellena un valor que falte. El detalle de un fallo queda en el registro del servidor con el mismo `request_id`.

### Pronóstico

| Campo | Contenido |
|---|---|
| `municipio`, `cultivo`, `anio` | la combinación consultada |
| `yhat`, `low`, `high` | rendimiento esperado y rango probable del 90 %, en t/ha |
| `escenarios[]` | `escenario` (`Neutral`, `El Niño`, `La Niña`), `yhat`, `low`, `high` |
| `historia[]` | `anio`, `real` (producción ÷ área cosechada; `null` si no hubo cosecha) y `backtest` |
| `ultimo_real` | último rendimiento publicado en la EVA: `{ anio, valor }` o `null`. Si su año es posterior a `referencia_anio`, el modelo no lo usó: salió después de entrenarlo (`metricas.anios_datos` de `/api/modelo`), o el rendimiento o el área parecen un error de reporte |
| `variabilidad` | cuánto ha variado el rendimiento, sin contar lo publicado después de la referencia; `null` con menos de tres años |
| `precision_cultivo` | error mediano (un decimal) y cobertura del rango, en %, en pruebas a un año y solo en los casos en que la cifra cambió frente al año anterior; `null` con menos de veinte. Un pronóstico a dos años de la última cosecha con que se entrenó el modelo (`metricas.anios_datos`) falla más: lo medido está en `metricas.a_dos_anios` de `/api/modelo` |

### `evidencia`

| Campo | Contenido |
|---|---|
| `version_modelo` | versión activa en `model_version` |
| `fecha_corte` | `YYYY-MM-DD`: hasta cuándo había información al hacer el pronóstico. No es el año pronosticado |
| `unidad` | siempre `t/ha` |
| `fuentes[]` | `nombre`, `fecha_disponible` (`YYYY-MM-DD`), `fecha_es_consulta` y `referencia`. `fecha_es_consulta` es `true` si la fuente no declara versión: la fecha es la del día en que se consultó y la interfaz dice «consultada el…» en lugar de «disponible el…» |

Lo que la versión no registró llega como `null` o lista vacía.

### `prioridad_revision`

| `nivel` | Cuándo |
|---|---|
| `revisar` | `high` es menor que `referencia_t_ha`: ni el límite superior del pronóstico alcanza el rendimiento observado de referencia |
| `monitorear` | hay evidencia completa y no se cumple lo anterior |
| `sin_evidencia` | falta la versión, el corte, la procedencia, la referencia o el rango. `motivo` dice qué falta y `referencia_t_ha` es `null` |

`referencia_t_ha` es el último rendimiento observado que el modelo aceptó y que ya se conocía en la fecha de corte, y `referencia_anio` su año. La guarda el entrenador en `pred_pronostico`; la API no la deduce. Puede ser distinta de `ultimo_real`, que es el último valor de la EVA tal como se publicó, aunque el modelo no lo haya usado porque el rendimiento o el área parecen un error de reporte.

**Todo cambio esperado se calcula frente a `referencia_t_ha`**, en esta ruta y en `/api/prioridades`, `/api/comparativo`, `/api/mapa` y `/api/cultivo`. Compararlo con una cifra descartada daría cambios absurdos. Sin referencia no hay cambio.

`referencia_anio` puede ser de varios años atrás si el municipio dejó de reportar ese cultivo. Por eso aparece también en `motivo` y la interfaz debe mostrarlo.

**Condición para que haya prioridad:** el entrenador tiene que guardar `fecha_corte` y `fuentes` en `model_version`, y `referencia_t_ha` y `referencia_anio` en `pred_pronostico`. En una versión que no los tenga, todos los pronósticos responden `sin_evidencia`.

La prioridad ordena qué revisar primero. No es una alerta agronómica ni una recomendación, y **la regla está pendiente de validar con un técnico** antes de presentarla como definitiva.

## Qué revisar primero: `GET /api/prioridades`

`?departamento=<dos dígitos>&cultivo=<id_cultivo>&anio=<año>&area_min=<hectáreas>&lista=<prioridad o sequia>&limite=<1 a 100>`, todos opcionales. Sin `anio` busca en todos los años con pronóstico y sin `limite` devuelve veinte filas. Un parámetro inválido responde 400.

| Campo | Contenido |
|---|---|
| `conteo` | cuántos pronósticos neutrales hay con ese filtro: `revisar`, `monitorear`, `sin_evidencia` y `total` |
| `lluvia_hasta` | último mes con lluvia cargada: `{ anio, mes }`; `null` si no hay, y entonces no se sabe qué municipios tienen sequía |
| `filas[]` | `municipio`, `cultivo`, `anio`, `yhat`, `low`, `high`, `ultimo_real` y `prioridad_revision`, igual que en `/api/prediccion` |
| `filas[].cambio_pct` | cambio esperado frente a `referencia_t_ha`, en % |
| `filas[].area` | área cosechada más reciente: `{ ha, anio }` o `null` |
| `filas[].sequia` | lluvia reciente (SPI-3) en el último mes cargado: `{ spi_3, clase, anio, mes }` o `null` |

**Es un orden, no un puntaje.** Primero van los que cumplen la regla de `revisar` y después los de mayor caída esperada. El área y la lluvia reciente son contexto: ni cambian el orden ni entran en la regla. Los pronósticos sin evidencia suficiente se cuentan, pero no aparecen en `filas`. Si `conteo.revisar` es 0, la interfaz lo dice y muestra los que más bajarían.

`area_min` deja solo los cultivos cuya última área cosechada llega a esas hectáreas, y `conteo` cuenta con ese filtro.

**Cultivos en municipios con sequía: `lista=sequia`.** Trae los mismos campos, solo de los municipios con un SPI-3 de −1 o menos en el último mes con datos: primero los de sequía extrema (−2 o menos) y, dentro de cada nivel, los de más área. Sin `anio` usa el próximo sin cifra oficial. Es la lluvia observada, **no un pronóstico de pérdida**, y no cambia la regla: `prioridad_revision` dice lo mismo que en la otra lista y en `/api/prediccion`.

## Precios mayoristas de cada día: `/api/precios`

Precio por kilo en pesos en las centrales de abastos (SIPSA, DANE). **Es el precio en la central, no el que recibe quien produce**, y toda pantalla que lo muestre lo dice, con la fecha del dato.

| Ruta | Qué trae |
|---|---|
| `GET /api/precios` | último precio de cada producto en cada mercado. Filtros opcionales: `buscar` (palabras del nombre, sin importar tildes), `grupo`, `departamento` (dos dígitos), `mercado`, `producto`, `orden` (`producto`, `sube`, `baja` o `precio`) y `limite` (1 a 200; 30 si falta) |
| `GET /api/precios/filtros` | productos, grupos, departamentos y mercados con precios recientes |
| `GET /api/precios/serie?producto=&mercado=&dias=` | último precio, historia (`dias` de 7 a 4000; 90 si falta) y pronóstico de esa serie; `sin_datos: true` si no existe |
| `GET /api/precios/informe?fecha=` | lo que más cambió ese día y en la semana, dónde está más barato y qué precios conviene confirmar |

| Campo | Contenido |
|---|---|
| `fecha`, `precio`, `minimo`, `maximo` | el día del dato, su promedio y su rango; `minimo` y `maximo` son `null` si el DANE no los publicó |
| `cambio_dia`, `cambio_semana`, `cambio_mes` | `{ pct, fecha }` frente al último precio de los 7 días anteriores, de hace 7 a 14 días y de hace 30 a 45. Fuera de esos plazos es `null`: ya no sería un cambio del día, la semana o el mes |
| `informe.por_confirmar[]` | todos los precios que se alejan de `promedio_45d`, el promedio de los 45 días anteriores en ese mercado, más de lo que suelen variar (tres desviaciones), del más inusual al menos. La página muestra diez y dice cuántos son |
| `actualizacion` | `{ fecha, dias_habiles, atrasado }`: día del último boletín, de cualquier producto y mercado, y si pasaron más de tres días hábiles. No descuenta festivos, y por eso admite tres |
| `dias_sin_reportar` | en la serie, cuántos días van desde su último precio hasta el último boletín. Con más de 7, la página dice que ese mercado dejó de reportar ese producto |
| `pronostico.dias[]` | hasta diez días de lunes a viernes, sin el 1 de enero, el 25 de diciembre ni el jueves y viernes santos: `precio`, `low` y `high`, `confianza` y `sin_cambio` |
| `pronostico.modelo_desde` | desde qué día hábil se usa el modelo con ese producto; `null` si nunca. Los días anteriores repiten el último precio |
| `pronostico.prueba` | cómo le fue en las pruebas a lo que se publica: `error_pct` frente a `sin_cambio_pct`, que es el de repetir siempre el último precio, y `dentro_del_rango_pct`. El rango busca contener el precio 8 de cada 10 veces; cuántas lo logró sale de aquí, nunca de un texto fijo |

Una serie que lleva más de 30 días sin reportarse no sale en la lista, pero su historia se puede pedir.

**`sin_cambio: true` no es un pronóstico.** Donde el modelo no mejora al menos 5 % la suposición de que el precio no cambia, se publica el último precio con confianza `baja`, y la interfaz lo dice. `pronostico.error` trae los dos errores medidos para ese producto: el del modelo y el de esa suposición.

Con la base sin precios, o sin la migración que crea sus tablas, estas rutas responden 200 con listas vacías.

## Insumos en pesos: `/api/insumos`

Precio promedio mensual de insumos, jornales, arriendos y servicios agrícolas en cada departamento (SIPSA-I, DANE), desde 2018. No es el índice de la UPRA que trae `/api/economia`: ese dice cuánto cambia el precio, no cuánto vale.

| Ruta | Qué trae |
|---|---|
| `GET /api/insumos` | último precio de cada insumo. Filtros opcionales: `buscar`, `tipo`, `departamento` (dos dígitos) y `limite` (1 a 200; 30 si falta) |
| `GET /api/insumos/filtros` | tipos y departamentos con precios recientes |
| `GET /api/insumos/serie?insumo=&departamento=` | historia mensual en ese departamento y último precio en cada uno; `sin_datos: true` si no existe |

| Campo | Contenido |
|---|---|
| `minimo`, `maximo` | el más bajo y el más alto entre los departamentos que lo reportaron en `mes`; con `departamento`, los dos son su precio |
| `cambio_anual` | `{ pct, mes }` frente al mismo mes del año anterior; `null` sin ese dato o si no se pide un departamento |
| `marcas` | cuántas marcas promedia el precio. Si cambian, cambia el promedio aunque ninguna haya subido |
| `comparacion[]` | de más barato a más caro. Cada uno lleva su `mes`: no todos reportan a la vez |

Son pesos de cada mes, sin descontar la inflación, y la interfaz lo dice. Un insumo que lleva más de doce meses sin precio no sale en la lista, pero su historia se puede pedir.

`recorte_meses`, en `/api/insumos/serie` y `/api/precios/serie`, dice cuántos meses de historia lleva la copia incluida en el despliegue (`docs/alpa/vercel.md`); es `null` si se lee una base completa.

## Tablas para Excel: `?formato=csv`

`/api/prioridades`, `/api/precios`, `/api/precios/serie`, `/api/insumos` y `/api/insumos/serie` entregan con `formato=csv` la misma tabla en un archivo, con el mismo filtro y sin límite de filas. Lleva punto y coma entre columnas, coma decimal y marca BOM: así Excel en español la abre bien. Un texto que empieza por `=`, `+`, `-` o `@` sale con un apóstrofo delante para que no se ejecute como fórmula. Si se pide el archivo de una serie que no existe, la respuesta es 404 con `{ error }`.

## Otras rutas

**`GET /api/modelo`** trae `anio_oficial`, el último año con cifras de la EVA, y `anio_proximo`, el que está en curso o, si no tiene pronóstico, el más cercano que quede sin cifras oficiales. Es el año con el que abren Inicio, Explorar datos y Predicción, y el que usan `/api/mapa`, `/api/cultivo` y el asistente si no se pide otro. «Qué revisar primero» abre con todos los años.

**`GET /api/mapa`** trae por municipio (`id` es su código DIVIPOLA) el cambio mediano esperado, cuántos de sus cultivos bajan o suben más de 3 % (`bajan`, `suben`) y, en `sequia`, la lluvia del último mes con datos en todos los municipios, tengan pronóstico o no: `{ anio, mes, puntos: [{ id, spi_3, nivel, … }], resumen }`. Hay sequía con un SPI-3 de −1 o menos y es extrema con −2 o menos, con la misma cuenta que Power BI. Es lluvia observada, no un pronóstico. `sequia` es `null` si no hay datos de lluvia.

**`GET /api/departamentos`** → `{ anio, departamentos: [{ id, nombre, municipios, cultivos, area_ha, toneladas, principales }] }`: qué se cosechó más en cada departamento en el último año de la EVA. `principales` trae los seis primeros por área y los seis primeros por toneladas, con su lugar en cada lista. `municipios` son los que reportaron alguna cosecha ese año. Un departamento sin cosechas reportadas sale con `cultivos: 0` y la lista vacía.

**`POST /api/recomendacion`** con `{ id_municipio, id_cultivo }` → aptitud del suelo y cuánto ha llovido en la región del municipio con la fase actual de El Niño o La Niña. La región se asigna por departamento completo. Donde la diferencia no es concluyente, lo dice. Ya no trae calendario de siembra: no tenía una fuente comprobable.

**`GET /api/catalogo`** → `[{ id, titulo, entidad, uri, filas, periodo, fecha_disponible }]`. Primero van las fuentes que el ETL registró en `fuente_dato`, donde `filas` son las descargadas de la fuente y, en los precios de cada día, las que hay cargadas. Las que aún no estén allí salen de una lista fija, con las filas de su tabla y `periodo` y `fecha_disponible` en `null`. Los datos marcados como sintéticos no cuentan: una tabla que solo tenga de esos aparece con `filas: 0`. Con PostgreSQL caído responde 200 con la lista fija y `filas: null`, que significa «no se sabe», no cero.

**`GET /api/estado`** → `{ atrasadas, fuentes: [{ id, titulo, entidad, uri, periodo, dato_hasta, consultada, frecuencia, estado }] }`: hasta cuándo llega cada fuente, cuándo la consultó Alpa y si ya debería haber un dato más nuevo. Se marca `atrasada` a los tres días hábiles sin precios de cada día, a los 90 días del último mes publicado y a los 635 del último año de cosechas, porque las de un año salen hacia septiembre del siguiente. `estado` es `null` en lo que no se repite (el censo de 2014) o cambia sin fecha fija (los mapas de suelo). `/api/health` sigue diciendo solo si el servicio responde, que es lo que necesita un monitor.

**`POST /api/chat`** con `{ messages }` → `{ reply }`, y `fuera_de_tema: true` si la pregunta no es del tema. El servidor **no guarda la conversación**: el navegador envía los mensajes anteriores en cada pregunta. Cada pregunta tiene 50 segundos en total (`CHAT_PLAZO_MS`); si el modelo de lenguaje no responde en ese tiempo, la respuesta es 502.

**Límite del asistente.** `CHAT_LIMIT_IP_DIA` (20) es por visitante y `CHAT_LIMIT_GLOBAL_DIA` (500) es el total del día; con 0 el asistente queda cerrado. Las preguntas rechazadas por el límite de un visitante no gastan el total. El visitante se identifica solo por `x-real-ip`:

- En Vercel lo escribe la plataforma. En la ECS lo sobrescribe el proxy, así que **el puerto de la web no debe quedar abierto a Internet sin él**: quien llegue directo podría inventarlo.
- `x-forwarded-for` no se usa, porque el cliente puede añadirle valores.
- Si no llega `x-real-ip`, todos los visitantes comparten un mismo cupo.

**Retirada:** `POST /api/simular`. Sumaba efectos fijos que no salían del modelo y podían contradecirlo (con El Niño llevaba 0,5 t/ha a cero). El efecto de El Niño y La Niña está en `escenarios[]`.

## Ejemplos

Con cifras inventadas, **no son evidencia del concurso**. Cada archivo trae la petición, el código HTTP y la respuesta exacta:

- [`prediccion-disponible.json`](ejemplos/prediccion-disponible.json)
- [`prediccion-sin-datos.json`](ejemplos/prediccion-sin-datos.json)
- [`prediccion-falla-bd.json`](ejemplos/prediccion-falla-bd.json)
- [`insumo-serie.json`](ejemplos/insumo-serie.json)

Las pruebas los comparan con la API real, así que no pueden quedar desactualizados. Para reproducirlos en la interfaz:

```bash
docker compose up -d db
python -m load.migrate
python -m load.semilla_prueba      # datos sintéticos; solo en una base local y vacía
cd web && npm ci && npm run dev
```

La semilla trae los cuatro casos para maíz: Espinal (`monitorear`), Saldaña (`revisar`), Flandes (`sin_datos`) e Ibagué (`sin_evidencia`). Flandes no sale en la lista de la interfaz, que solo ofrece municipios con pronóstico: su caso se prueba llamando a la API. Para ver el fallo de la base: `docker compose stop db`.

En la semilla son sintéticos todos los rendimientos, el clima, los precios y las métricas. Son reales los códigos, nombres y coordenadas aproximadas de los municipios.

Los precios de cada día dependen de la fecha de hoy, así que no tienen ejemplo. Las pruebas de la web reemplazan los precios diarios y los de insumos por los de `web/tests/precios.sql`, también sintéticos. Solo lo hacen en una base que tenga la semilla.

## Pruebas

```bash
cd web
npm run build && npm test                              # contra la base con la semilla (variables DB_*)
BASE_URL=https://… npm run test:api                    # prueba de humo de un servidor publicado
BASE_URL=https://… npm run test:api -- --bd-caida      # con PostgreSQL detenido
```
