# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
FROM ${NODE_IMAGE} AS tools
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates tar gzip \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@11.5.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

# Preserve the build inputs independently of the NAS and its private configuration.
FROM tools AS recovery
COPY Dockerfile .dockerignore ./
COPY tsconfig.base.json ./
COPY docs/CHANGELOG.md docs/
COPY packages/shared/ packages/shared/
COPY apps/api/ apps/api/
COPY apps/web/ apps/web/
RUN tar -czf /application.tar.gz .

FROM tools AS build
RUN pnpm install --frozen-lockfile
COPY --from=recovery /app/ ./
RUN pnpm build

FROM tools AS dependencies
RUN pnpm --filter "api..." install --prod --frozen-lockfile

FROM ${NODE_IMAGE} AS production
WORKDIR /app
ENV NODE_ENV=production \
    NODE_OPTIONS=--conditions=compiled \
    PORT=3000 \
    TZ=Europe/Paris \
    RECOVERY_SOURCE=/app/application.tar.gz \
    WEB_DIR=/app/apps/web/dist \
    DATABASE_PATH=/data/aquapresence.db \
    DATA_DIR=/data
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=dependencies /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build /app/docs/CHANGELOG.md ./docs/
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY --from=build /app/packages/shared/package.json ./packages/shared/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=recovery /application.tar.gz ./application.tar.gz
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack && mkdir -p /data && chown node:node /data
USER node
WORKDIR /app/apps/api
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/server.js"]
