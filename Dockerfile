# syntax=docker/dockerfile:1

# The node.js version is supplied as a build arg (resolved by `pnpm/setup` from `devEngines.runtime`
# in `package.json` in CI), so the image runs the same version as CI.
ARG NODE_VERSION

# base
# -------------------------------------------------------------------------------------------------

FROM node:${NODE_VERSION:?required}-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
ENV CI=true
# pnpm may run dependency verification before package scripts, which can fail in
# turbo-pruned Docker workspaces.
# @see {@link https://github.com/pnpm/pnpm/issues/11865}
ENV pnpm_config_verify_deps_before_run=false
# Node.js 26 deprecates corepack, so we fetch the standalone pnpm binary directly. The version is
# supplied as a build arg (resolved by `pnpm/setup` from `devEngines.packageManager` in `package.json`
# in CI), so it matches the version pinned in the repo.
ARG PNPM_VERSION
ARG TARGETARCH
RUN set -eu; \
    test -n "${PNPM_VERSION}" || { echo "PNPM_VERSION build arg is required." >&2; exit 1; }; \
    case "${TARGETARCH}" in \
      amd64) arch="x64" ;; \
      arm64) arch="arm64" ;; \
      *) echo "Unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    mkdir -p /opt/pnpm; \
    wget -qO- "https://github.com/pnpm/pnpm/releases/download/v${PNPM_VERSION}/pnpm-linux-${arch}-musl.tar.gz" \
      | tar -xz -C /opt/pnpm; \
    ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm; \
    pnpm --version
# `turbo prune` runs before `pnpm install`, so it needs a turbo binary available up front. The version
# is supplied as a build arg (resolved from the lockfile in CI) instead of installing the floating
# latest, so prune is reproducible and matches the repo turbo used via `pnpm exec turbo` in the build
# stages.
ARG TURBO_VERSION
RUN pnpm add --global "turbo@${TURBO_VERSION}"

# source
# -------------------------------------------------------------------------------------------------

FROM base AS source
WORKDIR /app
COPY . .

# =================================================================================================
# migrate
# =================================================================================================

# prune
# -------------------------------------------------------------------------------------------------

FROM source AS migrate-prune
RUN turbo prune @dariah-eric/database --docker

# install
# -------------------------------------------------------------------------------------------------

FROM base AS migrate-install
WORKDIR /app
COPY --from=migrate-prune /app/out/json/ .
COPY --from=migrate-prune /app/patches/ ./patches/
COPY --from=migrate-prune /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile --no-runtime

# build
# -------------------------------------------------------------------------------------------------

FROM migrate-install AS migrate-build
COPY --from=migrate-prune /app/out/full/ .
RUN --mount=type=secret,id=TURBO_TEAM,env=TURBO_TEAM \
    --mount=type=secret,id=TURBO_TOKEN,env=TURBO_TOKEN \
    pnpm exec turbo run build --filter=@dariah-eric/database^...
# We don't set `injectWorkspacePackages` directly in `pnpm-workspace.yaml` because it currently
# produces lots of peer dependency warnings.
RUN pnpm deploy --filter @dariah-eric/database --config.inject-workspace-packages=true --no-runtime /out

# serve
# -------------------------------------------------------------------------------------------------

FROM base AS migrate
USER node
WORKDIR /app
COPY --chown=node:node --from=migrate-build /out/ .
CMD ["pnpm", "run", "db:migrations:apply"]

# prune
# -------------------------------------------------------------------------------------------------
FROM source AS seed-prune
RUN turbo prune @dariah-eric/seed --docker

# install
# -------------------------------------------------------------------------------------------------
FROM base AS seed-install
WORKDIR /app
COPY --from=seed-prune /app/out/json/ .
COPY --from=seed-prune /app/patches/ ./patches/
COPY --from=seed-prune /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile --no-runtime

# build
# -------------------------------------------------------------------------------------------------
FROM seed-install AS seed-build
COPY --from=seed-prune /app/out/full/ .
RUN --mount=type=secret,id=TURBO_TEAM,env=TURBO_TEAM \
    --mount=type=secret,id=TURBO_TOKEN,env=TURBO_TOKEN \
    pnpm exec turbo run build --filter=@dariah-eric/seed^...
RUN pnpm deploy --filter @dariah-eric/seed --config.inject-workspace-packages=true --no-runtime /out

# serve
# -------------------------------------------------------------------------------------------------
FROM base AS seed
USER node
WORKDIR /app
COPY --chown=node:node --from=seed-build /out/ .
CMD ["pnpm", "run", "data:seed:cms"]

# =================================================================================================
# api
# =================================================================================================

# prune
# -------------------------------------------------------------------------------------------------

FROM source AS api-prune
RUN turbo prune @dariah-eric/api --docker

# install
# -------------------------------------------------------------------------------------------------

FROM base AS api-install
WORKDIR /app
COPY --from=api-prune /app/out/json/ .
COPY --from=api-prune /app/patches/ ./patches/
COPY --from=api-prune /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile --no-runtime

# build
# -------------------------------------------------------------------------------------------------

FROM api-install AS api-build
COPY --from=api-prune /app/out/full/ .
RUN --mount=type=secret,id=TURBO_TEAM,env=TURBO_TEAM \
    --mount=type=secret,id=TURBO_TOKEN,env=TURBO_TOKEN \
    pnpm exec turbo run build --filter=@dariah-eric/api
# We don't set `injectWorkspacePackages` directly in `pnpm-workspace.yaml` because it currently
# produces lots of peer dependency warnings.
RUN pnpm deploy --filter @dariah-eric/api --config.inject-workspace-packages=true --no-runtime --prod /out

# serve
# -------------------------------------------------------------------------------------------------

FROM base AS api
USER node
WORKDIR /app
COPY --chown=node:node --from=api-build /out/node_modules/ /app/node_modules/
COPY --chown=node:node --from=api-build /out/public/ /app/public/
COPY --chown=node:node --from=api-build /out/dist/ /app/dist/
ENV NODE_ENV=production
EXPOSE 3000
CMD [ "node", "./dist/index.mjs" ]

# =================================================================================================
# app
# =================================================================================================

# prune
# -------------------------------------------------------------------------------------------------

FROM source AS app-prune
RUN turbo prune @dariah-eric/knowledge-base --docker

# install
# -------------------------------------------------------------------------------------------------

FROM base AS app-install
WORKDIR /app
COPY --from=app-prune /app/out/json/ .
COPY --from=app-prune /app/patches/ ./patches/
COPY --from=app-prune /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile --no-runtime

# build
# -------------------------------------------------------------------------------------------------

FROM app-install AS app-build
ARG BUILD_MODE=standalone
ARG NEXT_PUBLIC_APP_BASE_URL
ARG NEXT_PUBLIC_APP_BOTS
ARG NEXT_PUBLIC_APP_GOOGLE_SITE_VERIFICATION
ARG NEXT_PUBLIC_APP_IMPRINT_CUSTOM_CONFIG
ARG NEXT_PUBLIC_APP_IMPRINT_SERVICE_BASE_URL
ARG NEXT_PUBLIC_APP_MATOMO_BASE_URL
ARG NEXT_PUBLIC_APP_SERVICE_ID
ARG NEXT_PUBLIC_TYPESENSE_RESOURCE_COLLECTION_NAME
ARG NEXT_PUBLIC_TYPESENSE_WEBSITE_COLLECTION_NAME
ARG NEXT_PUBLIC_TYPESENSE_HOST
ARG NEXT_PUBLIC_TYPESENSE_PORT
ARG NEXT_PUBLIC_TYPESENSE_PROTOCOL
ARG NEXT_PUBLIC_TYPESENSE_SEARCH_API_KEY
COPY --from=app-prune /app/out/full/ .
RUN --mount=type=secret,id=API_ACCESS_TOKEN,env=API_ACCESS_TOKEN \
    --mount=type=secret,id=AUTH_ENCRYPTION_KEY,env=AUTH_ENCRYPTION_KEY \
    --mount=type=secret,id=AUTH_SIGN_UP,env=AUTH_SIGN_UP \
    --mount=type=secret,id=BACKGROUND_JOBS_API_SECRET,env=BACKGROUND_JOBS_API_SECRET \
    --mount=type=secret,id=DATABASE_HOST,env=DATABASE_HOST \
    --mount=type=secret,id=DATABASE_NAME,env=DATABASE_NAME \
    --mount=type=secret,id=DATABASE_PASSWORD,env=DATABASE_PASSWORD \
    --mount=type=secret,id=DATABASE_PORT,env=DATABASE_PORT \
    --mount=type=secret,id=DATABASE_USER,env=DATABASE_USER \
    --mount=type=secret,id=EMAIL_ADDRESS,env=EMAIL_ADDRESS \
    --mount=type=secret,id=EMAIL_SMTP_PORT,env=EMAIL_SMTP_PORT \
    --mount=type=secret,id=EMAIL_SMTP_SERVER,env=EMAIL_SMTP_SERVER \
    --mount=type=secret,id=IMGPROXY_BASE_URL,env=IMGPROXY_BASE_URL \
    --mount=type=secret,id=IMGPROXY_KEY,env=IMGPROXY_KEY \
    --mount=type=secret,id=IMGPROXY_PORT,env=IMGPROXY_PORT \
    --mount=type=secret,id=IMGPROXY_SALT,env=IMGPROXY_SALT \
    --mount=type=secret,id=NEXT_SERVER_ACTIONS_ENCRYPTION_KEY,env=NEXT_SERVER_ACTIONS_ENCRYPTION_KEY \
    --mount=type=secret,id=REVALIDATION_WEBHOOK_SECRET,env=REVALIDATION_WEBHOOK_SECRET \
    --mount=type=secret,id=REVALIDATION_WEBHOOK_URL,env=REVALIDATION_WEBHOOK_URL \
    --mount=type=secret,id=S3_ACCESS_KEY,env=S3_ACCESS_KEY \
    --mount=type=secret,id=S3_BUCKET_NAME,env=S3_BUCKET_NAME \
    --mount=type=secret,id=S3_HOST,env=S3_HOST \
    --mount=type=secret,id=S3_PORT,env=S3_PORT \
    --mount=type=secret,id=S3_PROTOCOL,env=S3_PROTOCOL \
    --mount=type=secret,id=S3_SECRET_KEY,env=S3_SECRET_KEY \
    --mount=type=secret,id=SSHOC_MARKETPLACE_API_BASE_URL,env=SSHOC_MARKETPLACE_API_BASE_URL \
    --mount=type=secret,id=SSHOC_MARKETPLACE_BASE_URL,env=SSHOC_MARKETPLACE_BASE_URL \
    --mount=type=secret,id=TYPESENSE_ADMIN_API_KEY,env=TYPESENSE_ADMIN_API_KEY \
    --mount=type=secret,id=TURBO_TEAM,env=TURBO_TEAM \
    --mount=type=secret,id=TURBO_TOKEN,env=TURBO_TOKEN \
    --mount=type=secret,id=ZOTERO_API_KEY,env=ZOTERO_API_KEY \
    --mount=type=secret,id=ZOTERO_API_BASE_URL,env=ZOTERO_API_BASE_URL \
    pnpm exec turbo run build --filter=@dariah-eric/knowledge-base

# serve
# -------------------------------------------------------------------------------------------------

FROM base AS app
USER node
WORKDIR /app
# `.next/standalone` is self-contained (includes its own `node_modules`)
COPY --chown=node:node --from=app-build /app/apps/knowledge-base/.next/standalone/ /app/
COPY --chown=node:node --from=app-build /app/apps/knowledge-base/.next/static/ /app/apps/knowledge-base/.next/static/
COPY --chown=node:node --from=app-build /app/apps/knowledge-base/public/ /app/apps/knowledge-base/public/
ENV NODE_ENV=production
EXPOSE 3000
CMD [ "node", "./apps/knowledge-base/server.js" ]
