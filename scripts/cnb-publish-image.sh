#!/bin/sh
# CNB 云原生构建：构建并推送多架构镜像到 CNB Docker 制品库。
#
# 由 .cnb.yml 调用；也可在已 docker login 的机器上本地复现：
#   IMAGE=docker.cnb.cool/herlper/rhex \
#   BASE_IMAGE_FALLBACK=docker.cnb.cool/herlper/rhex/node:24-bookworm-slim \
#   PNPM_REGISTRY=https://mirrors.cloud.tencent.com/npm/ \
#   APT_MIRROR=http://mirrors.cloud.tencent.com/debian \
#   sh scripts/cnb-publish-image.sh
#
# 与 GitHub Actions 的差异：
#   1. 缓存从 type=gha 换成 registry cache，落在同一个制品库的 buildcache 标签下；
#   2. 构建 amd64 与 arm64 双架构，GHCR 侧仍只出 amd64；
#   3. 基础镜像先探测 Docker Hub 可达性，失败时回退到 CNB 备份地址。

set -eu

log() { printf '[cnb-publish] %s\n' "$*"; }
die() { printf '[cnb-publish] 错误：%s\n' "$*" >&2; exit 1; }

[ -n "${IMAGE:-}" ] || die "IMAGE 未设置，应为 \${CNB_DOCKER_REGISTRY}/\${CNB_REPO_SLUG_LOWERCASE}"
[ -f package.json ] || die "未在仓库根目录执行"
[ -f Dockerfile ] || die "Dockerfile 不存在"
command -v docker >/dev/null 2>&1 || die "docker 不可用，请确认 .cnb.yml 中声明了 services: docker"
docker buildx version >/dev/null 2>&1 || die "docker buildx 不可用"

VERSION="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' package.json | head -n 1)"
[ -n "$VERSION" ] || die "无法从 package.json 读取 version"

COMMIT="${CNB_COMMIT:-$(git rev-parse HEAD)}"
COMMIT_SHORT="${CNB_COMMIT_SHORT:-$(printf '%s' "$COMMIT" | cut -c1-8)}"
PLATFORMS="${PLATFORMS:-linux/amd64,linux/arm64}"
PRIMARY_BASE="${NODE_IMAGE:-node:24-bookworm-slim}"
FALLBACK_BASE="${BASE_IMAGE_FALLBACK:-}"

# services: docker 已内置制品库登录，这里再显式登录一次，避免不同 runner 行为差异。
if [ -n "${CNB_TOKEN:-}" ] && [ -n "${CNB_DOCKER_REGISTRY:-}" ]; then
  printf '%s' "$CNB_TOKEN" | docker login "$CNB_DOCKER_REGISTRY" \
    -u "${CNB_TOKEN_USER_NAME:-cnb}" --password-stdin >/dev/null
fi

# 基础镜像：Docker Hub 优先，不可达时回退到制品库内的同名备份。
if docker buildx imagetools inspect "$PRIMARY_BASE" >/dev/null 2>&1; then
  BASE_IMAGE="$PRIMARY_BASE"
  log "基础镜像：$BASE_IMAGE"
elif [ -n "$FALLBACK_BASE" ] && docker buildx imagetools inspect "$FALLBACK_BASE" >/dev/null 2>&1; then
  BASE_IMAGE="$FALLBACK_BASE"
  log "基础镜像回退：$BASE_IMAGE"
else
  die "基础镜像不可达：$PRIMARY_BASE${FALLBACK_BASE:+ 与 $FALLBACK_BASE}"
fi

# 默认 builder 通常由 services: docker 提供；只有目标平台含 arm64 且它没有声明 arm64 时，
# 才自建 docker-container builder（否则会白白多等一次 builder 启动）。
BUILDER_NAME=""
NEEDS_ARM64="no"
case "$PLATFORMS" in
  *arm64*) NEEDS_ARM64="yes" ;;
esac

if [ "$NEEDS_ARM64" = "no" ]; then
  log "单架构构建，使用默认 buildx builder"
elif docker buildx inspect --bootstrap 2>/dev/null | grep -q 'linux/arm64'; then
  log "默认 buildx builder 已支持 arm64"
else
  log "默认 builder 不支持 arm64，创建 docker-container builder"
  BUILDER_NAME="rhex-builder"
  if docker buildx inspect "$BUILDER_NAME" >/dev/null 2>&1; then
    docker buildx use "$BUILDER_NAME"
  else
    docker buildx create --name "$BUILDER_NAME" --driver docker-container --use >/dev/null
  fi
  docker buildx inspect --bootstrap >/dev/null 2>&1 || die "buildx builder 初始化失败"
fi

log "平台：$PLATFORMS"
log "版本：$VERSION  提交：$COMMIT_SHORT"

set -- \
  --file Dockerfile \
  --platform "$PLATFORMS" \
  --push \
  --provenance=false \
  --sbom=false \
  --build-arg "NODE_IMAGE=$BASE_IMAGE" \
  --build-arg "NEXT_DEPLOYMENT_ID=$COMMIT" \
  --build-arg "NEXT_ASSET_PREFIX=${NEXT_ASSET_PREFIX:-https://rhex-runtime-asset-prefix.invalid}" \
  --tag "$IMAGE:$VERSION" \
  --tag "$IMAGE:latest" \
  --tag "$IMAGE:sha-$COMMIT_SHORT" \
  --cache-from "type=registry,ref=$IMAGE:buildcache" \
  --cache-to "type=registry,ref=$IMAGE:buildcache,mode=min,image-manifest=true,oci-mediatypes=true"

if [ -n "${PNPM_REGISTRY:-}" ]; then
  set -- "$@" --build-arg "PNPM_REGISTRY=$PNPM_REGISTRY"
fi

if [ -n "${APT_MIRROR:-}" ]; then
  set -- "$@" --build-arg "APT_MIRROR=$APT_MIRROR"
fi

if [ -n "$BUILDER_NAME" ]; then
  set -- --builder "$BUILDER_NAME" "$@"
fi

docker buildx build "$@" .

log "推送完成：$IMAGE:$VERSION、latest、sha-$COMMIT_SHORT"
