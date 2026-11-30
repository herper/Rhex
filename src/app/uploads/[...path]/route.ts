import { createReadStream } from "fs"
import { stat } from "fs/promises"
import { Readable } from "stream"

import { notFound } from "next/navigation"

import { getSiteSettings } from "@/lib/site-settings"
import { buildUploadStoragePath, resolveLegacyPublicUploadStoragePath } from "@/lib/upload-path"
import { getUploadMimeType, isSafeUploadPathSegments, normalizeUploadExtension } from "@/lib/upload-rules"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

async function resolveUploadFilePath(pathSegments: readonly string[]) {
  const settings = await getSiteSettings()
  let candidatePaths: string[]

  try {
    candidatePaths = [
      buildUploadStoragePath(settings.uploadLocalPath, ...pathSegments),
      resolveLegacyPublicUploadStoragePath(settings.uploadLocalPath, ...pathSegments),
    ].filter((filePath): filePath is string => Boolean(filePath))
  } catch {
    // 历史配置可能包含非法路径段，按资源不存在处理，避免把 500 暴露出去。
    return null
  }

  for (const filePath of candidatePaths) {
    try {
      const fileStat = await stat(filePath)

      if (fileStat.isFile()) {
        return {
          filePath,
          fileStat,
        }
      }
    } catch {
      // 继续尝试下一个候选路径，例如历史 public/uploads 目录。
    }
  }

  return null
}

function buildUploadHeaders(fileName: string, fileSize: number, lastModified: Date) {
  const headers: Record<string, string> = {
    "Content-Type": getUploadMimeType(fileName),
    "Content-Length": String(fileSize),
    "Cache-Control": "public, max-age=31536000, immutable",
    "Last-Modified": lastModified.toUTCString(),
  }

  if (normalizeUploadExtension(fileName) === "svg") {
    headers["Content-Disposition"] = `attachment; filename="${fileName.replace(/["\\\r\n]+/g, "_")}"`
    headers["Content-Security-Policy"] = "default-src 'none'; script-src 'none'; style-src 'none'; img-src 'self' data:; sandbox"
    headers["X-Content-Type-Options"] = "nosniff"
  }

  return headers
}

async function readUploadResponse(pathSegments: readonly string[]) {
  if (!isSafeUploadPathSegments(pathSegments)) {
    notFound()
  }

  const resolvedFilePath = await resolveUploadFilePath(pathSegments)

  if (!resolvedFilePath) {
    notFound()
  }

  const fileName = pathSegments[pathSegments.length - 1]!

  return new Response(Readable.toWeb(createReadStream(resolvedFilePath.filePath)) as ReadableStream<Uint8Array>, {
    headers: buildUploadHeaders(fileName, resolvedFilePath.fileStat.size, resolvedFilePath.fileStat.mtime),
  })
}

interface UploadRouteProps {
  params: Promise<{
    path: string[]
  }>
}

export async function GET(_request: Request, props: UploadRouteProps) {
  const params = await props.params
  return readUploadResponse(params.path)
}

export async function HEAD(_request: Request, props: UploadRouteProps) {
  const params = await props.params
  if (!isSafeUploadPathSegments(params.path)) {
    notFound()
  }

  const resolvedFilePath = await resolveUploadFilePath(params.path)

  if (!resolvedFilePath) {
    notFound()
  }

  const fileName = params.path[params.path.length - 1]!

  return new Response(null, {
    headers: buildUploadHeaders(fileName, resolvedFilePath.fileStat.size, resolvedFilePath.fileStat.mtime),
  })
}
