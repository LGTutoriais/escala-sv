#!/usr/bin/env bash
# Esvazia o banco para rodar o teste de integração do zero.
# Uso:  ./test/reset-banco.sh            (container padrão escala-db)
#       CONTAINER=outro ./test/reset-banco.sh
set -euo pipefail
CONTAINER="${CONTAINER:-escala-db}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SENHA_ROOT="$(grep '^DB_SENHA_ROOT=' "$RAIZ/.env" | cut -d= -f2-)"
BANCO="$(grep '^DB_NOME=' "$RAIZ/.env" | cut -d= -f2-)"
USUARIO="$(grep '^DB_USUARIO=' "$RAIZ/.env" | cut -d= -f2-)"
docker exec "$CONTAINER" mysql -uroot -p"$SENHA_ROOT" -e \
  "DROP DATABASE IF EXISTS \`$BANCO\`;
   CREATE DATABASE \`$BANCO\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   GRANT ALL ON \`$BANCO\`.* TO '$USUARIO'@'%';
   FLUSH PRIVILEGES;" 2>&1 | grep -v "Using a password" || true
echo "Banco $BANCO recriado. Reinicie a API para o esquema ser montado de novo."
