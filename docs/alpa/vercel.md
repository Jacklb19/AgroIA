# Publicar en Vercel con una copia de los datos

La demo se puede publicar sin servidor de base de datos: la web lleva dentro una copia de solo lectura y la consulta con [PGlite](https://pglite.dev), que es PostgreSQL compilado para Node. No hay contraseñas que guardar, y las consultas son las mismas que en producción.

Sirve para mostrar el proyecto. Para que los datos se actualicen sin volver a publicar, conecta la página a [una base en la nube](#con-una-base-en-neon-o-supabase). La versión para el concurso es la de [Huawei Cloud](despliegue.md).

## 1. Crear la copia

Desde `web/`, con una base cargada y migrada. Las cuatro tablas excluidas solo las usa Power BI:

```bash
npm ci
set -o pipefail
pg_dump --no-owner --rows-per-insert=1000 \
  --exclude-table-data='chat_*' --exclude-table-data=fact_abastecimiento --exclude-table-data=fact_clima_mensual \
  --exclude-table-data=dim_estacion_ideam --exclude-table-data=fact_censo_agropecuario \
  <conexión> | node scripts/crear-copia.mjs copia/alpa.gz
```

Pesa unos 39 MB. Git la ignora; Vercel no, porque `web/.vercelignore` manda sobre `.gitignore`.

`chat_*` guarda conversaciones, y la copia se publica. Si llegan en el volcado, el script se detiene.

## 2. Probarla en local

```bash
DB_COPIA=copia/alpa.gz npm run build
DB_COPIA=copia/alpa.gz npm start
npm run test:api                    # en otra terminal
```

## 3. Publicar

```bash
vercel link                         # la primera vez
commit=$(git rev-parse HEAD)
vercel deploy --prod --build-env DB_COPIA=copia/alpa.gz --env DB_COPIA=copia/alpa.gz --env APP_VERSION=$commit
BASE_URL=https://<proyecto>.vercel.app VERSION_ESPERADA=${commit:0:12} npm run test:api
```

Si publicas una rama que todavía no está en `main`, agrega `--build-env NEXT_PUBLIC_RAMA=<rama>`: los enlaces de la página a la documentación y al código apuntarán a ella.

Para actualizar los datos se crea otra copia y se vuelve a publicar.

## Con una base en Neon o Supabase

Los pasos son los mismos en los dos: la página y el ETL solo necesitan un PostgreSQL. La base ocupa unos 200 MB sin los precios diarios; revisa que quepa en el plan.

1. Copia la dirección de conexión del panel del proveedor, la **directa** y no la del *pooler*, y pégala en `.env` como `NUBE_DB_URL`.
2. Escribe en `.env` una contraseña nueva y larga en `ALPA_WEB_PASSWORD`. La página nunca usa la del dueño de la base.
3. Sube los datos. El programa crea las tablas, copia las filas y compara los conteos; no toca una base que ya tenga datos:

   ```bash
   python -m load.subir --revisar
   python -m load.subir
   python -m load.subir --clave-rol alpa_web
   ```

4. En Vercel, en **Settings → Environment Variables**, escribe `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER=alpa_web` y `DB_PASSWORD`. Publica sin las dos opciones `DB_COPIA`.

Para pasar de Neon a Supabase se cambia `NUBE_DB_URL`, se repite el paso 3 y se cambian las variables en Vercel.

## Qué cambia frente a una base propia

- La primera visita después de un rato sin uso espera a que se abra la copia: unos segundos.
- Las consultas van una detrás de otra. Alcanza para mostrar el proyecto; con muchas visitas a la vez, la base propia es la que sirve.
- El asistente necesita una clave, `ANTHROPIC_API_KEY` o `GROQ_API_KEY`, en las variables del proyecto en Vercel. Sin ella avisa que no está configurado.
- Los límites de uso del asistente se cuentan por instancia y se reinician con ella. Si agregas una clave, ponle un tope de gasto en la consola del proveedor.
- Los tableros de Power BI no usan la base: leen los archivos que publica la página en `/datos` ([cómo se generan](../../powerbi/README.md)).
