#!/usr/bin/env bash
# Ensayo completo del despliegue en esta máquina. Trae datos sintéticos de otra base, construye la imagen, la publica por
# HTTPS y comprueba que una versión mala no llega a los visitantes y que se puede volver atrás. La base imita a RDS:
# exige TLS con su propia CA y su administrador, root, no es superusuario.
# Requiere docker, openssl, curl y python (requirements.lock). No usa ninguna cuenta.
#
#   bash infra/pruebas/despliegue.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
. infra/pruebas/postgres_tls.sh

dir=$(mktemp -d)
ensayo="alpa-ensayo-$$"
export COMPOSE_PROJECT_NAME=$ensayo
imagen=$ensayo-web
puerto=${PUERTO_HTTPS:-8443}
v1=1a1a1a1a1a1a v2=2b2b2b2b2b2b
fallos=0

limpiar() {
  rm -f "$dir/vigilar"; wait
  docker rm -f alpa-candidata "$ensayo-bd" "$ensayo-origen" >/dev/null 2>&1
  (cd "$dir/ecs" && ETIQUETA=- docker compose down -v >/dev/null 2>&1)
  docker network rm "$ensayo" >/dev/null 2>&1
  docker images -q "$imagen" | sort -u | xargs -r docker rmi -f >/dev/null 2>&1
  rm -rf "$dir"
}
trap limpiar EXIT

comprobar() {  # descripción, orden...
  if "${@:2}" >"$dir/salida.txt" 2>&1; then echo "  ✓ $1"; else echo "  ✗ $1"; tail -15 "$dir/salida.txt"; fallos=$((fallos + 1)); fi
}
rechaza() {  # motivo esperado, orden...: debe fallar, y por ese motivo
  local salida
  if salida=$("${@:2}" 2>&1); then echo "$salida"; echo "No falló."; return 1; fi
  echo "$salida"; grep -E "$1" <<< "$salida" >/dev/null
}
sirve() { curl -fsSk --max-time 25 --resolve "alpa.localhost:$puerto:127.0.0.1" "https://alpa.localhost:$puerto$1"; }
version_es() { sirve /api/health | grep "\"version\":\"$1\""; }
activa_es() { grep -x "activa=$1" "$dir/ecs/.version"; }
desplegar() { bash "$dir/ecs/desplegar.sh" "$1"; }
en_web() { (cd "$dir/ecs" && ETIQUETA=- docker compose exec -T web "$@"); }
sql() { docker exec "$ensayo-bd" psql -U postgres -d alpa -tAc "$1"; }
como_web() { docker exec -e PGPASSWORD="$clave" "$ensayo-bd" psql "host=bd user=alpa_web dbname=alpa sslmode=require" -v ON_ERROR_STOP=1 -c "$1"; }

# Un visitante que consulta sin parar mientras existe el archivo "vigilar".
visitar() { touch "$dir/vigilar"; while [ -f "$dir/vigilar" ]; do sirve /api/municipios >/dev/null 2>&1 && echo "bien $(date +%s)" || echo mal; done > "$dir/visitas.txt" & }
nadie_vio_un_error() { rm -f "$dir/vigilar"; wait; cut -d" " -f1 "$dir/visitas.txt" | sort | uniq -c; ! grep -q mal "$dir/visitas.txt" && grep -q bien "$dir/visitas.txt"; }

clave=$(openssl rand -hex 16)
clave_root=$(openssl rand -hex 16)
cp -R infra/ecs "$dir/ecs"
rm -f "$dir/ecs/.version" "$dir/ecs/despliegues.log"
printf 'networks:\n  default:\n    name: %s\n    external: true\n' "$ensayo" > "$dir/ecs/compose.override.yaml"
# El asistente apunta a un puerto cerrado: así cuenta el mensaje sin llamar a ningún proveedor.
cat > "$dir/ecs/.env" <<E
IMAGEN=$imagen
SITIO=alpa.localhost
PUERTO_HTTP=${PUERTO_HTTP:-3110}
PUERTO_HTTPS=$puerto
DB_HOST=bd
DB_NAME=alpa
DB_USER=alpa_web
DB_PASSWORD=$clave
DB_SSL=verify-full
DB_SSL_CA=/run/secrets/rds-ca.pem
ANTHROPIC_API_KEY=ninguna
ANTHROPIC_BASE_URL=http://127.0.0.1:9
CHAT_HASH_SALT=ensayo
E

# Git Bash no trae flock. El candado se comprueba más abajo en un contenedor Linux.
command -v flock >/dev/null || { mkdir "$dir/bin"; printf '#!/bin/sh\n' > "$dir/bin/flock"; chmod +x "$dir/bin/flock"; PATH=$dir/bin:$PATH; }

echo "1. Datos: de una base PostgreSQL 15 con la semilla a una 16 vacía, y migraciones"
crear_certificados "$dir" bd
cp "$dir/propia.pem" "$dir/ecs/rds-ca.pem"
docker network create "$ensayo" >/dev/null
puerto_origen=$(VERSION_PG=15 arrancar_postgres "$dir" "$ensayo-origen" --network "$ensayo" --network-alias origen)
puerto_bd=$(arrancar_postgres "$dir" "$ensayo-bd" --network "$ensayo" --network-alias bd)
docker exec "$ensayo-bd" psql -U postgres -q -c "CREATE ROLE root LOGIN CREATEROLE CREATEDB PASSWORD '$clave_root'" -c "CREATE DATABASE alpa OWNER root"
python_en() {  # puerto base usuario clave, orden...
  SUPABASE_DB_HOST=localhost SUPABASE_DB_PORT=$1 SUPABASE_DB_NAME=$2 SUPABASE_DB_USER=$3 SUPABASE_DB_PASSWORD=$4 python -m "${@:5}"
}
comprobar "origen migrado" python_en "$puerto_origen" postgres postgres postgres load.migrate
comprobar "origen con la semilla" python_en "$puerto_origen" postgres postgres postgres load.semilla_prueba
docker exec "$ensayo-origen" psql -U postgres -q -c "INSERT INTO chat_rate (clave, dia, n) VALUES ('ip:privada', now(), 1)" \
  -c "CREATE TABLE personas (nombre text)" -c "INSERT INTO personas VALUES ('no debe viajar')"
copiar_datos() {
  (cd "$dir/ecs" && ORIGEN="host=origen port=5432 dbname=postgres user=postgres sslmode=require" CLAVE_ORIGEN=postgres CLAVE_DESTINO=$clave_root \
    docker compose -f datos.yaml -f compose.override.yaml run --rm -T datos)
}
comprobar "copia los datos y los conteos coinciden" copiar_datos
sed -n 's/^Conteos/    &/p' "$dir/salida.txt"
comprobar "no viajan conversaciones ni tablas ajenas" test "$(sql "SELECT (SELECT count(*) FROM chat_rate) || ' ' || coalesce(to_regclass('personas')::text, 'sin personas')")" = "0 sin personas"
comprobar "no copia sobre una base con datos" rechaza "no está vacía" copiar_datos
comprobar "migra con root, que no es superusuario" python_en "$puerto_bd" alpa root "$clave_root" load.migrate
export ALPA_WEB_PASSWORD=$clave
comprobar "contraseña de alpa_web" python_en "$puerto_bd" alpa root "$clave_root" load.migrate --clave-rol alpa_web

echo "2. Dos versiones de la imagen y dos rotas"
construir() { docker build -t "$imagen:$1" "${@:2}"; }
comprobar "versión $v1" construir $v1 --build-arg APP_VERSION=$v1 web
comprobar "versión $v2" construir $v2 --build-arg APP_VERSION=$v2 web
printf 'FROM %s\nCMD ["node", "-e", "process.exit(1)"]\n' "$imagen:$v2" | comprobar "rota: no arranca" construir rota -
printf 'FROM %s\nENV HOSTNAME=127.0.0.1 APP_VERSION=aislada\n' "$imagen:$v2" | comprobar "aislada: funciona por dentro, pero el proxy no la alcanza" construir aislada -
comprobar "la imagen no trae configuración ni archivos .env" docker run --rm "$imagen:$v2" sh -c '! env | grep -E "^(DB_|ANTHROPIC|GROQ)" && ! find /app -name ".env*" | grep . && [ "$(id -u)" != 0 ]'

echo "3. Despliegues"
con_env() {  # expresión de sed para .env, etiqueta: intenta publicar con esa configuración y la deja como estaba
  local codigo=0
  cp "$dir/ecs/.env" "$dir/env"; sed -i "$1" "$dir/ecs/.env"
  desplegar "$2" || codigo=$?
  cp "$dir/env" "$dir/ecs/.env"; return $codigo
}
comprobar "no publica sin DB_SSL" rechaza "DB_SSL debe ser verify-ca o verify-full" con_env '/^DB_SSL=/d' $v1
comprobar "no publica con DB_SSL=require" rechaza "DB_SSL debe ser verify-ca o verify-full" con_env 's/^DB_SSL=.*/DB_SSL=require/' $v1
en_linux() { docker run --rm -i postgres:16-alpine bash -c "cat > /tmp/desplegar.sh; touch /tmp/.env; $1 bash /tmp/desplegar.sh $v1" < infra/ecs/desplegar.sh; }
comprobar "no publica si hay otra publicación en curso" rechaza "Hay otra publicación en curso" en_linux "exec 8> /tmp/.candado; flock -n 8;"
comprobar "y sin otra en curso, el candado deja pasar" rechaza "DB_SSL debe ser" en_linux ""
comprobar "publica la primera versión" desplegar $v1
comprobar "responde por HTTPS con $v1" version_es $v1
visitar
comprobar "publica la segunda" desplegar $v2
comprobar "responde $v2" version_es $v2
comprobar "nadie vio un error durante el cambio" nadie_vio_un_error
visitar
comprobar "rechaza la imagen que no arranca" rechaza "rota rechazada en la prueba; sigue $v2" desplegar rota
comprobar "sigue $v2" version_es $v2
comprobar "nadie vio un error con la imagen rota" nadie_vio_un_error
visitar
comprobar "la aislada pasa la prueba interna y falla al publicarse" rechaza "aislada falló al publicarse" desplegar aislada
comprobar "volvió sola a $v2" version_es $v2
comprobar "y lo anotó en el registro" grep "$v2 restaurada automáticamente" "$dir/ecs/despliegues.log"
comprobar "y quedó registrada como activa" activa_es $v2
rm -f "$dir/vigilar"; wait
awk '$1 == "bien" { if (p && $2 - p > m) m = $2 - p; p = $2 } END { print "    corte más largo entre dos respuestas: " m " s" }' "$dir/visitas.txt"
comprobar "regreso manual" desplegar --volver
comprobar "responde $v1" version_es $v1
sed 's/^/    /' "$dir/ecs/despliegues.log"

echo "4. Prueba de humo por HTTPS, desde fuera del servidor y con el certificado comprobado"
humo() {
  local ca ip
  ca=$(cd "$dir/ecs" && ETIQUETA=- docker compose exec -T proxy cat /data/caddy/pki/authorities/local/root.crt)
  ip=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$ensayo\").IPAddress}}" "$ensayo-proxy-1")
  docker run --rm --network "$ensayo" --add-host "alpa.localhost:$ip" -e CA="$ca" -e BASE_URL=https://alpa.localhost \
    -e VERSION_ESPERADA=$v1 "$imagen:$v1" sh -c 'echo "$CA" > /tmp/ca.crt && NODE_EXTRA_CA_CERTS=/tmp/ca.crt node scripts/test-api.mjs'
}
comprobar "piloto completo" humo
cat "$dir/salida.txt"

echo "5. Aislamiento"
comprobar "la web se conecta como alpa_web y cifrada" test "$(sql "SELECT string_agg(DISTINCT usename || ' ' || ssl, ',') FROM pg_stat_activity JOIN pg_stat_ssl USING (pid) WHERE application_name = 'alpa-web'")" = "alpa_web true"
comprobar "alpa_web lee" como_web "SELECT count(*) FROM dim_municipio"
comprobar "alpa_web no modifica datos" rechaza "permission denied" como_web "UPDATE fact_produccion_agricola SET rendimiento_t_ha = 0"
comprobar "alpa_web no crea tablas" rechaza "permission denied" como_web "CREATE TABLE intrusa (id int)"
comprobar "nadie entra a la base sin contraseña correcta" rechaza "password authentication failed" env clave=otra bash -c "$(declare -f como_web); ensayo=$ensayo; como_web 'SELECT 1'"
comprobar "el contenedor no puede escribir en su código" rechaza "Read-only file system" en_web touch /app/server.js
preguntar() { curl -sSk --resolve "alpa.localhost:$puerto:127.0.0.1" "https://alpa.localhost:$puerto/api/chat" -H "x-real-ip: $1" -H "x-forwarded-for: $1" -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"¿Cuánto maíz produce El Espinal?"}]}' >/dev/null; }
sql "DELETE FROM chat_rate" >/dev/null
for ip in 198.51.100.1 198.51.100.2 198.51.100.3; do preguntar $ip; done
comprobar "tres direcciones inventadas cuentan como un solo visitante" test "$(sql "SELECT count(*) || ' visitante, ' || max(n) || ' mensajes' FROM chat_rate WHERE clave LIKE 'ip:%'")" = "1 visitante, 3 mensajes"

echo "6. Sin base de datos"
docker stop "$ensayo-bd" >/dev/null
comprobar "responde 503 sin detalles internos" en_web node scripts/test-api.mjs --bd-caida
docker start "$ensayo-bd" >/dev/null
recuperada() { for _ in $(seq 30); do sirve /api/health && return; sleep 1; done; return 1; }
comprobar "se recupera sola cuando la base vuelve" recuperada

[ $fallos = 0 ] && echo "Todo correcto." || { echo "$fallos comprobaciones fallaron."; exit 1; }
