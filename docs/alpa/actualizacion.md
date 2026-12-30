# Actualización automática

GitHub Actions carga los datos nuevos en la base, sin un servidor propio. El flujo es [`actualizar-datos.yml`](../../.github/workflows/actualizar-datos.yml).

| Trabajo | Cuándo (hora de Colombia) | Qué hace |
|---|---|---|
| Precios de cada día | De lunes a viernes, 12:37 y 18:07 | `run_prices.py`: boletín, servicio web, pronóstico e informe |
| Fuentes mensuales | Los días 1, 6, 11, 16, 21, 26 y 31, 2:23 a. m. | `run_pipeline.py`: municipios, El Niño, producción, clima, precios mensuales, insumos, suelo y censo. Al final busca huecos |

Las fuentes mensuales se revisan cada cinco días porque cada una publica en una fecha distinta, y porque GitHub borra la caché que pasa siete días sin usarse. Sin esa caché habría que volver a descargar todo el clima.

**El modelo de rendimiento no se reentrena solo.** La EVA sale una vez al año, y publicar una versión nueva es una decisión del equipo: `python run_pipeline.py --once --mode models`.

También se puede lanzar a mano en **Actions → Actualizar datos → Run workflow**. Los flujos programados solo corren desde la rama principal.

## Ponerlo en marcha

Hace falta una base PostgreSQL a la que se llegue desde internet, por ejemplo en Neon o Supabase. La carga completa ocupa unos 330 MB.

**1. Preparar la base**, una sola vez y con el usuario administrador:

```bash
python -m load.migrate                          # tablas, vistas y roles
python -m load.migrate --clave-rol alpa_carga   # lee ALPA_CARGA_PASSWORD: larga y aleatoria
```

**2. Cargar la historia** desde un equipo: `python run_pipeline.py --once` y `python run_prices.py`, que la primera vez trae todo el historial. También sirve [copiar una base que ya la tenga](despliegue.md#4-traer-los-datos). El flujo puede hacerlo solo, pero la primera vez tarda horas, porque el IDEAM responde muy despacio.

**3. Crear los secretos** en **Settings → Secrets and variables → Actions → Secrets**:

| Secreto | Valor | ¿Obligatorio? |
|---|---|---|
| `DB_HOST` | Servidor de la base | Sí |
| `DB_USER` | `alpa_carga`. **Nunca el administrador** | Sí |
| `DB_PASSWORD` | La contraseña del paso 1 | Sí |
| `DB_NAME` | Nombre de la base | Solo si no es `postgres` |
| `DB_PORT` | Puerto | Solo si no es 5432 |
| `SOCRATA_TOKEN` | Token de aplicación de datos.gov.co: permite más peticiones | No |
| `ALERT_WEBHOOK_URL` | Dirección de un canal de Slack, Discord o Teams, para avisar si fallan los precios | No |

Si falta uno de los tres primeros, el flujo termina bien y avisa que no hay base configurada.

**4. Verificar el certificado de la base** (recomendado). Sin esto la conexión va cifrada, pero no comprueba con quién habla. En la pestaña **Variables** de la misma página:

| Variable | Neon | Supabase |
|---|---|---|
| `DB_SSL` | `verify-full` | `verify-full` |
| `DB_SSL_CA` | `/etc/ssl/certs/ca-certificates.crt` | Ruta en el repositorio del certificado que se descarga del panel. Es público, no un secreto |

**5. Probar:** lanza el flujo a mano con `precios` y mira el resultado.

### Según el proveedor

- **Supabase:** la conexión directa solo funciona por IPv6, y GitHub no lo tiene. Usa el *session pooler* (puerto 5432), con el usuario `alpa_carga.<referencia del proyecto>`.
- **Neon:** usa el servidor directo, el que no lleva `-pooler` en el nombre.

## Saber si está funcionando

Si un trabajo falla, GitHub le escribe a quien modificó por última vez la programación del flujo. Los precios guardan además cada intento en la base:

```sql
SELECT fuente, started_at, status, filas_nuevas, fecha_dato_max FROM v_ingest_run ORDER BY id DESC LIMIT 10;
```

`sin_cambios` es normal: el boletín ya estaba cargado. El motivo de un `error` está en la tabla `ingest_run`, que solo leen el administrador y `alpa_carga`, y en el registro del flujo.

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| El último precio es de ayer | El DANE aún no publica. Es normal los fines de semana, el jueves y el viernes santos, el 25 de diciembre y el 1 de enero | Esperar a la carga de la tarde |
| «el último precio es del…, hace N días hábiles» | Más de cuatro días de mercado sin precios nuevos | Abrir la página del SIPSA. Si hay boletines, el DANE cambió la dirección o el formato: `config/precios.py` y `extract/extract_sipsa_diario.py` |
| «A la base le faltan migraciones» | Se integró una migración y nadie la aplicó | `python -m load.migrate`, con el administrador. La carga no migra una base con datos |
| «la carga trae N filas y hay M» | La descarga llegó incompleta, o la fuente quitó datos | Repetir. Si vuelve a pasar, mirar la fuente. La tabla quedó como estaba |
| «password authentication failed» | Cambió la contraseña de `alpa_carga` | `python -m load.migrate --clave-rol alpa_carga` y actualizar `DB_PASSWORD` |
| No conecta con Supabase | Se usó la conexión directa | Usar el *session pooler* |
| Fallan los meses de lluvia del IDEAM | datos.gov.co agotó el tiempo | Nada: la siguiente carga solo pide los que faltaron |
| «Huecos que no deberían estar» | Una fuente dejó de publicar un mes o un dato | Confirmarlo en la fuente. Si es así, anotar la razón en `validate/auditar_nulos.py` |
| El flujo dejó de correr | En un repositorio público, GitHub apaga los flujos programados tras 60 días sin actividad | Volver a activarlo en la pestaña **Actions** |

## Tamaño y tráfico

Los planes gratis ponen un tope al tamaño de la base y al tráfico de salida. Dos cosas ayudan a no pasarlos:

- **Una carga solo escribe las filas que cambian.** Antes borraba y volvía a insertar cada tabla completa, y eso duplicaba el espacio que ocupa.
- El pronóstico lee todo el historial de precios, y solo corre cuando entra un precio nuevo.

```sql
SELECT pg_size_pretty(pg_database_size(current_database()));
```
