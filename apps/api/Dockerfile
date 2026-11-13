# Production image for @atlas/api (CRM-101). Multi-stage: pruned prod deps via
# `pnpm deploy`, NestJS build, then a minimal non-root runtime with a healthcheck.
# Build from the repo root: `docker build -f apps/api/Dockerfile .`

FROM node:24-alpine AS pruner
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate
WORKDIR /repo
# Full source (minus .dockerignore) so `pnpm deploy` can pack workspace deps.
COPY . .
# Materialize a self-contained production dir (workspace links resolved, dev deps dropped).
# `--legacy`: pre-v10 deploy layout (self-contained node_modules), the inject default
# would rewrite workspace links instead.
RUN pnpm --filter @atlas/api deploy --prod --legacy /prod/api

FROM node:24-alpine AS builder
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate
WORKDIR /repo
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc* ./
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm --filter @atlas/api exec nest build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=pruner /prod/api/node_modules ./node_modules
COPY --from=builder /repo/apps/api/dist ./dist
COPY --from=builder /repo/apps/api/package.json ./package.json
RUN addgroup -S nodejs && adduser -S nodejs -G nodejs \
  && chown -R nodejs:nodejs /app
USER nodejs
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${API_PORT:-4000}/health/live | grep -q '"status":"ok"'
CMD ["node", "dist/main.js"]
