#!/usr/bin/env bash
# Publica una versión de la web en este servidor o vuelve a la anterior. La configuración está en .env.
#
#   ./desplegar.sh <commit>    prueba esa imagen junto a la que está sirviendo y, si pasa, la reemplaza
#   ./desplegar.sh --volver    vuelve a la versión anterior
#   ./desplegar.sh --estado    versión activa, anterior e historial
#
# Si algo falla, queda sirviendo la versión que había y el comando termina con error.
set -euo pipefail
cd "$(dirname "$0")"

# Una publicación a la vez. --estado solo lee y no espera a nadie.
if [ "${1:-}" != --estado ]; then
  exec 9> .candado
  flock -n 9 || { echo "Hay otra publicación en curso en este servidor." >&2; exit 1; }
fi

variable() { sed -n "s/^$1=//p" .env | tail -1; }
SITIO=$(variable SITIO)
PUERTO=$(variable PUERTO_HTTPS)
PUERTO=${PUERTO:-443}
CANDIDATA=alpa-candidata

activa='' anterior=''
# shellcheck source=/dev/null
[ -f .version ] && . ./.version

registrar() { echo "$(date -u +%FT%TZ) $1 $2" | tee -a despliegues.log; }
exigir_tls() {  # sin DB_SSL la web cifra, pero no comprueba con qué servidor habla
  case $(variable DB_SSL) in
    verify-ca | verify-full) [ -s rds-ca.pem ] || { echo "Falta rds-ca.pem, la CA de RDS." >&2; return 1; } ;;
    *) echo "DB_SSL debe ser verify-ca o verify-full en .env." >&2; return 1 ;;
  esac
}
quitar_candidata() { docker rm -f $CANDIDATA >/dev/null 2>&1 || true; }

# Arranca la imagen con la misma configuración, sin recibir visitas, y le corre la prueba de humo del piloto.
probar() {
  quitar_candidata
  trap quitar_candidata EXIT
  ETIQUETA=$1 docker compose run -d --no-deps --name $CANDIDATA web >/dev/null || return
  for _ in $(seq 60); do
    case $(docker inspect -f '{{.State.Status}} {{.State.Health.Status}}' $CANDIDATA) in
      "running healthy") docker exec -e VERSION_ESPERADA="${1:0:12}" $CANDIDATA node scripts/test-api.mjs; return ;;
      "running starting") sleep 1 ;;
      *) break ;;
    esac
  done
  echo "La imagen no arrancó bien. Últimas líneas de su registro:" >&2
  docker logs --tail 15 $CANDIDATA >&2
  return 1
}

# ¿Responde este servidor, por HTTPS, con la versión pedida? El dominio ya debe apuntar aquí la primera vez: sin eso el
# proxy no obtiene el certificado. --resolve evita salir a Internet para volver a esta misma máquina.
responde() {
  local respuesta opciones=(-fsS --max-time 5 --resolve "$SITIO:$PUERTO:127.0.0.1")
  [[ $SITIO == *.localhost ]] && opciones+=(-k)      # en local el certificado es de una CA propia
  # La primera vez el proxy tarda en obtener el certificado; después, si no responde pronto es que algo va mal.
  for _ in $(seq "$([ -n "$activa" ] && echo 4 || echo 24)"); do
    respuesta=$(curl "${opciones[@]}" "https://$SITIO:$PUERTO/api/health" 2>/dev/null) || true
    [[ $respuesta == *"\"version\":\"${1:0:12}\""* ]] && return
    sleep 1
  done
  echo "https://$SITIO:$PUERTO no responde con la versión ${1:0:12}" >&2
  return 1
}

publicar() { ETIQUETA=$1 docker compose up -d --wait --wait-timeout 90 && responde "$1"; }

cambiar() {  # etiqueta, motivo
  if publicar "$1"; then
    [ "$1" = "$activa" ] || anterior=$activa
    printf 'activa=%s\nanterior=%s\n' "$1" "$anterior" > .version
    registrar "$1" "$2"
  else
    registrar "$1" "falló al publicarse"
    [ -n "$activa" ] && publicar "$activa" && registrar "$activa" "restaurada automáticamente"
    return 1
  fi
}

case ${1:-} in
  --estado)
    echo "activa:   ${activa:-ninguna}"
    echo "anterior: ${anterior:-ninguna}"
    [ ! -f despliegues.log ] || tail -20 despliegues.log ;;
  --volver)
    [ -n "$anterior" ] || { echo "No hay una versión anterior registrada." >&2; exit 1; }
    exigir_tls
    cambiar "$anterior" "publicada (regreso manual)" ;;
  '' | -*)
    sed -n '2,6s/^# \{0,1\}//p' "$0"; exit 2 ;;
  *)
    exigir_tls
    probar "$1" || { registrar "$1" "rechazada en la prueba; sigue ${activa:-ninguna}"; exit 1; }
    quitar_candidata
    cambiar "$1" "publicada" ;;
esac
