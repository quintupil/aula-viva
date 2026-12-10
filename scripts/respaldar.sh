#!/usr/bin/env sh
# Respaldo de aula-viva: la base (pg_dump) y los archivos adjuntos (volumen `files`, D10).
# Las dos copias se sacan juntas porque se necesitan juntas: content.files apunta a los
# archivos del volumen, y un respaldo sin el otro deja adjuntos rotos.
#
# Uso (desde app-doc-curso, con los contenedores arriba):
#   sh scripts/respaldar.sh            -> respaldos/respaldo-AAAA-MM-DD-HHMM.sql y ...-archivos.tar.gz
#
# Restaurar (borra lo que haya; hazlo con la app detenida salvo postgres y api-gateway):
#   docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < respaldos/<respaldo>.sql
#   docker compose exec -T api-gateway sh -c 'rm -rf /data/files/* /data/files/.nest-storage && tar xzf - -C /data/files' < respaldos/<respaldo>-archivos.tar.gz
#
# respaldos/ está en .gitignore: tiene datos de usuarios y hashes de contraseñas.
set -eu

cd "$(dirname "$0")/.."
mkdir -p respaldos
stamp=$(date +%Y-%m-%d-%H%M)
sql="respaldos/respaldo-$stamp.sql"
files="respaldos/respaldo-$stamp-archivos.tar.gz"

docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$sql"
# Las rutas del contenedor van dentro de `sh -c`: Git Bash (Windows) convierte las que van sueltas.
docker compose exec -T api-gateway sh -c 'tar czf - -C /data/files .' > "$files"

echo "Base:     $sql ($(wc -c < "$sql") bytes)"
echo "Archivos: $files ($(wc -c < "$files") bytes)"
