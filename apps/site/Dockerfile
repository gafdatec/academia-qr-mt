# syntax=docker/dockerfile:1
# F27 · Acadexy public site: build the static export with Node (prices from @alq/shared), serve
# it with Caddy (no Node server). Build from the REPO ROOT:
#   docker build -f apps/site/Dockerfile --build-arg NEXT_PUBLIC_SITE_URL=https://acadexy.app \
#     --build-arg NEXT_PUBLIC_SITE_INDEXING=on [--build-arg NEXT_PUBLIC_DEMO_URL=https://…] -t alq-site .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The root `prepare` script installs git hooks (lefthook): no git repository in the image.
RUN node -e "const f='package.json',fs=require('fs'),p=JSON.parse(fs.readFileSync(f));delete p.scripts.prepare;fs.writeFileSync(f,JSON.stringify(p,null,2))"
COPY apps/site/package.json apps/site/
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@alq/site..."
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY apps/site apps/site
ARG NEXT_PUBLIC_SITE_URL=https://acadexy.app
# Search engines are allowed only with NEXT_PUBLIC_SITE_INDEXING=on (default: noindex).
ARG NEXT_PUBLIC_SITE_INDEXING=off
ARG NEXT_PUBLIC_DEMO_URL=
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
  NEXT_PUBLIC_SITE_INDEXING=$NEXT_PUBLIC_SITE_INDEXING NEXT_PUBLIC_DEMO_URL=$NEXT_PUBLIC_DEMO_URL
RUN pnpm --filter @alq/shared build && pnpm --filter @alq/site build

FROM caddy:2.11-alpine
COPY apps/site/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/site/out /srv
# Caddy keeps its state in XDG dirs; the non-root user writes them to /tmp
ENV PORT=8080 XDG_CONFIG_HOME=/tmp/caddy XDG_DATA_HOME=/tmp/caddy
EXPOSE 8080
USER 1000:1000
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
