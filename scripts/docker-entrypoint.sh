#!/bin/sh
set -eu

# 运行时目录在镜像内已创建并授权给 node，
# 但 bind mount 的宿主机目录通常由 Docker 以 root 创建，需要在降权前修正属主。
ensure_runtime_dirs() {
  mkdir -p /app/uploads /app/addons /app/.runtime

  for directory in /app/uploads /app/addons /app/.runtime; do
    # 只在属主不是 node 时递归修正，避免每次启动都遍历大量上传文件。
    if [ "$(stat -c '%U' "$directory" 2>/dev/null || echo unknown)" != "node" ]; then
      chown -R node:node "$directory" 2>/dev/null \
        || echo "[entrypoint] WARN: 无法修改 $directory 属主，上传或插件写入可能失败；请参考 README 手动授权"
    fi
  done
}

if [ "$(id -u)" = "0" ]; then
  ensure_runtime_dirs

  # 以 node 身份重新执行入口脚本，后续命令和最终 CMD 都是非特权进程。
  # HOME 需要显式指向 node 用户家目录，避免 pnpm 尝试写入 /root。
  export HOME=/home/node
  exec gosu node "$0" "$@"
fi

# 输出运行时 Node 版本，便于快速确认镜像是否已包含官方安全更新。
echo "[entrypoint] node $(node -v) (minimum required: ${MIN_NODE_VERSION:-24.22.1})"

node scripts/apply-next-asset-prefix.mjs

exec "$@"
