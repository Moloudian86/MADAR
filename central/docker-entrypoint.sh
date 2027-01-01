#!/bin/sh
# MADAR Central container start: apply database migrations, then start the server.
set -e
cd /app/backend
npx prisma migrate deploy
exec node dist/server.js
