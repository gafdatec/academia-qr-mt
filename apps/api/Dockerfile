# syntax=docker/dockerfile:1
# B14 · API (NestJS 12) for Railway, plus the database deploy step (migrations, runtime role,
# first admin) used as the service's pre-deploy command:
#   node /opt/db/scripts/deploy-db.mjs
# Build from the REPO ROOT:   docker build -f apps/api/Dockerfile -t alq-api .
# Debian slim (glibc): prebuilt @node-rs/argon2 and the Prisma schema engine need no musl.
FROM node:24-bookworm-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /repo

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The root `prepare` script installs git hooks (lefthook): no git repository in the image.
RUN node -e "const f='package.json',fs=require('fs'),p=JSON.parse(fs.readFileSync(f));delete p.scripts.prepare;fs.writeFileSync(f,JSON.stringify(p,null,2))"
COPY apps/api/package.json apps/api/
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/email/package.json packages/email/
COPY packages/database/package.json packages/database/
RUN pnpm install --frozen-lockfile --filter "@alq/api..."
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY packages/email packages/email
COPY packages/database packages/database
COPY apps/api apps/api
RUN pnpm --filter @alq/database db:generate \
  && pnpm --filter @alq/shared build \
  && pnpm --filter @alq/email build \
  && pnpm --filter @alq/database build \
  && pnpm --filter @alq/api build
# Runtime bundle (production dependencies only) and the database tooling (Prisma CLI, tsx).
RUN pnpm --filter @alq/api deploy --prod /out/api \
  && pnpm --filter @alq/database deploy /out/db \
  && cp -r packages/database/prisma packages/database/scripts packages/database/src \
     packages/database/prisma.config.ts packages/database/tsconfig.json /out/db/ \
  && rm -f /out/db/src/*.spec.ts \
  && find /out/db/node_modules/.pnpm -type f -name 'schema-engine-*' | grep -q . \
  || { echo "Prisma schema engine missing in /out/db (needed by migrate deploy)"; exit 1; }

FROM base AS runtime
# CHECKPOINT_DISABLE: no Prisma CLI telemetry calls from the pre-deploy step.
ENV NODE_ENV=production PORT=4000 CHECKPOINT_DISABLE=1
WORKDIR /app
COPY --from=build /out/api/package.json ./package.json
COPY --from=build /out/api/node_modules ./node_modules
COPY --from=build /out/api/dist ./dist
COPY --from=build /out/db /opt/db
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
