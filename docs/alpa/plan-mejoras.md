# Plan de mejoras

Aprobado por Steven el 30 de diciembre de 2026. Se empieza el 31 de diciembre a la 1 p. m. Cada bloque se marca aquí al terminar, con lo que se midió.

## Cómo se trabaja

1. **Traer lo que haya hecho el equipo:** `git fetch --all --prune`, revisar `main`, el PR 19 (comentarios incluidos) y las ramas nuevas, y unir en `alpa/integracion` lo que corresponda. Los PR de Dependabot se revisan aparte: casi todos parten de versiones que esta rama ya superó.
2. **Traer los datos nuevos:** `python run_prices.py` y, si salió algo, `python run_pipeline.py`. Después `python -m validate.auditar_nulos`. Desde el 30 de diciembre la página lee de Supabase: los datos nuevos y las migraciones también van allí, conectando el ETL a esa base (`load.subir` solo sirve para una base vacía).
3. **Un bloque a la vez:** código, prueba nueva, pruebas completas, commit, subida y GitHub en verde.
4. **Una revisión independiente por bloque.** Se corrige y se repite hasta que no queden fallos.
5. **Publicar** en Vercel sin las opciones `DB_COPIA` (`docs/alpa/vercel.md`), correr `npm run test:api` contra la página y mirarla en escritorio y en teléfono.
6. `main` solo cambia por PR, y lo fusiona el equipo.

## Orden

Primero lo que más se nota en una demostración del concurso.

### 1. Mapa de sequía en Inicio

**Hecho el 31 de diciembre de 2026.** 675 de 1.122 municipios en sequía en noviembre, 222 de ellos extrema: la misma cuenta en la página, en SQL y en Supabase, y la misma regla de Power BI. San Andrés y Providencia van en un recuadro. Dice qué pasa sin datos y con la base caída.

**Por qué.** El mapa de hoy muestra el cambio mediano del rendimiento y sale «estable» en los 1.102 municipios. La sequía sí distingue: en noviembre de 2026, 675 de los 1.122 municipios tenían un SPI-3 de −1 o menos, y 222 estaban en sequía extrema.

- `/api/mapa` agrega por municipio el último SPI-3, su clase y su mes. Hoy solo trae los que tienen pronóstico: la sequía va para los 1.122.
- `ColombiaMap` recibe qué dibujar. Inicio abre en «Sequía», con un botón para ver «Pronóstico».
- Color y forma, para que se entienda sin ver el color. Leyenda con conteos y el mes del dato.
- Contar con la misma regla en la página, en Power BI y en el video: SPI-3 ≤ −1. `clase_spi` da 674, porque hay un municipio justo en −1,00.
- **Listo cuando:** el conteo coincide con SQL y con Power BI, y funciona sin datos y con la base caída.

### 2. «Qué revisar primero» con sequía y área

**Hecho el 31 de diciembre de 2026.** Con 20 hectáreas quedan 8.973 de los 16.269 pronósticos de 2026. Sin filtro de área, 9.848 de los 16.269 son de municipios con sequía. En la base local, con todos los datos, las dos listas tardan menos de 0,6 segundos; en la página, cerca de uno. `/api/prediccion` y `/api/prioridades` dan la misma prioridad.

**Por qué.** La regla marca 8 de 32.538 pronósticos, algunos de 12 hectáreas. En 2026, 37 caen 10 % o más, y ninguno tiene 50 hectáreas o más. El rendimiento por sí solo no ordena lo importante.

- La regla vigente no cambia: sigue siendo la única que da «Priorizar revisión», y está pendiente de validar con un técnico.
- Filtro de área mínima. Con 20 ha queda el 99 % del área y 8.973 de los 16.269 pronósticos de 2026.
- Segunda lista, «Cultivos en municipios con sequía»: SPI-3 ≤ −1, ordenada por severidad y después por área cosechada. Dice que es la lluvia observada, no un pronóstico de pérdida.
- Los mismos filtros en la dirección, en el CSV y en el OpenAPI. Actualizar `contrato-api.md`.
- **Listo cuando:** `/api/prediccion` y `/api/prioridades` siguen de acuerdo, y cada fila muestra área, sequía y sus fechas.

### 3. Asistente con precios diarios e insumos

**Hecho el 31 de diciembre de 2026, sin respuestas reales.** Tres herramientas: `precio_del_dia`, `precio_insumo` y `municipios_en_sequia`. Usan las mismas consultas que la API. Falta la clave para probarlas con un modelo de lenguaje.

**Por qué.** `buscar_precios` usa los precios mensuales. No conoce los de cada día, su pronóstico ni los insumos en pesos.

- Herramientas nuevas en `web/lib/asistente/herramientas.js`: precio de hoy de un producto por mercado, con su cambio y su pronóstico; precio de un insumo por departamento; y municipios en sequía.
- Siempre con fecha, fuente y el aviso de que el precio mayorista no es el que recibe quien produce.
- Pruebas con el proveedor simulado. Las respuestas reales necesitan la clave.
- **Listo cuando:** cada cifra de la herramienta coincide con la de su ruta de la API.

### 4. Rango del precio diario

**Hecho el 31 de diciembre de 2026.** Contiene el precio el 79,6 % de las veces, y entre 78,6 % y 81,0 % en cada anticipación. No hizo falta ampliar los cuantiles: el rango aprendía de tres cortes como mucho, y con doce se corrige. Por mes va de 73 % a 84 % ([detalle](precios.md#qué-tan-bueno-es)).

**Por qué.** El rango contiene el precio 72 de cada 100 veces y busca 80. Empeora con los días: 75 % a un día y 70 % a diez.

- En `models/train_precio_forecast.py`, ampliar los cuantiles por anticipación con los errores de cortes anteriores, y medirlo en cortes que no se usaron para decidir la ampliación.
- **Listo cuando:** la cobertura fuera de muestra queda entre 78 % y 83 % en conjunto y en cada anticipación. Si no se logra, se publica lo medido.
- Actualizar `docs/alpa/precios.md` y las páginas que citan la cifra.

### 5. Informe de Power BI en el teléfono

**Hechos el diseño para la aplicación y un segundo informe vertical, el 31 de diciembre de 2026; falta publicarlos.** «Publicar en la web» no usa el diseño para teléfono: solo se ve en la aplicación de Power BI, con cuenta. Por eso Steven aprobó un segundo informe, AlpaTelefono, con las mismas once páginas en vertical y su propio enlace. La página ya sabe mostrarlo: falta su dirección en `urlTelefono`.

- Diseño para teléfono de las once páginas, generado desde `powerbi/informe.py`: primero las cifras, después un gráfico por fila y los filtros arriba.
- Comprobar con `python -m powerbi.validar` y `python -m powerbi.medir`.
- **Necesita a Steven:** subir el archivo y elegir «Reemplazar».
- Con eso, el teléfono puede volver a mostrar el informe dentro de la página.

### 6. Más historia

**Medido, sin cargar.** Las cosechas de 2006 a 2018 no empalman con las de 2019 en adelante: al cambiar de fuente, el 48 % de los rendimientos cambia más de 25 % ([detalle](datos.md#producción-eva)). Quedan pendientes cargarlas en una tabla aparte, probar si ayudan al modelo y todo lo de los precios de 2013 a 2022.

- **Cosechas de 2007 a 2018 (EVA).** Otra metodología y otros nombres de cultivo: se carga con su propia fuente, sin mezclarla con la serie de 2019 a 2025 hasta comprobar los empalmes. Solo entra al modelo si mejora el error fuera de muestra.
- **Precios mensuales de 2013 a 2022 (SIPSA)** y los meses de abastecimiento que ahora sí publique el DANE.
- Vigilar el tamaño: el plan gratis de Supabase da 500 MB y la base ya ocupa 326. La copia incrustada pesa 43 MB.

### 7. Detalles de la página

**Hecho el 31 de diciembre de 2026.** Cada precio de Inicio ya decía su mercado; ahora también explica por qué sale ese.

- Inicio dice de qué mercado es cada precio.
- Explicar mejor «Están más lejos de su promedio de los 45 días anteriores de lo que suelen variar».
- El título de `/asistente` cuando no está activo.
- Los valores de tres cifras de «Mayor rendimiento esperado» sobresalen 9 px a 375 px.
- Al fallar una prueba de la web en Windows, el proceso se queda esperando al cerrar.

## Lo que necesita a una persona

| Qué | Quién |
|---|---|
| Cambiar la contraseña de la base en Supabase por una larga y ponerla en `NUBE_DB_PASSWORD` | Steven |
| Clave del asistente en Vercel, y volver a publicar | Steven |
| Secretos de GitHub para las cargas programadas | Steven o quien administre el repositorio |
| Subir a Power BI el informe nuevo y elegir «Reemplazar» ([pasos](../../powerbi/README.md#publicar-en-powerbicom)) | Steven |
| Entrar a powerbi.com para publicar el informe del teléfono | Steven |
| Fusionar el PR 19 (la base nueva ya está cargada) | Equipo |
| Validar la regla de revisión | Personal técnico del piloto |
| Licencia del repositorio y qué hacer con las conversaciones antiguas | Equipo |
| Cuenta y pago de Huawei Cloud | Equipo |
| Escuchar el video completo | Steven |
