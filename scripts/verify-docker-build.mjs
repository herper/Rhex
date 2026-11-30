import { existsSync, readFileSync, readdirSync, statSync } from "fs"
import path from "path"

const projectRoot = process.cwd()

const requiredSourceRoutes = [
  "src/app/uploads/[...path]/route.ts",
]

const requiredRunnerFiles = [
  "prisma.config.ts",
]

// runner 以 node 用户运行，这些目录必须在镜像内建成并 chown 给 node，
// 否则 setup（Prisma 临时配置）和上传/插件写入会报 EACCES。
const requiredRunnerCreatedPaths = [
  ".runtime",
  "uploads",
  "addons",
  "src/generated/prisma",
]

const requiredRunnerWritablePaths = [
  ".next",
  ".runtime",
  "uploads",
  "addons",
  "src/generated/prisma",
]

const forbiddenDockerIgnorePatterns = new Set([
  "uploads/**",
  "public/uploads/**",
  "addons/**",
])

function fail(message, details = []) {
  console.error(`\n[docker-build-verify] ${message}`)

  for (const detail of details) {
    console.error(`  - ${detail}`)
  }

  process.exit(1)
}

function readTextFile(relativePath) {
  return readFileSync(path.join(projectRoot, relativePath), "utf8")
}

function assertSourceRoutesExist() {
  const missingRoutes = requiredSourceRoutes.filter((relativePath) => !existsSync(path.join(projectRoot, relativePath)))

  if (missingRoutes.length > 0) {
    fail("required source route is missing before Docker build", missingRoutes)
  }
}

function assertDockerIgnoreDoesNotHideAppRoutes() {
  const dockerIgnorePath = path.join(projectRoot, ".dockerignore")

  if (!existsSync(dockerIgnorePath)) {
    return
  }

  const badPatterns = readTextFile(".dockerignore")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .filter((line) => forbiddenDockerIgnorePatterns.has(line))

  if (badPatterns.length > 0) {
    fail(".dockerignore contains patterns that can hide app routes during Docker build", [
      ...badPatterns.map((pattern) => `${pattern} can also match nested routes such as src/app/uploads`),
      "Use anchored patterns like /uploads/** only if persisted runtime data must be excluded.",
    ])
  }
}

function assertRunnerCopiesRequiredFiles() {
  const dockerfile = readTextFile("Dockerfile")
  const missingCopies = requiredRunnerFiles.filter(
    (relativePath) => !dockerfile.includes(`COPY --from=builder /app/${relativePath} ./${relativePath}`),
  )

  if (missingCopies.length > 0) {
    fail("Dockerfile runner stage is missing required runtime files", [
      ...missingCopies.map((relativePath) => `Missing: COPY --from=builder /app/${relativePath} ./${relativePath}`),
      "Prisma 7 commands such as db pull / db push read prisma.config.ts for datasource.url.",
    ])
  }
}

function readRunnerStage() {
  const dockerfile = readTextFile("Dockerfile")
  const runnerStartIndex = dockerfile.indexOf("FROM base AS runner")

  if (runnerStartIndex === -1) {
    fail("Dockerfile runner stage was not found", [
      "Expected a line such as: FROM base AS runner",
    ])
  }

  // 把 RUN 的续行折叠成一行，避免换行影响命令检测。
  return dockerfile.slice(runnerStartIndex).replace(/\\\r?\n\s*/g, " ")
}

function assertRunnerWritablePaths() {
  const runnerStage = readRunnerStage()
  const mkdirCommands = runnerStage.split(/\r?\n/).filter((line) => line.trim().startsWith("RUN mkdir -p"))
  const chownCommands = runnerStage.split(/\r?\n/).filter((line) => /\bchown\b[^\n]*\bnode:node\b/.test(line))

  const missingCreatedPaths = requiredRunnerCreatedPaths.filter(
    (relativePath) => !mkdirCommands.some((command) => command.includes(` ${relativePath}`)),
  )
  const missingWritablePaths = requiredRunnerWritablePaths.filter(
    (relativePath) => !chownCommands.some((command) => command.includes(`/app/${relativePath}`)),
  )

  if (missingCreatedPaths.length > 0 || missingWritablePaths.length > 0) {
    fail("Dockerfile runner stage does not prepare writable runtime directories", [
      ...missingCreatedPaths.map((relativePath) => `Missing mkdir -p entry: ${relativePath}`),
      ...missingWritablePaths.map((relativePath) => `Missing chown node:node entry: /app/${relativePath}`),
      "The image runs as the non-root node user; runtime scripts must write to directories owned by node.",
    ])
  }
}

function assertRunnerDropsPrivileges() {
  const dockerfile = readTextFile("Dockerfile")
  const entrypoint = readTextFile("scripts/docker-entrypoint.sh")
  const problems = []

  if (!/apt-get install[^\n]*\bgosu\b/.test(dockerfile)) {
    problems.push("Dockerfile must install gosu so the entrypoint can drop privileges")
  }

  if (!/exec\s+gosu\s+node\b/.test(entrypoint)) {
    problems.push("scripts/docker-entrypoint.sh must drop to node with `exec gosu node`")
  }

  if (/^\s*USER\s+node\s*$/m.test(dockerfile)) {
    problems.push("Dockerfile must not set USER node; the entrypoint needs root to fix bind-mount ownership")
  }

  if (problems.length > 0) {
    fail("Docker runner privilege handling is incomplete", problems)
  }
}

function walkFiles(rootDirectory) {
  const files = []
  const stack = [rootDirectory]

  while (stack.length > 0) {
    const currentDirectory = stack.pop()

    for (const entry of readdirSync(currentDirectory)) {
      const entryPath = path.join(currentDirectory, entry)
      const entryStat = statSync(entryPath)

      if (entryStat.isDirectory()) {
        stack.push(entryPath)
        continue
      }

      files.push(entryPath)
    }
  }

  return files
}

function assertNextBuildContainsUploadRoute() {
  const nextServerAppPath = path.join(projectRoot, ".next/server/app")

  if (!existsSync(nextServerAppPath)) {
    fail("Next.js build output is missing; run this check after `next build`", [
      ".next/server/app was not found",
    ])
  }

  const manifestCandidates = [
    ".next/server/app-paths-manifest.json",
    ".next/server/middleware-manifest.json",
  ]

  const manifestHasUploadRoute = manifestCandidates.some((relativePath) => {
    const absolutePath = path.join(projectRoot, relativePath)
    return existsSync(absolutePath) && readFileSync(absolutePath, "utf8").includes("uploads/[...path]/route")
  })

  const fileHasUploadRoute = walkFiles(nextServerAppPath).some((filePath) => {
    const normalizedPath = filePath.split(path.sep).join("/")
    return normalizedPath.includes("/uploads/[...path]/") && /\/route\.(js|mjs)$/.test(normalizedPath)
  })

  if (!manifestHasUploadRoute && !fileHasUploadRoute) {
    fail("Next.js build output does not contain the /uploads/[...path] file route", [
      "This usually means Docker ignored src/app/uploads during build.",
      "If this image is deployed, CDN image URLs under /uploads/* will return a Next.js HTML 404 page.",
      "Check .dockerignore and rebuild the image from a source tree that includes src/app/uploads/[...path]/route.ts.",
    ])
  }
}

assertSourceRoutesExist()
assertDockerIgnoreDoesNotHideAppRoutes()
assertRunnerCopiesRequiredFiles()
assertRunnerWritablePaths()
assertRunnerDropsPrivileges()
assertNextBuildContainsUploadRoute()

console.log("[docker-build-verify] OK: /uploads/[...path] route is present and runner writable paths are prepared.")
