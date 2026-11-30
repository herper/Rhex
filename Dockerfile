ARG NEXT_ASSET_PREFIX="https://rhex-runtime-asset-prefix.invalid"
ARG NEXT_DEPLOYMENT_ID
ARG NODE_IMAGE=node:24-bookworm-slim
ARG MIN_NODE_VERSION=24.22.3

FROM ${NODE_IMAGE} AS base

ARG MIN_NODE_VERSION
ARG APT_MIRROR
ARG PNPM_REGISTRY

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NEXT_TELEMETRY_DISABLED=1
ENV MIN_NODE_VERSION=${MIN_NODE_VERSION}

# 基础镜像使用浮动 tag（node:24-bookworm-slim）以自动跟随官方安全更新，
# 这里只做「安全下限」校验：一旦解析到的 Node 低于下限就直接中断构建，
# 避免静默产出存在已知高危漏洞（2026-10 安全公告）的镜像。
RUN node -e "const v=process.versions.node.split('.').map(Number);const m=(process.env.MIN_NODE_VERSION||'').split('.').map(Number);const ok=v[0]>m[0]||(v[0]===m[0]&&(v[1]>m[1]||(v[1]===m[1]&&v[2]>=m[2])));if(!ok){console.error('[node-version-check] Node 版本过低: '+process.versions.node+'，要求 >= '+process.env.MIN_NODE_VERSION);process.exit(1)}console.log('[node-version-check] OK: '+process.versions.node+' >= '+process.env.MIN_NODE_VERSION)"

RUN corepack enable \
  && if [ -n "${PNPM_REGISTRY}" ]; then \
    npm config set registry "${PNPM_REGISTRY}" \
    && export COREPACK_NPM_REGISTRY="${PNPM_REGISTRY}"; \
  fi \
  && corepack prepare pnpm@10.33.4 --activate \
  && if [ -n "${APT_MIRROR}" ]; then \
    sed -i "s|http://deb.debian.org/debian|${APT_MIRROR}|g; s|http://deb.debian.org/debian-security|${APT_MIRROR}-security|g" /etc/apt/sources.list.d/debian.sources; \
  fi \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl gosu \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

FROM base AS builder

ARG NEXT_ASSET_PREFIX
ARG NEXT_DEPLOYMENT_ID
ARG PNPM_REGISTRY
ENV NEXT_ASSET_PREFIX=${NEXT_ASSET_PREFIX}
ENV NEXT_DEPLOYMENT_ID=${NEXT_DEPLOYMENT_ID}

RUN mkdir -p addons

COPY package.json pnpm-lock.yaml .npmrc ./
COPY prisma ./prisma

RUN --mount=type=cache,id=rhex-pnpm-store,target=/pnpm/store \
  pnpm config set store-dir /pnpm/store \
  && if [ -n "${PNPM_REGISTRY}" ]; then pnpm config set registry "${PNPM_REGISTRY}"; fi \
  && pnpm install --frozen-lockfile

COPY . .

RUN pnpm run prisma:generate \
  && pnpm run build \
  && pnpm run verify:docker-build \
  && sh -n ./scripts/docker-entrypoint.sh \
  && rm -rf .next/cache .next/dev

RUN ARCH=$(dpkg --print-architecture) \
  && echo "[cleanup] Architecture: $ARCH" \
  && find node_modules -type d \( \
    -name "linux-x64" -o -name "linux-arm64" -o \
    -name "darwin-x64" -o -name "darwin-arm64" -o \
    -name "win32-x64" -o -name "win32-arm64" \
  \) 2>/dev/null | while read dir; do \
    case "$ARCH" in \
      amd64) echo "$dir" | grep -q "linux-x64" || { echo "[cleanup] Removing $dir"; rm -rf "$dir"; } ;; \
      arm64) echo "$dir" | grep -q "linux-arm64" || { echo "[cleanup] Removing $dir"; rm -rf "$dir"; } ;; \
    esac; \
  done \
  && find node_modules -maxdepth 5 -type d -name "@napi-rs" -path "*/node_modules/@napi-rs" 2>/dev/null | while read napi_dir; do \
    find "$napi_dir" -maxdepth 1 -type d \( \
      -name "canvas-linux-x64*" -o -name "canvas-linux-arm64*" -o \
      -name "canvas-darwin*" -o -name "canvas-win32*" \
    \) 2>/dev/null | while read pkg_dir; do \
      case "$ARCH" in \
        amd64) echo "$pkg_dir" | grep -q "linux-x64" || { echo "[cleanup] Removing $pkg_dir"; rm -rf "$pkg_dir"; } ;; \
        arm64) echo "$pkg_dir" | grep -q "linux-arm64" || { echo "[cleanup] Removing $pkg_dir"; rm -rf "$pkg_dir"; } ;; \
      esac; \
    done; \
  done

RUN find node_modules -type f \( \
    -name "README*" -o -name "CHANGELOG*" -o -name "LICENSE*" -o \
    -name "*.md" -o -name "*.test.*" -o -name "*.spec.*" -o \
    -name "*.map" -o -name ".npmignore" \
  \) -delete 2>/dev/null; \
  find node_modules -type d \( \
    -name "test" -o -name "tests" -o -name "__tests__" -o \
    -name "docs" -o -name "example" -o -name "examples" \
  \) -exec rm -rf {} + 2>/dev/null; \
  true

FROM base AS runner

ARG NEXT_DEPLOYMENT_ID

ENV NODE_ENV=production
ENV NEXT_DEPLOYMENT_ID=${NEXT_DEPLOYMENT_ID}

WORKDIR /app

LABEL org.opencontainers.image.source="https://github.com/herper/Rhex"

RUN mkdir -p uploads addons src/generated/prisma .runtime

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/addons ./addons
COPY --from=builder /app/package.json ./package.json
# Prisma 7 的 db pull / db push 会读取该配置中的 datasource.url，setup 容器必须带上它。
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/next.config.mjs ./next.config.mjs
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/public ./public
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src ./src
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/write-guard.config.ts ./write-guard.config.ts

RUN chmod +x ./scripts/docker-entrypoint.sh \
  && chown -R node:node /app/.next /app/uploads /app/addons /app/.runtime /app/src/generated/prisma

# 容器以 root 启动，入口脚本只负责修正 bind mount 目录属主，
# 随后立即 gosu 降权到 node 运行应用，避免挂载目录属主不一致导致 EACCES。
EXPOSE 3000

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
CMD ["pnpm", "run", "start"]
