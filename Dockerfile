FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@12.9.1
WORKDIR /app
ENV CI=true
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile && pnpm build

FROM build AS api
ENV NODE_ENV=production
RUN install -d -o node -g node /data
USER node
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/server.js"]

FROM api AS backup
USER root
RUN apt-get update && apt-get install -y --no-install-recommends age tzdata util-linux \
    && rm -rf /var/lib/apt/lists/*
COPY --chmod=0755 deploy/sqlite-backup.sh /usr/local/bin/sqlite-backup
ENTRYPOINT ["/usr/local/bin/sqlite-backup"]
CMD ["schedule"]

FROM caddy:2-alpine AS web
COPY --from=build /app/apps/web/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
