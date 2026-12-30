FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY packages/messaging/package.json ./packages/messaging/package.json
COPY packages/observability/package.json ./packages/observability/package.json

RUN pnpm install --frozen-lockfile --prod

COPY packages ./packages
COPY apps/worker ./apps/worker

ENV NODE_ENV=production
USER node
CMD ["node", "apps/worker/src/main.js"]
