#!/bin/sh
set -eu

# 输出运行时 Node 版本，便于快速确认镜像是否已包含官方安全更新。
echo "[entrypoint] node $(node -v) (minimum required: ${MIN_NODE_VERSION:-24.22.1})"

node scripts/apply-next-asset-prefix.mjs

exec "$@"
