# Imagen de producción del front de Digi!HME (Next.js 15, salida `standalone`).
# Las variables NEXT_PUBLIC_* se "hornean" al construir: hay que pasarlas como argumentos de build.
#   docker build -t digihme-web \
#     --build-arg NEXT_PUBLIC_API_MODE=http \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.tu-dominio.pe/api .

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /app
# Sin valores por defecto a propósito: una imagen construida sin argumentos serviría datos de prueba sin avisar.
ARG NEXT_PUBLIC_API_MODE
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_MODE=$NEXT_PUBLIC_API_MODE \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN test "$NEXT_PUBLIC_API_MODE" = "http" -a -n "$NEXT_PUBLIC_API_URL" \
    || { echo "ERROR: pasa --build-arg NEXT_PUBLIC_API_MODE=http y --build-arg NEXT_PUBLIC_API_URL=https://api.tu-dominio.pe/api" >&2; exit 1; }
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# `standalone` ya trae solo las dependencias que usa; `public` (service worker, íconos, logo) y `.next/static` se copian aparte.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
