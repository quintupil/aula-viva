# Una sola imagen para todos los servicios (gateway, auth, content, worker); APP elige cuál arranca.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ARG APP
ENV APP=${APP}
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Carpeta del volumen de archivos adjuntos (D10): un volumen nuevo hereda este dueño.
RUN mkdir -p /data/files && chown node:node /data/files
USER node
CMD ["sh", "-c", "exec node --enable-source-maps dist/${APP}/main.js"]
