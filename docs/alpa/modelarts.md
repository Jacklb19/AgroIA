# Entrenar el pronóstico en ModelArts

> **Estado: no se ha ejecutado en Huawei Cloud.** La imagen está probada en local como la usaría el servicio: sin red, con el usuario 1000 y con las rutas entregadas de las dos formas que admite ModelArts. Falta la cuenta.

```
base de datos ──exportar──▶ OBS ──▶ ModelArts ──▶ OBS ──publicar──▶ base de datos
                          datos/                versiones/
```

El trabajo no se conecta a la base: recibe archivos y devuelve archivos. Así no lleva contraseñas, y nada se publica hasta que una persona lo revisa.

| Archivo | Para qué |
|---|---|
| `infra/modelarts/Dockerfile` | Imagen de entrenamiento, con las versiones de `requirements.lock` |
| `infra/modelarts/entrenar.py` | Recibe las rutas de ModelArts y llama a `models.train_pronostico` |
| `infra/modelarts/trabajo.json` | Definición del trabajo, para crearlo con la API |
| `infra/pruebas/modelarts.sh` | Ensayo en local |

## 1. Exportar y ensayar en local

```bash
python -m models.versiones exportar datos_modelo
bash infra/pruebas/modelarts.sh datos_modelo ensayo_local
```

Entrena dos veces, una por cada forma de recibir las rutas, y comprueba que la versión diga con qué commit y dónde se hizo. Son unos cinco minutos. Si hay cambios sin guardar en el código de la imagen, se detiene: la versión diría un commit que no es.

Los números cambian un poco de un equipo a otro, porque dependen de las versiones de las librerías y del procesador: en el ensayo, el maíz de El Espinal dio 5,10 t/ha para 2026 y la versión publicada dice 5,09. Vale la versión que se publica, con sus propias métricas.

## 2. Subir la imagen y los datos

Desde un commit ya subido y con el CI en verde. Si hay cambios sin guardar, la imagen no se construye. Antes, inicia sesión en SWR con el comando de *SWR > Generate Login Command* y configura `obsutil` con `obsutil config -interactive`, que pide las claves sin dejarlas en el historial. `<organizacion>` y `<bucket>` son los que usaste en Terraform (`organizacion_swr` y `bucket`).

```bash
commit=$(git rev-parse HEAD) fecha=$(date +%F-%H%M)
[ -z "$(git status --porcelain)" ] && docker buildx build -f infra/modelarts/Dockerfile --provenance=false --platform linux/amd64 --build-arg COMMIT_CODIGO=$commit \
  -t swr.sa-brazil-1.myhuaweicloud.com/<organizacion>/alpa-modelo:$commit --output=type=image,push=true,oci-mediatypes=false .
obsutil cp datos_modelo obs://<bucket>/datos/$fecha/ -r -f -flat
obsutil ls obs://<bucket>/datos/$fecha/          # los .parquet y procedencia.json, sin subcarpetas
obsutil mkdir obs://<bucket>/versiones/$fecha-$commit
obsutil mkdir obs://<bucket>/registros/$fecha-$commit
```

Cada trabajo escribe en carpetas nuevas y vacías: repetirlo en las mismas mezclaría las evidencias.

El bucket no debe estar cifrado y tiene que estar en la misma región: [ModelArts no admite otra cosa](https://support.huaweicloud.com/intl/en-us/productdesc-modelarts/modelarts_01_0062.html).

## 3. Crear el trabajo

Antes de la primera vez, una persona con permisos en la cuenta autoriza a ModelArts a leer OBS y SWR, en la consola: [*Permission Management > Add Agency*](https://support.huaweicloud.com/intl/en-us/usermanual-standard-modelarts/umn-standard-modelarts-0003.html).

**Con la API**, que es el camino recomendado porque no depende de la versión de la consola:

1. Completa los valores entre `< >` de `infra/modelarts/trabajo.json`. Los tipos de máquina salen de `GET /v2/{project_id}/training-job-flavors?flavor_type=CPU`: elige uno de CPU con 4 vCPU o más. El trabajo se detiene solo a la hora.
2. Abre API Explorer desde la [página de `CreateTrainingJob`](https://support.huaweicloud.com/intl/en-us/api-modelarts/CreateTrainingJob.html), con la sesión de la consola iniciada. Usa esa sesión para autenticarse, así que no hay que copiar claves.
3. Elige la región `sa-brazil-1` y pega el contenido de `trabajo.json` como cuerpo. El `project_id` está en *My Credentials*, en la fila de esa región.

**En la consola**, Huawei está cambiando la pantalla por regiones. En la nueva se entra por *Model Build > Training*. Estos campos son los de la anterior (*Model Training > Training Jobs*, o el botón *Old Version*):

| Campo | Valor |
|---|---|
| Boot Mode | *Custom image*, `<organizacion>/alpa-modelo:<commit>` |
| User ID | `1000` |
| Boot Command | `python /home/ma-user/entrenar.py` |
| Input | nombre `data_url`, ruta `/<bucket>/datos/<fecha>/` |
| Output | nombre `train_url`, ruta `/<bucket>/versiones/<fecha>-<commit>/` |
| Specifications | CPU, desde 4 vCPU. Usa cuatro hilos y ninguna GPU |
| Job Log Path | `/<bucket>/registros/<fecha>-<commit>/` |
| Auto Stop | 1 hora |

Anota el identificador del trabajo (`metadata.id`).

## 4. Revisar y publicar

```bash
obsutil cp obs://<bucket>/versiones/<fecha>-<commit>/ version_modelarts -r -f -flat
python -m models.versiones publicar version_modelarts
python -m models.versiones listar
```

Antes de publicar, abre `version_modelarts/version.json`:

- `ejecucion` tiene el nombre de la instancia de ModelArts. Lo escribe el propio entrenamiento y `publicar` no permite cambiarlo. Si dice `ensayo-local`, es la carpeta equivocada; si está vacío, ModelArts no entregó `MA_CURRENT_INSTANCE_NAME` y hay que revisar `infra/modelarts/entrenar.py`.
- En `metricas`, el `rmse` de `modelo` debe ser menor que el de `referencias.anio_anterior`.

Publicar valida unidades, claves, vacíos y rangos; si algo está mal no escribe nada y sigue activa la versión anterior. Para volver atrás: `python -m models.versiones activar <id>`.

La página muestra la versión nueva de inmediato, con su fecha de corte.

## 5. Evidencia para el concurso

- Identificador del trabajo, región, máquina y duración.
- Captura del trabajo terminado y de las últimas líneas de su registro, donde salen las métricas.
- `python -m models.versiones listar`, con la instancia de ModelArts en `ejecucion` y el mismo commit que la imagen.

Tapa en las capturas el identificador de la cuenta y el del proyecto. Un entrenamiento hecho en un equipo propio se declara como local.

## Si algo falla

| Síntoma | Causa probable |
|---|---|
| «faltan las carpetas de entrada…» | Los nombres no son exactamente `data_url` y `train_url` |
| `FileNotFoundError: …parquet` | Los datos quedaron en una subcarpeta: vuelve a subirlos con `-flat` |
| La imagen no aparece o no arranca | Se subió en formato OCI o para otra arquitectura: usa el comando del paso 2 |
| Termina bien y OBS queda vacío | Revisa la ruta de `train_url` y el registro del trabajo |
