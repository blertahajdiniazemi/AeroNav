# Build from the repository root so that /locales and /data are available to the bundler:
#   docker build -f frontend/Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=http://localhost:8000 -t aeronav-frontend .
FROM node:22-alpine AS deps
WORKDIR /repo/frontend
COPY frontend/package.json frontend/package-lock.json ./
COPY frontend/scripts ./scripts
RUN npm ci --ignore-scripts

FROM node:22-alpine AS build
WORKDIR /repo
ARG NEXT_PUBLIC_API_BASE_URL=""
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /repo/frontend/node_modules ./frontend/node_modules
COPY locales ./locales
COPY data ./data
COPY frontend ./frontend
WORKDIR /repo/frontend
RUN node scripts/sync-vendor.mjs && npm run build

FROM node:22-alpine AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
RUN addgroup --system --gid 10001 aeronav && adduser --system --uid 10001 --ingroup aeronav aeronav
# `output: "standalone"` with outputFileTracingRoot = repository root keeps the /frontend prefix.
COPY --from=build --chown=aeronav:aeronav /repo/frontend/.next/standalone ./
COPY --from=build --chown=aeronav:aeronav /repo/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=aeronav:aeronav /repo/frontend/public ./frontend/public
USER aeronav
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/en >/dev/null || exit 1
CMD ["node", "frontend/server.js"]
