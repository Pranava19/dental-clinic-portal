#!/bin/sh
set -e

if [ -z "${DENTAL_APP_PASSWORD:-}" ]; then
  echo "ERROR: DENTAL_APP_PASSWORD is not set" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$DENTAL_APP_PASSWORD" <<'EOSQL'
SELECT format('CREATE ROLE dental_app LOGIN PASSWORD %L NOBYPASSRLS', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dental_app')
\gexec
EOSQL
