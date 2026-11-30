import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"

import {
  buildUploadStoragePath,
  normalizeUploadLocalPath,
  resolveLegacyPublicUploadStoragePath,
  resolveUploadLocalRoot,
} from "../src/lib/upload-path"

const uploadRoot = path.join(process.cwd(), "uploads")
const legacyPublicUploadRoot = path.join(process.cwd(), "public", "uploads")

test("normalizeUploadLocalPath maps legacy public/uploads to the persisted uploads root", () => {
  assert.equal(normalizeUploadLocalPath("public/uploads"), "uploads")
  assert.equal(normalizeUploadLocalPath("public/uploads/brand"), "uploads/brand")
  assert.equal(normalizeUploadLocalPath("/public/uploads/brand/"), "uploads/brand")
  assert.equal(normalizeUploadLocalPath("uploads/brand"), "uploads/brand")
  assert.equal(normalizeUploadLocalPath(""), "uploads")
})

test("resolveUploadLocalRoot never escapes to public/uploads", () => {
  assert.equal(resolveUploadLocalRoot("public/uploads"), uploadRoot)
  assert.equal(resolveUploadLocalRoot("public/uploads/brand"), path.join(uploadRoot, "brand"))
  assert.equal(resolveUploadLocalRoot("uploads/brand"), path.join(uploadRoot, "brand"))
  assert.equal(resolveUploadLocalRoot(""), uploadRoot)
})

test("resolveLegacyPublicUploadStoragePath keeps historical files readable", () => {
  assert.equal(
    resolveLegacyPublicUploadStoragePath("public/uploads/brand", "logo.png"),
    path.join(legacyPublicUploadRoot, "brand", "logo.png"),
  )
  assert.equal(
    resolveLegacyPublicUploadStoragePath("public/uploads", "logo.png"),
    path.join(legacyPublicUploadRoot, "logo.png"),
  )
  assert.equal(resolveLegacyPublicUploadStoragePath("uploads/brand", "logo.png"), null)
  assert.equal(resolveLegacyPublicUploadStoragePath("", "logo.png"), null)
})

test("normalizeUploadLocalPath rejects traversal segments", () => {
  assert.throws(() => normalizeUploadLocalPath("../etc"))
  assert.throws(() => normalizeUploadLocalPath("uploads/../etc"))
  assert.throws(() => normalizeUploadLocalPath("public/uploads/../etc"))
})

test("buildUploadStoragePath uses the normalized persisted root", () => {
  assert.equal(
    buildUploadStoragePath("public/uploads/brand", "logo.png"),
    path.join(uploadRoot, "brand", "logo.png"),
  )
})
