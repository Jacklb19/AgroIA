# Despliegue en Huawei Cloud

> **Estado: todavía no se ha desplegado nada en Huawei Cloud.** El recorrido completo está probado en local con la misma imagen y los mismos guiones. [Qué está probado y qué falta](#qué-está-probado-y-qué-falta) lo detalla.

```
navegador ──HTTPS──▶ ECS (Caddy ▶ web) ──TLS, red privada──▶ RDS PostgreSQL
                       ▲
CodeArts: Build ──▶ SWR (imagen por commit) ──▶ Deploy
```

| Carpeta | Contenido |
|---|---|
| `web/Dockerfile` | Imagen de la web. No lleva configuración ni claves |
| `infra/terraform/` | Red, servidor, base, registro de imágenes y bucket |
| `infra/ecs/` | Lo que se copia al servidor: la web y su proxy, `desplegar.sh` y la copia inicial de datos |
| `.cloudbuild/` | Compilación y pipeline de CodeArts |
| `.codeartsdoer/skills/desplegar-alpa/` | Instrucciones para el agente de CodeArts |
| `infra/pruebas/despliegue.sh` | Ensayo completo sin cuenta. El CI está configurado para ejecutarlo en cada push |

Los comandos son para Bash; en Windows, Git Bash. Se ejecutan desde la raíz del repositorio, salvo que digan otra cosa. En tu equipo necesitas Docker, [Terraform](https://developer.hashicorp.com/terraform/install) 1.9 o posterior, Python con `pip install -r requirements.lock`, Node.js 24 y, para el bucket, [obsutil](https://support.huaweicloud.com/intl/en-us/utiltg-obs/obs_11_0003.html).

## Qué necesita de una persona

Nada de esto lo puede hacer un guion ni un agente:

- [ ] Cuenta de Huawei Cloud verificada, con medio de pago o cupón del concurso.
- [ ] Cotización, fecha de cierre y responsable ([paso 1](#1-cotizar-y-fijar-el-cierre)).
- [ ] Usuario de IAM con clave de acceso (AK/SK) para Terraform. No usar la cuenta principal.
- [ ] Un dominio o subdominio que se pueda apuntar a la IP del servidor. Sin él no hay certificado público.
- [ ] Clave de Anthropic o Groq, si la demo lleva asistente.
- [ ] Aprobar el plan de Terraform antes de aplicarlo.

Permisos del usuario de IAM para Terraform ([permisos por servicio](https://support.huaweicloud.com/intl/en-us/usermanual-permissions/iam_01_0001.html)): `VPC FullAccess`, `EIP FullAccess`, `ECS FullAccess`, `IMS ReadOnlyAccess`, `DEW KeypairFullAccess`, `RDS FullAccess`, `SWR Admin` y `OBS Administrator`. Es el punto de partida, sin probar: si a Terraform le falta uno, el error dice cuál. No hace falta un administrador de la cuenta.

El servidor usa **otro usuario de IAM**, solo para bajar la imagen, con lectura en la organización de SWR y nada más. Así, quien entre al servidor no puede cambiar ni borrar imágenes.

Las claves van en variables de entorno o en el `.env` del servidor. Nunca en el repositorio, en un chat ni en una captura.

La clave SSH se crea fuera del repositorio. CodeArts la pide RSA, en formato PEM y sin frase de paso:

```bash
ssh-keygen -m PEM -t rsa -b 4096 -N '' -f ~/.ssh/alpa_despliegue
```

## 1. Cotizar y fijar el cierre

Los recursos **se cobran mientras existan**, se usen o no. Antes de crearlos, completa esta tabla con las tarifas de la [calculadora](https://www.huaweicloud.com/intl/en-us/pricing/calculator.html) para la región elegida. Siete días de demo son 168 horas.

| Recurso | Tamaño por defecto | Tarifa | Cantidad | Subtotal |
|---|---|---|---|---|
| ECS | 2 vCPU, 4 GB | por hora | 168 h | |
| Disco de la ECS | 40 GB | por GB | 168 h | |
| RDS PostgreSQL | 1 nodo, 2 vCPU, 4 GB | por hora | 168 h | |
| Disco de RDS | 40 GB, más copias de 7 días | por GB | 168 h | |
| IP pública y tráfico | 5 Mbit/s, cobro por tráfico | por GB de salida | estimado | |
| OBS | datos y resultados de los modelos | por GB | estimado | |
| ModelArts | horas reales de entrenamiento | por hora | | |
| **Total** | | | | |

| Dato | Valor |
|---|---|
| Vencimiento del cupón y qué servicios cubre | |
| Fecha y hora de cierre de la demo | |
| Responsable del cierre | |
| Quién revisa el consumo, y cada cuánto | |

No sigas al paso 2 con esta segunda tabla vacía.

## 2. Crear la infraestructura

Antes, mira qué versión de PostgreSQL tiene la base de la que vas a copiar los datos, con `SHOW server_version;` en su editor de SQL. La base nueva no puede ser anterior. Si es 17, agrega a `terraform.tfvars` `base = { version = "17", cpu = 2, memoria_gb = 4, disco_gb = 40 }`, y `POSTGRES_COPIA=17` al `.env` del servidor en el paso 3.

La región por defecto es `sa-brazil-1` (São Paulo): en Santiago CodeArts no se conecta con GitHub.

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars     # origenes_ssh: tu IP pública con /32; clave_publica_ssh: el contenido de ~/.ssh/alpa_despliegue.pub
read -rsp 'AK: ' HW_ACCESS_KEY; read -rsp 'SK: ' HW_SECRET_KEY; read -rsp 'Contraseña de la base: ' TF_VAR_clave_base
export HW_ACCESS_KEY HW_SECRET_KEY TF_VAR_clave_base
terraform init
terraform plan -out plan.bin                     # revisar qué crea y compararlo con la cotización
terraform apply plan.bin; rm -f plan.bin          # borra plan.bin también si no lo apruebas
terraform output
cd ../..
```

El estado (`terraform.tfstate`) y `plan.bin` guardan la contraseña de la base sin cifrar. El estado se queda en el equipo de una sola persona; git ignora los dos.

Apunta el dominio a `ip_publica` y agrega el servidor a `~/.ssh/config`. Los pasos siguientes usan ese alias:

```
Host alpa
  HostName <ip_publica>
  User root
  IdentityFile ~/.ssh/alpa_despliegue
  IdentitiesOnly yes
```

```bash
ssh alpa cloud-init status --wait                # Docker se instala en el primer arranque; debe terminar en "done"
```

## 3. Preparar el servidor (una vez)

Descarga la CA en la consola de RDS (*Connectivity & Security*, junto a SSL) y guárdala como `ca.pem` en la raíz del repositorio. Git la ignora.

```bash
scp infra/ecs/{compose.yaml,Caddyfile,desplegar.sh,datos.yaml,copiar-datos.sh,.env.example} alpa:/opt/alpa/
scp ca.pem alpa:/opt/alpa/rds-ca.pem
ssh alpa
cd /opt/alpa && cp .env.example .env && chmod 600 .env && chmod 644 rds-ca.pem && chmod +x desplegar.sh
nano .env
```

`rds-ca.pem` es público y debe ser legible: el contenedor no corre como root.

`DB_SSL` es obligatorio, y `desplegar.sh` no publica sin él: `verify-ca` si `DB_HOST` es la IP privada, `verify-full` si es el dominio privado. Los dos comprueban que el servidor tiene un certificado de esa CA; el segundo, además, el nombre.

## 4. Traer los datos

La web no se puede publicar con la base vacía: la prueba de humo pide el pronóstico del piloto y `desplegar.sh` rechazaría la versión.

**Copiar.** En el servidor, que es el único que alcanza la base. `ORIGEN` es la base actual, sin la contraseña; las dos contraseñas se piden al ejecutar. Si está en Supabase, usa los datos de *Session pooler*, porque la conexión directa pide IPv6.

```bash
cd /opt/alpa
export ORIGEN='host=<servidor> port=5432 dbname=postgres user=<usuario> sslmode=require'
docker compose -f datos.yaml run --rm datos
```

[`copiar-datos.sh`](../../infra/ecs/copiar-datos.sh) usa `pg_dump` y `pg_restore` con `--no-owner --no-privileges`. Copia solo `dim_*`, `fact_*`, `pred_*`, `model_version`, `fuente_dato` y el control de migraciones. De las conversaciones (`chat_*`) pasa la estructura y ninguna fila. Solo escribe en una base vacía y al final compara los conteos de cada tabla. Si algo falla o no coincide, termina con error y deja el destino vacío, listo para repetir. No cambia nada en el origen. Si se corta la conexión con el destino y no lo puede vaciar, el siguiente intento dirá que no está vacío: conéctate a esa base con `psql` y ejecuta `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`.

**Migrar.** Desde tu equipo, con un túnel por el servidor:

```bash
ssh -N -L 55433:<ip de base_de_datos>:5432 alpa      # dejar abierto en otra terminal

export SUPABASE_DB_HOST=localhost SUPABASE_DB_PORT=55433 SUPABASE_DB_NAME=alpa SUPABASE_DB_USER=root
export DB_SSL=verify-ca DB_SSL_CA=ca.pem
read -rsp 'Contraseña de root: ' SUPABASE_DB_PASSWORD; read -rsp 'Contraseña nueva para alpa_web: ' ALPA_WEB_PASSWORD
export SUPABASE_DB_PASSWORD ALPA_WEB_PASSWORD
python -m load.migrate
python -m load.migrate --clave-rol alpa_web          # la misma que va en DB_PASSWORD, en el .env del servidor
python -m load.migrate --estado                      # Pendientes: ninguna
```

No cargues la semilla sintética: con el túnel la base parece local y, si está vacía, el guion no lo impide.

## 5. Publicar una versión

Con CodeArts la imagen se construye sola ([paso 7](#7-automatizar-con-codearts)). A mano, desde un commit ya subido y con el CI en verde. Antes hay que iniciar sesión en SWR en los dos lados: **en tu equipo** para subir la imagen y **en el servidor**, con su usuario de solo lectura, para bajarla. *SWR > Generate Login Command* da el usuario y una clave temporal; el servidor necesita la [de larga duración](https://support.huaweicloud.com/intl/en-us/usermanual-swr/swr_01_1000.html) si va a desplegar CodeArts.

El comando que copia la consola lleva la clave a la vista y quedaría en el historial. Usa solo sus datos:

```bash
read -rsp 'Clave de SWR: ' clave; echo "$clave" | docker login -u <usuario> --password-stdin swr.sa-brazil-1.myhuaweicloud.com; unset clave
```

Docker la guarda sin cifrar en `~/.docker/config.json` (en Windows y Mac, en el almacén del sistema). Se borra con `docker logout` al cerrar la demo.

```bash
commit=$(git rev-parse HEAD)
docker buildx build --provenance=false --platform linux/amd64 --build-arg APP_VERSION=$commit \
  -t <imagen>:$commit --output=type=image,push=true,oci-mediatypes=false web
ssh alpa "cd /opt/alpa && ./desplegar.sh $commit"
```

SWR rechaza el formato OCI, por eso las opciones `--provenance=false` y `oci-mediatypes=false`.

`desplegar.sh` hace esto:

1. Arranca la imagen nueva junto a la que está sirviendo, sin visitas, y le corre la prueba de humo del piloto.
2. Si pasa, la publica. Las peticiones que llegan durante el cambio esperan.
3. Comprueba por HTTPS que responde el commit pedido.
4. Si falla en 1, los visitantes no lo notan. Si falla en 2 o 3, restaura la versión anterior; en ese caso sí hay un corte (entre 33 y 46 segundos en los ensayos).

Solo corre una publicación a la vez: si hay otra en curso, termina con error y no toca nada.

Comprobación desde fuera:

```bash
cd web && BASE_URL=https://<dominio> VERSION_ESPERADA=${commit:0:12} npm run test:api
```

## 6. Volver atrás

En el servidor, desde `/opt/alpa`:

```bash
./desplegar.sh --estado      # versión activa, anterior e historial
./desplegar.sh --volver      # publica la anterior
./desplegar.sh <commit>      # publica cualquier otra que siga en SWR
```

Esto cambia solo la web. Las migraciones de la base no se deshacen solas: ver [Base de datos](base-de-datos.md#cómo-se-organiza).

## 7. Automatizar con CodeArts

Los YAML de CodeArts solo funcionan con el código en CodeArts Repo, así que ese repositorio es un segundo remoto. No actives su sincronización programada: lo deja en solo lectura.

1. **Repo:** crear el repositorio y subir `main`: `git remote add codearts <dirección>` y `git push codearts main`.
2. **Build:** completar los dos valores entre `< >` de `.cloudbuild/build.yml` y crear una tarea que lo use. **Pruébala sola antes de seguir.** CodeArts construye con Docker 18.03 si no se elige otro, y la imagen parte de Alpine 3.25, que pide Docker 20.10 o posterior; con uno anterior los pasos `RUN` fallan con «Operation not permitted». La documentación no muestra cómo elegir la versión en el YAML. Si falla:
   - crear la tarea en el editor gráfico, con *Tool Version* en `docker 20.10` y los mismos valores del YAML; o
   - **plan B:** publicar la imagen a mano (paso 5) y dejar en la pipeline solo el despliegue.
3. **Deploy:**
   - agregar `159.138.214.24/32` (la salida de CodeArts en São Paulo) a `origenes_ssh` y aplicar el cambio;
   - crear un clúster de hosts con el servidor y la clave SSH, y en la aplicación un **entorno** que importe ese host;
   - crear el parámetro `version` y activarle ***Runtime Settings***: sin eso la pipeline no puede pasarle el commit;
   - agregar la acción *Run Shell Commands* en ese entorno: `cd /opt/alpa && ./desplegar.sh ${version}`.
4. **Pipeline:** poner en `.cloudbuild/pipeline.yml` los identificadores de las dos tareas y crearla con el nombre `alpa-demo`, en modo YAML, con ese archivo y el alias `web`.
5. **Agente:** abrir el repositorio en CodeArts Agent, que carga la habilidad `desplegar-alpa`, e instalar el [complemento de CodeArts](https://support.huaweicloud.com/intl/en-us/usermanual-pipeline/pipeline_01_0105.html) para que pueda lanzar y consultar la pipeline.

Si `desplegar.sh` termina con error, el paso y la pipeline deben quedar en rojo, aunque la demo siga en pie con la versión anterior.

## 8. Evidencia para el concurso

Una fila por despliegue. Se puede publicar porque no lleva direcciones IP, identificadores de cuenta o proyecto, nombres de usuario ni claves; tápalos también en las capturas.

| Fecha (UTC) | Región | Commit | Traza del agente | Ejecución de la pipeline | Trabajo de ModelArts | Prueba de humo | Resultado |
|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | *Ninguno todavía* |

| Dato | De dónde sale |
|---|---|
| Fecha, commit y resultado | `./desplegar.sh --estado` |
| Región | `terraform output region` |
| Traza del agente | Conversación exportada y revisada: ambiente, plan propuesto, aprobación y ejecución que lanzó |
| Ejecución de la pipeline | Número de ejecución en CodeArts Pipeline |
| Trabajo de ModelArts | Id del trabajo de entrenamiento (`metadata.id` en la API) |
| Prueba de humo | Última línea de `npm run test:api` contra el dominio |

El commit debe ser el mismo en la traza, la pipeline y `/api/health`. Un despliegue hecho a mano se anota como tal, con la columna del agente o de la pipeline vacía.

Capturas que conviene guardar: pipeline en verde, imagen en SWR con el commit, `/api/health` en el navegador con el candado y el mismo commit, y la regla de seguridad que solo deja entrar a la base desde la web.

## 9. Cerrar la demo

Guarda antes lo que quieras conservar de la base y del bucket: no se recupera.

`terraform destroy` no borra un bucket con archivos, y el bucket guarda también las versiones anteriores de cada uno. `force_destroy` no lo resuelve: el proveedor solo borra las versiones actuales. Se vacía con [obsutil](https://support.huaweicloud.com/intl/en-us/utiltg-obs/obs_11_0021.html), donde `-v` incluye versiones y marcas de borrado. La primera vez, `obsutil config -interactive` pide las claves sin dejarlas en el historial.

```bash
obsutil ls obs://<bucket> -v -limit=20           # comprobar que es el bucket correcto
obsutil rm obs://<bucket> -r -f -v               # irreversible
cd infra/terraform && terraform destroy
```

Después, comprueba en la consola que no queden IP, discos ni copias, y revisa el consumo al día siguiente.

Por último, borra los accesos:

- las claves de IAM de los dos usuarios y la clave de Anthropic o Groq que usó la demo;
- en tu equipo, `docker logout swr.sa-brazil-1.myhuaweicloud.com`, `~/.obsutilconfig`, `~/.ssh/alpa_despliegue` y, en `infra/terraform`, `terraform.tfstate`, `terraform.tfstate.backup` y `plan.bin`;
- en CodeArts, la clave SSH del clúster de hosts.

## Qué está probado y qué falta

`bash infra/pruebas/despliegue.sh` repite casi toda la primera columna en tres a siete minutos, sin cuenta. Necesita Docker, Python y curl.

| | Probado en local | Falta en Huawei Cloud |
|---|---|---|
| Datos | Copia de PostgreSQL 15 a 16 con conteos iguales, desde la semilla y desde una réplica del esquema de la demo actual. No viajan conversaciones. Rechaza un origen más nuevo que el destino y, si el origen cambia durante la copia, deja el destino vacío. Migra un `root` sin superusuario, como el de RDS | Con los datos reales y el RDS real |
| Imagen | Se construye, corre sin root y con el sistema de archivos de solo lectura, y no lleva configuración | Publicarla en SWR |
| HTTPS | Caddy con una CA local; la prueba de humo verifica el certificado | Certificado público con el dominio real |
| Base | TLS con `verify-ca` y `verify-full`; la web entra como `alpa_web`, no modifica datos y se recupera si la base se cae | El certificado y las direcciones de RDS |
| Despliegue | Publicar, rechazar una imagen rota, restaurar sola, volver a mano, no aceptar dos a la vez ni una conexión sin verificar | En la ECS |
| Límite del asistente | Un visitante no lo evade con encabezados inventados | — |
| Terraform | Formato, validación y pruebas con un proveedor simulado: la base solo acepta a la web y una regla de red nueva hace fallar la prueba | `plan` y `apply`: permisos, tamaños, imagen de Ubuntu y versiones disponibles en la región |
| CodeArts | Nada: los YAML y la habilidad siguen la documentación oficial, pero no se han ejecutado | Todo, empezando por la versión de Docker de Build |
| Cierre | Nada | Vaciar el bucket y `terraform destroy` |

Si un tamaño o una versión no existe en la región, `terraform plan` lo dice; se ajusta en `terraform.tfvars` con `servidor` y `base`.
