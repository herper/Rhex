import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"

const target = (process.env.TARGET ?? "ghcr").toLowerCase()
const eventName = process.env.GITHUB_EVENT_NAME ?? ""
const before = process.env.BEFORE_SHA ?? ""
const after = process.env.AFTER_SHA ?? ""

// 这些文件即使变化，也不代表镜像运行时发生变化。
const documentationAndToolingPatterns = [
  /^AGENTS\.md$/i,
  /^CHANGELOG\.md$/i,
  /^README\.md$/i,
  /\.md$/i,
  /\.mdx$/i,
  /^docs\//i,
  /^\.github\//i,
  /^\.gitignore$/i,
  /^Myplan\//i,
  /^MyPlan\//i,
  /^\.workbuddy\//i,
  /^scripts\/should-publish-image\.mjs$/i,
]

// 这些变化会影响镜像内容、依赖安装或构建流程。
const buildRelevantPatterns = [
  /^\.dockerignore$/i,
  /^\.npmrc$/i,
  /^components\.json$/i,
  /^Dockerfile$/i,
  /^next-env\.d\.ts$/i,
  /^next\.config\.mjs$/i,
  /^package\.json$/i,
  /^pnpm-lock\.yaml$/i,
  /^postcss\.config\.js$/i,
  /^prisma\.config\.ts$/i,
  /^prisma\//i,
  /^public\//i,
  /^scripts\//i,
  /^src\//i,
  /^tsconfig\.json$/i,
  /^write-guard\.config\.ts$/i,
]

// CNB 构建链路专用文件：应触发 CNB 构建，但不触发 GHCR 构建。
const cnbOnlyPatterns = [
  /^\.cnb\.yml$/i,
  /^scripts\/cnb-publish-image\.sh$/i,
]

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" })
}

function matchesAny(filePath, patterns) {
  return patterns.some((pattern) => pattern.test(filePath))
}

function isZeroSha(value) {
  return /^0+$/.test(value)
}

function getChangedFiles() {
  if (!before || !after || isZeroSha(before)) {
    return null
  }

  try {
    return git(["diff", "--name-only", "-z", before, after, "--"])
      .split("\0")
      .filter(Boolean)
  } catch {
    return null
  }
}

function isPackageOnlyVersionChange() {
  try {
    const beforePackage = JSON.parse(git(["show", `${before}:package.json`]))
    const afterPackage = JSON.parse(git(["show", `${after}:package.json`]))

    delete beforePackage.version
    delete afterPackage.version

    return JSON.stringify(beforePackage) === JSON.stringify(afterPackage)
  } catch {
    return false
  }
}

function shouldPublishImage() {
  // 手动触发和定时重建都视为明确要求构建。
  if (eventName !== "push") {
    return true
  }

  const changedFiles = getChangedFiles()

  // 无法可靠比较提交时，保守执行构建。
  if (changedFiles === null) {
    return true
  }

  for (const filePath of changedFiles) {
    if (matchesAny(filePath, documentationAndToolingPatterns)) {
      continue
    }

    if (filePath === "package.json") {
      if (!isPackageOnlyVersionChange()) {
        return true
      }
      continue
    }

    if (target === "cnb" && matchesAny(filePath, cnbOnlyPatterns)) {
      return true
    }

    if (target === "ghcr" && matchesAny(filePath, cnbOnlyPatterns)) {
      continue
    }

    if (matchesAny(filePath, buildRelevantPatterns)) {
      return true
    }
  }

  return false
}

const shouldBuild = shouldPublishImage()
const output = `should_build=${shouldBuild ? "true" : "false"}\n`

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, output)
}

process.stdout.write(output)
