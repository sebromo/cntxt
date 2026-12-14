# syntax=docker/dockerfile:1.7
FROM node:26-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/backend/package.json packages/backend/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  npm ci --workspace=@cntxt/api --include-workspace-root=false
COPY tsconfig.base.json ./
COPY apps/api/tsconfig.json apps/api/tsconfig.json
COPY apps/api/tsup.config.ts apps/api/tsup.config.ts
COPY apps/api/src apps/api/src
COPY packages/backend/src packages/backend/src
COPY packages/shared/src packages/shared/src
RUN NODE_ENV=production npm run build -w @cntxt/api
RUN npm prune --omit=dev

FROM node:26-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update \
  && apt-get install --yes --no-install-recommends --only-upgrade \
    libpam-modules=1.5.2-6+deb12u3 \
    libpam-modules-bin=1.5.2-6+deb12u3 \
    libpam-runtime=1.5.2-6+deb12u3 \
    libpam0g=1.5.2-6+deb12u3 \
    libzstd1=1.5.4+dfsg2-5+deb12u1 \
    zlib1g=1:1.2.13.dfsg-1+deb12u1 \
  && rm -rf /var/lib/apt/lists/*
RUN rm -rf /usr/local/lib/node_modules/npm \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx \
  && mkdir -p /var/lib/cntxt/branding /var/lib/cntxt/auth \
  && chown -R node:node /var/lib/cntxt
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]