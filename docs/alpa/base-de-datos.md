# Base de datos

PostgreSQL 15, 16 o 17. El esquema vive en el repositorio y lo aplica un solo comando, igual en local, en la base desplegada y en RDS.

```bash
python -m load.migrate --estado   # qué hay aplicado y qué falta; no cambia nada
python -m load.migrate --ensayo   # aplica lo pendiente y lo deshace: confirma que funcionaría en esa base
python -m load.migrate            # aplica lo pendiente
```

## Cómo se organiza

| Archivo | Cuándo se aplica |
|---|---|
| `load/schema.sql` | Solo en una base vacía. Equivale a las migraciones 000, 001 y 002 |
| `load/migrations/NNN_nombre.sql` | Una vez, en orden. Queda en `schema_migrations` con su huella |
| `load/migrations/R__nombre.sql` | Vistas y permisos: cada vez que alguna cambia o hay una migración nueva |
| `load/migrations/NNN_revertir.sql` | Nunca de forma automática; es la reversión manual |

Todo lo pendiente va en una transacción con un candado: si algo falla, la base queda como estaba, y dos ejecuciones a la vez no se estorban. Una migración aplicada no se edita: el comando lo detecta y se detiene; se crea la siguiente. También se detiene si la base tiene migraciones que tu copia del código no conoce.

El ETL crea el esquema en una base vacía, pero **nunca migra una que ya tiene datos**: si le falta algo, se detiene y lo dice.

## Actualizar la base desplegada

La base de la demo tiene aplicadas 000, 001 y 002 y le faltan 003 a 015. Con un usuario administrador:

1. Hacer una copia de seguridad.
2. `python -m load.migrate --ensayo` y revisar que termine sin errores.
3. `python -m load.migrate`.
4. Publicar la web nueva.

Si el paso 3 termina con `deadlock detected`, la web estaba consultando en ese momento: no quedó nada a medias, se vuelve a ejecutar.

**Primero la base y después la web.** La web anterior (`5f9f466`) funciona igual sobre la base migrada: se comprobaron sus rutas, salvo el asistente, contra una copia local. La web nueva necesita la base migrada: sin las tablas de las migraciones 007 a 014, el asistente, los precios, las recomendaciones y el catálogo no responden.

Las migraciones no borran ni renombran ningún dato que esa base tenga. La 015 retira cuatro índices que repetían otro. Cambian estos comportamientos:

- `v_dashboard_agro` muestra la temperatura de cada año, o vacío si ese año no tiene clima. Antes repetía en todos los años la más reciente del municipio, así que **los valores de los tableros van a cambiar**. También aparecen los municipios sin ningún dato de clima, que antes faltaban.
- `v_monitor_climatico` incluye los meses que solo tienen lluvia. Un mes sin índice ONI aparece como «Sin dato»; antes copiaba la fase del mes anterior.
- Los tableros de Power BI conservan sus columnas y sus permisos, incluidos los de `PUBLIC` y los otorgados por columna.
- Solo puede haber una versión activa por modelo.
- Los roles de la API pública de Supabase (`anon`, `authenticated`) pierden el acceso a las tablas. La web se conecta por PostgreSQL y no los usa. Si algún tablero o script leyera por esa API, habría que darle un rol propio antes.

## Roles

| Rol | Puede | No puede |
|---|---|---|
| Administrador | Migrar | — |
| `alpa_carga` | Leer y escribir `dim_*`, `fact_*`, `pred_*`, `model_version`, `fuente_dato`, `informe_precio_diario` e `ingest_run`. Lo usa la [actualización automática](actualizacion.md) | Crear o borrar tablas, leer conversaciones |
| `alpa_tableros` | Leer las vistas `v_*`, para Power BI. Tiene diez minutos por consulta, porque importa vistas enteras | Leer las tablas, modificar datos |
| `alpa_web` | Leer los datos; escribir solo en `chat_rate`. Una consulta se cancela a los 20 s | Modificar datos, leer conversaciones antiguas, ver el control de migraciones ni los errores de `ingest_run`: para eso está `v_ingest_run` |

Los roles son del servidor y no viajan en una copia de la base: después de restaurarla en otro servidor, `python -m load.migrate` los crea y les devuelve los permisos. También cubre las tablas con seguridad por filas (RLS), que a un rol sin política le devuelven cero filas sin avisar. En ese caso la copia incluye políticas que nombran a los roles, así que hay que crearlos antes de restaurar (la [copia a la demo](despliegue.md#4-traer-los-datos) quita esas políticas y no lo necesita):

```sql
CREATE ROLE alpa_web NOLOGIN;
CREATE ROLE alpa_carga NOLOGIN;
CREATE ROLE alpa_tableros NOLOGIN;
```

Los roles nacen sin contraseña ni acceso. Se habilitan una vez, con la contraseña en una variable de entorno para que no quede en el historial de la terminal:

```bash
python -m load.migrate --clave-rol alpa_web        # lee ALPA_WEB_PASSWORD
python -m load.migrate --clave-rol alpa_carga      # lee ALPA_CARGA_PASSWORD
python -m load.migrate --clave-rol alpa_tableros   # lee ALPA_TABLEROS_PASSWORD
```

## Conexión cifrada

`DB_SSL` acepta `disable`, `require`, `verify-ca` y `verify-full`. Sin definir usa `disable` en `localhost` y `require` en cualquier otro servidor. `require` cifra, pero no comprueba con quién habla: en RDS se usa `verify-ca` si te conectas por la IP privada o por un túnel, o `verify-full` si es por el dominio privado, siempre con la CA del proveedor en `DB_SSL_CA`. Los dos rechazan un certificado de otra autoridad.

`bash infra/pruebas/tls.sh` lo comprueba con un PostgreSQL real, desde la web y desde el ETL: conecta con la CA correcta y rechaza otra CA o un nombre distinto al del certificado.

## Datos de prueba

`python -m load.semilla_prueba` carga cuatro municipios del Tolima y seis con nombres que se confunden, con cifras **sintéticas**, para desarrollar sin descargar las fuentes. Solo funciona en un servidor local y en una base sin datos. Los casos que cubre están en [Contrato de la API](contrato-api.md#ejemplos).

## Pruebas

```bash
docker compose up -d db
TEST_DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:55432/alpa_test pytest
```

Parten de tres bases —vacía, copia del esquema desplegado y la anterior de `main`— y comprueban que las tres terminan idénticas y sin perder datos. Solo aceptan un servidor local y una base terminada en `_test`, porque la vacían en cada prueba.
