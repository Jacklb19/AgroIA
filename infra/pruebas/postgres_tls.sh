# Lo que comparten las pruebas: certificados y un PostgreSQL con TLS en un contenedor temporal.
# shellcheck shell=bash
export MSYS_NO_PATHCONV=1                                   # Git Bash no debe tocar rutas del contenedor ni /CN=...

# Deja en la carpeta $1 dos autoridades (propia y ajena) y un certificado para el servidor $2 firmado por la propia.
crear_certificados() (
  cd "$1"
  printf '[req]\ndistinguished_name=dn\nx509_extensions=ca\n[dn]\n[ca]\nbasicConstraints=critical,CA:TRUE\n[san]\nsubjectAltName=DNS:%s\n' "$2" > openssl.cnf
  export OPENSSL_CONF=openssl.cnf
  for ca in propia ajena; do
    openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$ca" -keyout $ca.key -out $ca.pem 2>/dev/null
  done
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$2" -keyout servidor.key -out servidor.csr 2>/dev/null
  openssl x509 -req -days 2 -in servidor.csr -CA propia.pem -CAkey propia.key -CAcreateserial \
    -extfile openssl.cnf -extensions san -out servidor.pem 2>/dev/null
)

# Arranca el contenedor $2 con los certificados de la carpeta $1 y espera a que acepte conexiones. Lo demás son opciones
# de docker. Escribe el puerto que quedó abierto en 127.0.0.1; usuario, contraseña y base: postgres. Versión 16, o la de
# VERSION_PG.
arrancar_postgres() {
  local carpeta=$1 contenedor=$2; shift 2
  docker create --name "$contenedor" -e POSTGRES_PASSWORD=postgres -p 127.0.0.1::5432 "$@" --entrypoint sh "postgres:${VERSION_PG:-16}-alpine" -c '
    cp /servidor.* /tmp/ && chown postgres /tmp/servidor.* && chmod 600 /tmp/servidor.key &&
    exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tmp/servidor.pem -c ssl_key_file=/tmp/servidor.key' >/dev/null
  ( cd "$carpeta" && docker cp -q servidor.pem "$contenedor:/" && docker cp -q servidor.key "$contenedor:/" )
  docker start "$contenedor" >/dev/null
  for _ in $(seq 120); do
    docker logs "$contenedor" 2>&1 | grep "PostgreSQL init process complete" >/dev/null && docker exec "$contenedor" pg_isready -q && break
    sleep 0.5
  done
  docker port "$contenedor" 5432 | sed -n '1s/.*://p'
}
