import { apiError, apiSuccess, createUserRouteHandler } from "@/lib/api-route"
import { logRouteWriteSuccess } from "@/lib/route-metadata"
import { getSiteSettings } from "@/lib/site-settings"
import { prepareUploadedFile, saveUploadedFile } from "@/lib/upload"
import { isSafeSvgUploadMarkup } from "@/lib/svg-upload"
import { isAllowedUploadMimeType, normalizeUploadExtension, normalizeUploadFolder } from "@/lib/upload-rules"
import { createRequestWriteGuardOptions } from "@/lib/write-guard-policies"
import { withRequestWriteGuard } from "@/lib/write-guard"
import { createUploadRecord, findExistingUpload } from "@/db/upload-queries"

const ADMIN_ONLY_UPLOAD_FOLDERS = new Set(["site-logo", "icon", "emoji", "watermark"])

export const POST = createUserRouteHandler(async ({ request, currentUser }) => {
  const settings = await getSiteSettings()

  const formData = await request.formData()
  const file = formData.get("file")
  const folder = normalizeUploadFolder(formData.get("folder"))

  const isAdmin = currentUser.role === "ADMIN"

  if (ADMIN_ONLY_UPLOAD_FOLDERS.has(folder) && !isAdmin) {
    apiError(403, "该上传目录仅管理员可用")
  }

  if (!(file instanceof File)) {
    apiError(400, "缺少上传文件")
  }

  if (file.size <= 0) {
    apiError(400, "上传文件不能为空")
  }

  const extension = normalizeUploadExtension(file.name)
  const allowedExtensions = Array.from(new Set(
    settings.uploadAllowedImageTypes.map((item) => item.trim().toLowerCase()).filter(Boolean),
  ))
  const maxSizeMb = folder === "avatars" ? settings.uploadAvatarMaxFileSizeMb : settings.uploadMaxFileSizeMb
  const normalizedMaxSizeMb = Number.isFinite(maxSizeMb) && maxSizeMb > 0 ? maxSizeMb : 5
  const maxSizeBytes = normalizedMaxSizeMb * 1024 * 1024

  if (!extension || !allowedExtensions.includes(extension)) {
    apiError(400, `仅支持上传 ${allowedExtensions.join(" / ")} 格式的图片`)
  }

  if (extension === "svg" && !isAdmin) {
    apiError(403, "SVG 上传仅管理员可用")
  }

  if (file.type && !file.type.startsWith("image/")) {
    apiError(400, "仅允许上传图片文件")
  }

  if (file.size > maxSizeBytes) {
    apiError(400, `上传文件不能超过 ${maxSizeMb}MB`)
  }

  if (extension === "svg" && !isSafeSvgUploadMarkup(Buffer.from(await file.arrayBuffer()).toString("utf8"))) {
    apiError(400, "SVG 含有不允许的内容")
  }

  const preparedFile = await prepareUploadedFile(file, {
    folder,
    maxFileSizeBytes: maxSizeBytes,
    settings,
    request,
    actor: {
      id: currentUser.id,
      username: currentUser.username,
      kind: "user",
    },
  })

  if (!isAllowedUploadMimeType(preparedFile.detectedMime, allowedExtensions)) {
    apiError(400, `仅支持上传 ${allowedExtensions.join(" / ")} 格式的图片`)
  }

  return withRequestWriteGuard(createRequestWriteGuardOptions("upload-file", {
    request,
    userId: currentUser.id,
    input: {
      folder,
      fileHash: preparedFile.fileHash,
    },
  }), async () => {
    // 同用户、同 bucket、相同内容 → 直接复用已有记录，跳过写盘和入库
    const existing = await findExistingUpload(currentUser.id, folder, preparedFile.fileHash)
    if (existing) {
      return apiSuccess({ urlPath: existing.urlPath }, "上传成功")
    }

    const saved = await saveUploadedFile(file, preparedFile, folder, {
      request,
      actor: {
        id: currentUser.id,
        username: currentUser.username,
        kind: "user",
      },
    })

    await createUploadRecord({
      userId: currentUser.id,
      bucketType: folder,
      originalName: file.name,
      saved,
    })

    logRouteWriteSuccess({
      scope: "upload-file",
      action: "upload-file",
    }, {
      userId: currentUser.id,
      targetId: saved.fileName,
      extra: {
        folder,
        urlPath: saved.urlPath,
      },
    })

    return apiSuccess({ urlPath: saved.urlPath }, "上传成功")
  })
}, {
  errorMessage: "上传失败",
  logPrefix: "[api/upload] unexpected error",
  unauthorizedMessage: "请先登录后再上传",
  allowStatuses: ["ACTIVE", "MUTED"],
  forbiddenMessages: {
    BANNED: "账号已被拉黑，无法上传文件",
    INACTIVE: "账号未激活，无法上传文件",
  },
})
