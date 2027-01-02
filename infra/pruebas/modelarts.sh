#!/usr/bin/env bash
# Entrena con la imagen de ModelArts en este equipo, tal como lo haría el servicio: sin red, sin base de datos, con el
# usuario 1000 y las rutas entregadas de las dos formas posibles.
#
#   python -m models.versiones exportar datos_modelo
#   bash infra/pruebas/modelarts.sh datos_modelo ensayo_local
#   bash infra/pruebas/modelarts.sh                              solo construye y revisa la imagen, como en el CI
set -euo pipefail
export MSYS_NO_PATHCONV=1                                   # Git Bash no debe tocar rutas del contenedor
[ $# -eq 0 ] || [ $# -eq 2 ] || { echo "Uso: $0 [CARPETA_DE_DATOS CARPETA_DE_SALIDA]" >&2; exit 2; }
ruta() { (cd "$1" && { pwd -W 2>/dev/null || pwd; }); }     # en Windows, la ruta que entiende Docker
if [ $# -eq 2 ]; then
  mkdir -p "$2"
  chmod a+rwx "$2"                                          # el usuario 1000 de la imagen no es el de este equipo
  datos=$(ruta "$1") salida=$(ruta "$2")
fi
cd "$(dirname "$0")/../.."
[ -z "$(git status --porcelain -- requirements.lock config load models infra/modelarts)" ] ||
  { echo "Hay cambios sin guardar en el código que va en la imagen: haz el commit antes." >&2; exit 1; }
commit=$(git rev-parse HEAD)
imagen="alpa-modelo:$commit"

docker build --quiet --platform linux/amd64 --file infra/modelarts/Dockerfile --build-arg COMMIT_CODIGO="$commit" --tag "$imagen" . >/dev/null
[ "$(docker run --rm "$imagen" id -u)" = 1000 ] || { echo "La imagen no corre con el usuario 1000." >&2; exit 1; }
sin_rutas=$(docker run --rm --network none "$imagen" 2>&1) && { echo "Sin rutas debía fallar." >&2; exit 1; }
grep -q "faltan las carpetas de entrada" <<<"$sin_rutas" || { echo "$sin_rutas" >&2; exit 1; }
echo "Imagen lista: $imagen, $(docker image inspect --format '{{.Size}}' "$imagen" | awk '{printf "%.0f MB", $1/1e6}')."
[ $# -eq 2 ] || exit 0

correr() { docker run --rm --network none --volume "$datos:/entrada:ro" --volume "$salida:/salida" "$@"; }
correr "$imagen" python /home/ma-user/entrenar.py --data_url=/entrada --train_url=/salida --otro=1
rm "$salida"/version.json "$salida"/pronosticos.parquet
correr --env data_url=/entrada --env train_url=/salida --env MA_CURRENT_INSTANCE_NAME=ensayo-local "$imagen" >/dev/null
for dato in "\"commit_codigo\": \"$commit\"" '"ejecucion": "ensayo-local"'; do
  grep -q "$dato" "$salida/version.json" || { echo "La versión no dice $dato." >&2; exit 1; }
done
echo "Versión de ensayo lista en $2."
