import { mkdirSync } from "node:fs"
import { resolve } from "node:path"

export const RUNTIME_TEMP_DIRECTORY_NAME = ".runtime"

/**
 * 生产镜像以非 root 用户运行，项目根目录 /app 不可写。
 * 临时 Prisma 配置和临时脚本必须放在 Dockerfile 预创建并授权给 node 用户的目录中；
 * 同时该目录位于 /app 下，Prisma / tsx 才能正常解析 node_modules 和相对导入。
 */
export function getRuntimeTempDirectory() {
  const directory = resolve(process.cwd(), RUNTIME_TEMP_DIRECTORY_NAME)
  mkdirSync(directory, { recursive: true })
  return directory
}
