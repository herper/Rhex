import path from "path"

const UPLOAD_PATH_FALLBACK = "uploads"
const UPLOAD_ROUTE_BASE_PATH = "/uploads"
const LEGACY_PUBLIC_UPLOAD_PATH = "public/uploads"
const DEFAULT_UPLOAD_ROOT = path.join(process.cwd(), "uploads")
const DEFAULT_LEGACY_PUBLIC_UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads")

function hasUnsafeUploadPathSegments(value: string) {
  return value
    .split("/")
    .some((segment) => segment === "." || segment === "..")
}

function normalizeUploadPathValue(value?: string | null, fallback = UPLOAD_PATH_FALLBACK) {
  const trimmedValue = value?.trim().replace(/\\/g, "/") ?? ""
  if (!trimmedValue) {
    return fallback
  }

  const normalizedValue = trimmedValue
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/{2,}/g, "/")

  if (!normalizedValue) {
    return fallback
  }

  if (hasUnsafeUploadPathSegments(normalizedValue)) {
    throw new Error("本地上传目录不允许包含 . 或 .. 路径段")
  }

  return normalizedValue
}

/**
 * 历史上传配置可能写成 public/uploads，该目录既不在持久化挂载卷内，
 * 也不能被非 root 容器写入。这里统一归一化到 uploads 根目录，
 * 读取历史文件时再由 resolveLegacyPublicUploadStoragePath 回退。
 */
export function normalizeUploadLocalPath(value?: string | null, fallback = UPLOAD_PATH_FALLBACK) {
  const normalizedValue = normalizeUploadPathValue(value, fallback)
  const legacyRelativePath = trimKnownUploadRoot(normalizedValue, LEGACY_PUBLIC_UPLOAD_PATH)

  if (legacyRelativePath === null) {
    return normalizedValue
  }

  return legacyRelativePath
    ? `${UPLOAD_PATH_FALLBACK}/${legacyRelativePath}`
    : UPLOAD_PATH_FALLBACK
}

function trimKnownUploadRoot(value: string, rootPrefix: string) {
  if (value === rootPrefix) {
    return ""
  }

  if (value.startsWith(`${rootPrefix}/`)) {
    return value.slice(rootPrefix.length + 1)
  }

  return null
}

export function resolveUploadLocalRoot(value?: string | null) {
  const normalizedValue = normalizeUploadLocalPath(value)
  const rootRelativePath = trimKnownUploadRoot(normalizedValue, UPLOAD_PATH_FALLBACK)

  if (rootRelativePath !== null) {
    return path.join(DEFAULT_UPLOAD_ROOT, rootRelativePath)
  }

  return path.join(DEFAULT_UPLOAD_ROOT, normalizedValue)
}

/**
 * 旧版本曾把上传文件写入 public/uploads。
 * 读取时对新路径找不到的文件回退旧目录，避免升级后历史资源 404。
 * 这里必须传入未归一化的原始配置，不要传 normalizeUploadLocalPath 的结果。
 */
export function resolveLegacyPublicUploadStoragePath(
  value: string | null | undefined,
  ...segments: string[]
) {
  const normalizedValue = normalizeUploadPathValue(value)
  const legacyRelativePath = trimKnownUploadRoot(normalizedValue, LEGACY_PUBLIC_UPLOAD_PATH)

  if (legacyRelativePath === null) {
    return null
  }

  return path.join(DEFAULT_LEGACY_PUBLIC_UPLOAD_ROOT, legacyRelativePath, ...segments)
}

export function buildUploadStoragePath(value?: string | null, ...segments: string[]) {
  return path.join(resolveUploadLocalRoot(value), ...segments)
}

export function resolveUploadBaseUrl(value?: string | null) {
  const normalizedValue = value?.trim().replace(/\/+$/g, "") ?? ""
  return normalizedValue || UPLOAD_ROUTE_BASE_PATH
}
