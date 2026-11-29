import assert from "node:assert/strict"
import test from "node:test"

import { normalizeAuthRedirectTarget } from "../src/lib/auth-redirect"
import { assertSafeOutboundUrl } from "../src/lib/outbound-url"
import { getRequestIpFromHeaders, normalizeIp } from "../src/lib/request-ip"
import { isSafeSvgUploadMarkup } from "../src/lib/svg-upload"

function headers(values: Record<string, string>) {
  return {
    get(name: string) {
      return values[name.toLowerCase()] ?? null
    },
  }
}

function withEnv(name: string, value: string | undefined, task: () => void) {
  const previous = process.env[name]
  if (value === undefined) {
    delete process.env[name]
  } else {
    process.env[name] = value
  }

  try {
    task()
  } finally {
    if (previous === undefined) {
      delete process.env[name]
    } else {
      process.env[name] = previous
    }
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

test("SVG upload guard rejects script, event handlers and external references", () => {
  assert.equal(isSafeSvgUploadMarkup('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4" /></svg>'), true)
  assert.equal(isSafeSvgUploadMarkup('<svg><script>fetch("/api/auth/me")</script></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<svg onload="alert(1)"><circle r="4" /></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<svg><foreignObject><body onload="alert(1)" /></foreignObject></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<svg><use href="https://evil.example/x.svg#x" /></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<svg/onload="alert(1)"><circle r="4" /></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<svg><a href="java&#x0a;script:alert(1)">x</a></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<svg><set attributeName="onload" to="alert(1)" /></svg>'), false)
  assert.equal(isSafeSvgUploadMarkup('<!DOCTYPE svg [<!ENTITY x "x">]><svg>&x;</svg>'), false)
})

test("request IP ignores attacker-controlled leftmost XFF behind a trusted proxy", () => {
  assert.equal(
    getRequestIpFromHeaders(headers({
      "x-forwarded-for": "10.0.0.99, 198.51.100.99, 10.0.0.4",
    })),
    "198.51.100.99",
  )
})

test("request IP ignores spoofed edge headers unless explicitly enabled", () => {
  const spoofed = headers({ "x-real-ip": "10.0.0.99", "cf-connecting-ip": "10.0.0.98" })
  assert.equal(getRequestIpFromHeaders(spoofed), null)

  withEnv("TRUST_EDGE_IP_HEADERS", "true", () => {
    assert.equal(getRequestIpFromHeaders(spoofed), "10.0.0.99")
  })
})

test("TRUSTED_PROXY_HOPS remains compatible with the legacy hop-count model", () => {
  withEnv("TRUSTED_PROXY_HOPS", "2", () => {
    assert.equal(
      getRequestIpFromHeaders(headers({
        "x-forwarded-for": "198.51.100.99, 10.0.0.4, 10.0.0.5",
      })),
      "10.0.0.4",
    )
  })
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
