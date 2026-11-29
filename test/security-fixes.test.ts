import assert from "node:assert/strict"
import test from "node:test"

import { normalizeAuthRedirectTarget } from "../src/lib/auth-redirect"
import { assertSafeOutboundUrl } from "../src/lib/outbound-url"
import { getRequestIpFromHeaders, normalizeIp } from "../src/lib/request-ip"

function headers(values: Record<string, string>) {
  return {
    get(name: string) {
      return values[name.toLowerCase()] ?? null
    },
  }
}

test("normalizeIp only accepts valid IP literals", () => {
  assert.equal(normalizeIp("203.0.113.10"), "203.0.113.10")
  assert.equal(normalizeIp("[2001:db8::1]:443"), "2001:db8::1")
  assert.equal(normalizeIp("not-an-ip"), null)
  assert.equal(normalizeIp("abcd"), null)
})

test("request IP uses the proxy-appended rightmost X-Forwarded-For entry", () => {
  assert.equal(
    getRequestIpFromHeaders(headers({
      "x-forwarded-for": "198.51.100.99, 203.0.113.10",
    })),
    "203.0.113.10",
  )
})

test("auth redirects reject protocol-relative external targets", () => {
  assert.equal(normalizeAuthRedirectTarget("//evil.com"), "/")
  assert.equal(normalizeAuthRedirectTarget("https://evil.com"), "/")
  assert.equal(normalizeAuthRedirectTarget("/posts/1?view=latest#top"), "/posts/1?view=latest#top")
})

test("outbound URL guard rejects local and link-local targets", async () => {
  await assert.rejects(assertSafeOutboundUrl("http://127.0.0.1:3000/internal"))
  await assert.rejects(assertSafeOutboundUrl("http://169.254.169.254/latest/meta-data"))
  await assert.rejects(assertSafeOutboundUrl("http://[::1]/"))
  await assertSafeOutboundUrl("https://8.8.8.8/")
})
