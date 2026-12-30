#!/usr/bin/env bash
# Corre dentro del contenedor de datos.yaml. Copia los datos del proyecto a la base de la demo, que debe estar vacía, y
# compara los conteos. Todo o nada: si algo falla, el destino queda vacío. Después se aplican las migraciones.
set -euo pipefail

: "${ORIGEN:?Define ORIGEN sin la contraseña: export ORIGEN='host=… port=5432 dbname=… user=… sslmode=require'}"
DESTINO="host=$DB_HOST port=$DB_PORT dbname=$DB_NAME user=root sslmode=$DB_SSL sslrootcert=/rds-ca.pem"
[ -n "${CLAVE_ORIGEN:-}" ] || { read -rsp "Contraseña del origen: " CLAVE_ORIGEN; echo; }
[ -n "${CLAVE_DESTINO:-}" ] || { read -rsp "Contraseña de root en el destino: " CLAVE_DESTINO; echo; }
en_origen() { PGPASSWORD=$CLAVE_ORIGEN "$@" -d "$ORIGEN"; }
en_destino() { PGPASSWORD=$CLAVE_DESTINO "$@" -d "$DESTINO"; }

# Lo único que viaja. De las conversaciones (chat_*) pasa la estructura, que las migraciones esperan, y ninguna fila.
TABLAS=(-t 'public.dim_*' -t 'public.fact_*' -t 'public.pred_*' -t public.model_version -t public.fuente_dato
        -t public.ingest_run -t public.informe_precio_diario
        -t public.schema_migrations -t 'public.chat_*' --exclude-table-data 'public.chat_*')

contar() {  # tabla|filas de cada tabla con datos
  "$1" psql -XtA -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('SELECT %L, count(*) FROM public.%I', relname, relname) FROM pg_class
WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
  AND relname ~ '^(dim|fact|pred)_|^(model_version|fuente_dato|ingest_run|informe_precio_diario)$' ORDER BY relname
\gexec
SQL
}

version() { "$1" psql -XtA -c "SELECT current_setting('server_version_num')::int / 10000"; }
origen=$(version en_origen)
destino=$(version en_destino)
herramienta=$(pg_dump --version | sed -E 's/.* ([0-9]+).*/\1/')
if [ "$origen" -gt "$herramienta" ] || [ "$origen" -gt "$destino" ]; then
  echo "El origen es PostgreSQL $origen, el destino $destino y esta copia usa pg_dump $herramienta: no se puede copiar a una versión anterior." >&2
  echo "Crea la base con la versión $origen y cambia POSTGRES_COPIA a $origen en .env." >&2
  exit 1
fi

# Tablas, vistas, secuencias y funciones: si algo falla se vacía el esquema entero, así que no debe haber nada ajeno.
existentes=$(en_destino psql -XtA -c "SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace)
                                           + (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace)")
[ "$existentes" = 0 ] || { echo "La base $DB_NAME no está vacía ($existentes objetos); solo se copia a una vacía." >&2; exit 1; }
vaciar() {
  en_destino psql -Xq -v ON_ERROR_STOP=1 -o /dev/null -c "SET client_min_messages = warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public"
  echo "El destino quedó vacío; se puede repetir la copia." >&2
}

echo "Copiando…"
en_origen pg_dump -Fc --no-owner --no-privileges "${TABLAS[@]}" -f /tmp/copia
# Las políticas nombran roles que aquí no existen; las migraciones crean los roles y las políticas que hacen falta.
pg_restore -l /tmp/copia | grep -v ' POLICY ' > /tmp/lista
# pg_attver es un dato interno que PostgreSQL guarda desde diciembre de 2026; un servidor sin esa actualización lo rechaza.
pg_restore --no-owner --no-privileges -L /tmp/lista -f - /tmp/copia |
  sed -E '/^ALTER TABLE ONLY .* SET \(pg_attver=[0-9]+\);$/d' > /tmp/copia.sql
en_destino psql -Xq -v ON_ERROR_STOP=1 --single-transaction -o /dev/null -f /tmp/copia.sql

# Desde aquí el destino tiene datos. Antes no: la restauración es una sola transacción, y vaciar borraría los de otra copia.
trap vaciar EXIT
contar en_origen > /tmp/origen
contar en_destino > /tmp/destino
cat /tmp/destino
if ! diff -U0 /tmp/origen /tmp/destino; then
  echo "Los conteos no coinciden (- origen, + destino): alguien escribió en el origen durante la copia." >&2
  exit 1
fi
trap - EXIT
echo "Conteos iguales en $(wc -l < /tmp/destino) tablas. Sigue: python -m load.migrate"
