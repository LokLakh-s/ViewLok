# ViewLok: the web app and its server in one image, on one port (8080).
#   docker build -t viewlok .

# The web app: files that are the same on every architecture, built on this machine's own.
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS app
WORKDIR /app
ENV CI=1 EXPO_NO_TELEMETRY=1
# How many processes build it: as many as the processors, unless given (--build-arg WORKERS=2).
ARG WORKERS
COPY app/package.json app/package-lock.json ./
COPY app/patches ./patches
RUN npm ci --no-audit --no-fund
COPY app ./
# version.txt: what an open page compares itself with, to load the new version by itself (app/src/lib/webUpdate.ts).
# The gzipped copies are sent as they are to the browsers that take them (gateway/src/site.ts).
RUN npx expo export --platform web --output-dir dist ${WORKERS:+--max-workers "$WORKERS"} \
  && node -p "require('./package.json').version" > dist/version.txt \
  && find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.json' -o -name '*.svg' -o -name '*.ttf' \) -size +1k -exec gzip -9 -k {} +

# The server. better-sqlite3 is a native addon, compiled for the image's architecture: the tools for it stay here.
FROM node:22-alpine AS gateway
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY gateway/package.json gateway/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY gateway/tsconfig.json ./
COPY gateway/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
LABEL org.opencontainers.image.source=https://github.com/LokLakh-s/ViewLok \
      org.opencontainers.image.licenses=AGPL-3.0-or-later
WORKDIR /app
ENV NODE_ENV=production WEB_DIR=/app/web DATA_DIR=/data
# Access schedules are checked in the server's local time (TZ), as Jellyfin does.
RUN apk add --no-cache tzdata && mkdir -p /data && chown node:node /data
COPY --from=gateway /app/node_modules ./node_modules
COPY --from=gateway /app/dist ./dist
COPY gateway/assets ./assets
COPY gateway/package.json ./
COPY LICENSE ./
COPY --from=app /app/dist ./web
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-8080}/health" || exit 1
CMD ["node", "dist/server.js"]
