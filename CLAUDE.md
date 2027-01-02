# Alpa (antes AgroIA Colombia): leer primero

Contexto para Claude Code. Resume qué es el proyecto, cómo trabajar y qué falta. Al terminar un trabajo relevante, actualiza las secciones 2, 6 y 7. Lo que ya está en el código o en `docs/` no se repite aquí.

- **Repo**: `Jacklb19/AgroIA`. La versión Alpa vive en `alpa/integracion`; la anterior sigue en `main`.
- **Idioma**: español. Sin emojis salvo que el usuario los use.
- La base antigua de Railway ya no se usa. **Nunca la toques** (migraciones, reseed, etc.) sin permiso explícito.
- No hagas commit/push sin que el usuario lo pida. Un cambio llega a `main` solo por PR.

## 1. Qué es el proyecto

Ayuda a quien asesora a productores a decidir qué municipio revisar primero. Equipo SUMAK, Universidad Cooperativa de Colombia, para la Huawei ICT Competition (Innovación). Piloto: maíz en El Espinal, Tolima (73268).

Partes: **(a)** pronóstico anual de rendimiento por municipio y cultivo, con rango y evidencia; **(b)** prioridad de revisión; **(c)** clima, sequía, suelo, mercado e insumos; **(d)** precios mayoristas de cada día con pronóstico a diez días hábiles; **(e)** asistente que solo contesta con la base; **(f)** informe de Power BI.

Principios que no se negocian:

1. **Nada inventado.** Sin dato → estado vacío, 404 o 503. Los datos sintéticos solo viven en `load/semilla_prueba.*` y están rotulados.
2. **Cada cifra visible** se puede rastrear hasta su tabla y su fecha.
3. **NaN ≠ 0**: no hay `fillna(0)` en variables del modelo. Se evalúa fuera de muestra y siempre contra repetir la última cifra.
4. **Los errores internos no salen al cliente.**
5. Si el modelo no gana, se dice. Pasa en el error medio del rendimiento y en 12 de los 36 productos con precio diario.

## 2. Qué se ha hecho

- **Datos**: EVA 2019-2025, clima mensual 2007-2026 (CHIRPS y NASA POWER ajustados con el IDEAM), El Niño, precios mensuales y diarios, abastecimiento, insumos en pesos y en índice, aptitud del suelo y censo. `validate.auditar_nulos` no encuentra huecos inesperados.
- **Modelo de rendimiento**: 32.538 pronósticos de 2026 y 2027 con tres escenarios. Cada año se juzga con lo medido a su misma distancia de la última cosecha con que se entrenó: a uno o a dos años (`medidaDe` en `web/app/components/lecturas.js`). Cifras y límites en `docs/modelo_pronostico.md`.
- **Precios diarios**: más de 720.000 filas desde febrero de 2020 y pronóstico a diez días hábiles. Cómo se cargan y qué tan bueno es el pronóstico: `docs/alpa/precios.md`. El modelo se usa desde el día en que mejora al menos 5 % al último precio; antes se publica el último precio. El rango contiene el precio 8 de cada 10 veces.
- **Cargas programadas**: `.github/workflows/actualizar-datos.yml` trae precios dos veces cada día hábil y las demás fuentes cada cinco días. Solo corre desde la rama principal y sin sus secretos termina bien y lo avisa.
- **Base**: migraciones numeradas, tres roles con permisos mínimos, publicación por versiones y vuelta atrás.
- **Web**: Next.js 16 en Vercel, con la base en Supabase. También puede llevar una copia incrustada de los datos. Inicio abre con Colombia en 3D y la sequía de cada municipio: al elegir un departamento la cámara vuela hasta él y a los lados sale lo que más se cosecha. Muestra el pronóstico del año en curso; «Qué revisar primero» (`/prioridades`) filtra por área y tiene una lista de municipios con sequía. Trae precios de cada día (`/precios`), insumos (`/precios/insumos`), estado de los datos (`/datos?vista=actualizacion`), glosario, CSV y el video de Inicio (`web/public/video/`; el `.jpg` se agrega con `git add -f`).
- **Asistente**: doce herramientas que solo leen la base, con las mismas consultas de la API (`web/lib/preciosBd.js`, `web/lib/insumosBd.js`). Sin clave de un modelo, la página dice que no está activo.
- **Power BI**: informe de once páginas escrito con código en `powerbi/`, comprobado contra SQL. Está en la cuenta de Steven, con enlace público, y se carga solo en «Explorar datos»; se actualiza cada día a las 3:00 a. m. El mismo código escribe **AlpaTelefono**, con las páginas en vertical, que todavía no se ha publicado.
- **Huawei Cloud**: imágenes, Terraform y guías ensayadas en local. No se ha ejecutado nada en la nube.

## 3. Mapa del repo

```
extract/ clean/ load/ validate/ utils/ config/   ETL en Python
load/migrations/   esquema: 000-… numeradas y R__ repetibles (vistas y permisos)
models/            entrenamiento y versiones
powerbi/           generador del informe, datos que lee y validación contra SQL
web/               Next.js: app/, app/api/, lib/, tests/; el diseño está en app/estilos/ y se ve en /sistema
infra/             Huawei Cloud
docs/              planteamiento, método, modelo, arquitectura; docs/alpa/ para operar
run_pipeline.py    rendimiento, clima, suelo, precios mensuales
run_prices.py      precios diarios
```

## 4. Cómo trabajar y probar

- Base local: `docker compose up -d db` (PostgreSQL 16 en `127.0.0.1:55432`), `python -m load.migrate`.
- Python: `ruff check .` y `pytest -q`. Las pruebas `db` necesitan `TEST_DATABASE_URL` con una base **desechable** cuyo nombre termine en `_test`: borran el esquema `public`. No corras dos a la vez contra el mismo servidor: comparten los roles.
- Web, desde `web/`: `npm test` (incluye accesibilidad con axe), `npm run build` y `npm run test:api` contra la página levantada. Las pruebas llaman a `python -m load.migrate`: el Python del `PATH` debe tener las dependencias.
- Power BI: `python -m powerbi.validar` y `python -m powerbi.medir` con el informe abierto en Desktop (Windows).
- Una prueba no debe fijar cifras que cambian al recargar los datos.

## 5. Dónde viven las cosas

- **Página**: <https://alpa-colombia.vercel.app>. Cómo se publica: `docs/alpa/vercel.md`.
- **Base en la nube**: Supabase, con `python -m load.subir`. La página publicada lee de ahí; sus datos de acceso están en las variables de Vercel. La contraseña del dueño solo vive en `.env`; la página usa `alpa_web`, de solo lectura.
- **Datos de Power BI**: archivos que publica la página en `/datos`, sin contraseñas ni puerta de enlace. La dirección del informe va en `web/app/components/tableros.js`.
- Meses que ninguna fuente publica y valores vacíos aceptados: `docs/alpa/datos.md`.

## 6. Pendientes

La lista para el equipo está en `COSAS_PENDIENTES.md`, en la raíz: se actualiza junto con esta. El plan aprobado, con su orden y cuándo está listo cada bloque, está en `docs/alpa/plan-mejoras.md`. Además:

1. Validar la regla de prioridad con personal técnico del piloto. Hoy marca 8 de 32.538.
2. Clave del asistente (`ANTHROPIC_API_KEY` o `GROQ_API_KEY`) en Vercel y prueba con respuestas reales.
3. Secretos de GitHub para las cargas programadas (`docs/alpa/actualizacion.md`). El flujo no ha corrido todavía en GitHub.
4. Cuenta de Huawei Cloud: primera ejecución real de ModelArts y ECS.
5. Publicar AlpaTelefono en la cuenta de Steven y poner su dirección en `urlTelefono` (`web/app/components/tableros.js`). Falta verlo en pantalla.
6. Grabar de nuevo el video de Inicio: muestra la página de antes del rediseño. El sistema de diseño, sus bibliotecas y cómo se rehace el relieve están en `docs/alpa/diseno.md`.
7. Licencia del repositorio y borrado de las conversaciones antiguas del chat.

## 7. Decisiones del usuario

- 30 dic 2026: se trabaja en AgroIA y no en AgroH. Railway se abandona: página en Vercel y base en Supabase; mientras no haya cupo en Supabase, en Neon.
- 30 dic 2026: los tableros de Power BI se rehacen desde cero, con filtros y búsquedas que funcionen y toda la información validada.
- 30 dic 2026: el informe de Power BI se publica con «Publicar en la web»: cualquiera con el enlace ve el informe y sus datos, que son abiertos.
- 30 dic 2026: aprobado el plan de mejoras completo. Se empieza el 31 de diciembre a la 1 p. m., trayendo antes los cambios del equipo.
- 30 dic 2026: la base en la nube va en Supabase, en el proyecto nuevo `alpa-colombia` (`qkvtujygnajhjazyvcbl`). El otro proyecto de esa cuenta es de otra aplicación: no se toca.
- 31 dic 2026: Steven pidió seguir el plan bloque por bloque, con una revisión independiente de cada uno «hasta que esté 10/10».
- 31 dic 2026: el informe de Power BI se carga solo, con un botón para abrirlo en otra pestaña; se hace un segundo informe para el teléfono, y el rediseño de la página va en otra rama como propuesta, con el verde como color principal.
- 31 dic 2026: para el rediseño, Steven pidió otra letra, otros espaciados y bibliotecas de diseño, «con todas las propiedades bien identificadas».
- 31 dic 2026: Steven pidió darle profundidad al rediseño: mallas de degradados con grano en vez de colores planos, fichas que suben con el cursor, una letra con remates junto a la otra, solo verde, blanco y naranja, y la mazorca en fotogramas en vez de 3D.
- 31 dic 2026: Steven pidió Framer Motion, íconos, listas y barras con mejor acabado, más colores si quedan bien (el verde sigue al frente), cuadrículas mejores y una mazorca que no invada. También un mapa de Colombia en 3D donde se elige el departamento en una lista y aparecen sus productos.
- 31 dic 2026: cada departamento se modela por separado. Al elegirlo, la cámara se acerca y queda solo él.
- 1 ene 2027: Steven pidió parar las mejoras, publicar la página nueva y dejarle al equipo la lista de cosas pendientes.
- Claude no aparece como autor ni coautor en commits, PR ni archivos.
