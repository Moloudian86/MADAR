# MADAR Central — the owner panel (Task 6.3 local Docker mode).
# The backend serves the built website too, so Central is a single port / origin.
# docker.io provides the Docker CLI client used by provisioning to create school containers
# through the mounted socket (local/dev only: socket access is root-equivalent on the host).
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci
COPY frontend ./frontend
RUN cd frontend && npm run build

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci
COPY backend ./backend
RUN cd backend && npx prisma generate && npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates docker.io && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production FRONTEND_DIST=/app/frontend/dist
WORKDIR /app/backend
# All dependencies (including tsx/prisma) stay in the image: owner:create runs inside this container.
COPY --from=build /app/backend /app/backend
COPY --from=build /app/frontend/dist /app/frontend/dist
COPY docker-entrypoint.sh /usr/local/bin/madar-central-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/madar-central-entrypoint && chmod +x /usr/local/bin/madar-central-entrypoint
EXPOSE 5100
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5100)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["madar-central-entrypoint"]
