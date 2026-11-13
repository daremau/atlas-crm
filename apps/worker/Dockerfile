# Production image for @atlas/worker (CRM-102). Same standards as the API image
# (multi-stage, pnpm deploy prune, non-root user) minus EXPOSE/HEALTHCHECK: the
# worker has no HTTP surface — liveness is the process itself plus the heartbeat
# logs (`worker heartbeat`), so a probe would only duplicate that signal.
# Build from the repo root: `docker build -f apps/worker/Dockerfile .`

FROM node:24-alpine AS pruner
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate
WORKDIR /repo
# Full source (minus .dockerignore) so `pnpm deploy` can pack workspace deps.
COPY . .
# Materialize a self-contained production dir (workspace links resolved, dev deps dropped).
# `--legacy`: pre-v10 deploy layout (self-contained node_modules), the inject default
# would rewrite workspace links instead.
RUN pnpm --filter @atlas/worker deploy --prod --legacy /prod/worker

FROM node:24-alpine AS builder
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm --filter @atlas/worker exec tsc -p tsconfig.build.json

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=pruner /prod/worker/node_modules ./node_modules
COPY --from=builder /repo/apps/worker/dist ./dist
COPY --from=builder /repo/apps/worker/package.json ./package.json
RUN addgroup -S nodejs && adduser -S nodejs -G nodejs \
  && chown -R nodejs:nodejs /app
USER nodejs
CMD ["node", "dist/main.js"]
