# syntax=docker/dockerfile:1.7
# The web app as a container, for the local Kubernetes cluster (see deploy/k8s).
# Plain `next start`: no change to next.config.ts, so the Vercel build is untouched.
# The full node_modules stay in the image: next.config.ts is TypeScript and Next
# needs the dev dependency that loads it.

# The lockfile that is kept current is pnpm-lock.yaml (format 9, so pnpm 9). The
# package.json pin to pnpm 8 is not enforced here; package-lock.json is stale and
# not used.
FROM node:22-bookworm-slim AS base
ENV npm_config_package_manager_strict=false \
    NEXT_TELEMETRY_DISABLED=1
RUN npm i -g pnpm@9
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `next build` loads src/db/client.ts, which refuses to load without DATABASE_URL, but
# connects to nothing. A placeholder for this one command only; the real value comes
# from the Secret at run time and this layer is not in the final image.
RUN DATABASE_URL=postgres://build:build@localhost:5432/build pnpm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
