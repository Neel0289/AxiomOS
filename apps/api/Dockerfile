FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY packages/cache/package.json ./packages/cache/package.json
COPY packages/messaging/package.json ./packages/messaging/package.json
COPY packages/observability/package.json ./packages/observability/package.json
COPY packages/security/package.json ./packages/security/package.json
COPY packages/storage/package.json ./packages/storage/package.json

RUN pnpm install --frozen-lockfile --prod

COPY packages ./packages
COPY apps/api ./apps/api

ENV NODE_ENV=production
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/src/main.js"]
