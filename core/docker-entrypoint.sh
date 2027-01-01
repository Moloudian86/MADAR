#!/bin/sh
# MADAR School Core container start:
# 1) load the Central connection written at activation time from the school's persistent volume
#    (the installation private key lives ONLY there, never in Central and never in the image),
# 2) apply database migrations, 3) start the server.
set -e
mkdir -p /data/uploads /data/private-uploads /data/config
if [ -f /data/config/central.env ]; then
  set -a
  # shellcheck disable=SC1091
  . /data/config/central.env
  set +a
fi
cd /app/backend
npx prisma migrate deploy
exec node dist/src/server.js
