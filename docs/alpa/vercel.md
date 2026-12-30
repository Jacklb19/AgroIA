# Publicar en Vercel con una copia de los datos

La demo se puede publicar sin servidor de base de datos: la web lleva dentro una copia de solo lectura y la consulta con [PGlite](https://pglite.dev), que es PostgreSQL compilado para Node. No hay contraseñas que guardar, y las consultas son las mismas que en producción.

Sirve para mostrar el proyecto. La versión con base propia es la de [Huawei Cloud](despliegue.md).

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

## Qué cambia frente a una base propia

- La primera visita después de un rato sin uso espera a que se abra la copia: unos segundos.
- Las consultas van una detrás de otra. Alcanza para mostrar el proyecto; con muchas visitas a la vez, la base propia es la que sirve.
- El asistente necesita una clave, `ANTHROPIC_API_KEY` o `GROQ_API_KEY`, en las variables del proyecto en Vercel. Sin ella avisa que no está configurado.
- Los límites de uso del asistente se cuentan por instancia y se reinician con ella. Si agregas una clave, ponle un tope de gasto en la consola del proveedor.
- Los tableros de Power BI no se conectan a la copia: necesitan una base.
