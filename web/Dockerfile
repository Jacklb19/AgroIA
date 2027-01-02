# Imagen de la web. No lleva configuración ni secretos: se pasan al arrancar (web/.env.example).
#   docker build -t alpa-web:$(git rev-parse HEAD) --build-arg APP_VERSION=$(git rev-parse HEAD) web
FROM node:24.24.0-alpine3.25 AS compilacion
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV SALIDA_AUTONOMA=1 NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24.24.0-alpine3.25
WORKDIR /app
COPY --from=compilacion /app/.next/standalone ./
COPY --from=compilacion /app/.next/static ./.next/static
COPY --from=compilacion /app/public ./public
# La prueba de humo viaja con la versión que comprueba.
COPY --from=compilacion /app/scripts/test-api.mjs ./scripts/
ARG APP_VERSION=local
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=6s --start-period=20s \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health
CMD ["node", "server.js"]
