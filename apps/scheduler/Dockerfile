FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/scheduler/package.json ./apps/scheduler/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/messaging/package.json ./packages/messaging/package.json
COPY packages/observability/package.json ./packages/observability/package.json

RUN pnpm install --frozen-lockfile --prod

COPY packages ./packages
COPY apps/scheduler ./apps/scheduler

ENV NODE_ENV=production
USER node
CMD ["node", "apps/scheduler/src/main.js"]
