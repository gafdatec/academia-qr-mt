# syntax=docker/dockerfile:1
# B14 · Web (Next.js 16, output standalone) for Railway. Build from the REPO ROOT:
#   docker build -f apps/web/Dockerfile \
#     --build-arg API_INTERNAL_URL=http://api.railway.internal:4000 \
#     --build-arg PHOTO_STORAGE_ORIGIN=https://<bucket>.<endpoint host> -t alq-web .
# Rewrites (/api/* -> private API) and security headers (CSP img-src) are fixed at build time.
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The root `prepare` script installs git hooks (lefthook): no git repository in the image.
RUN node -e "const f='package.json',fs=require('fs'),p=JSON.parse(fs.readFileSync(f));delete p.scripts.prepare;fs.writeFileSync(f,JSON.stringify(p,null,2))"
COPY apps/web/package.json apps/web/
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@alq/web..."
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG API_INTERNAL_URL
ARG PHOTO_STORAGE_ORIGIN
# F40: only for a pool (e.g. acadexy.app); empty = dedicated installation
ARG NEXT_PUBLIC_POOL_BASE_HOST=
RUN test -n "$API_INTERNAL_URL" || { echo "build arg API_INTERNAL_URL is required (http://api.railway.internal:4000)"; exit 1; } \
  && test -n "$PHOTO_STORAGE_ORIGIN" || { echo "build arg PHOTO_STORAGE_ORIGIN is required (https origin of the photos bucket)"; exit 1; }
ENV NEXT_TELEMETRY_DISABLED=1 API_INTERNAL_URL=$API_INTERNAL_URL PHOTO_STORAGE_ORIGIN=$PHOTO_STORAGE_ORIGIN \
    NEXT_PUBLIC_POOL_BASE_HOST=$NEXT_PUBLIC_POOL_BASE_HOST
RUN pnpm --filter @alq/shared build && pnpm --filter @alq/web build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
