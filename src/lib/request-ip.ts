import { isIP } from "node:net"

type HeaderStore = Pick<Headers, "get">

export function normalizeIp(value: string | null) {
  if (!value) {
    return null
  }

  const normalized = value.trim()

  if (!normalized || normalized.length > 64) {
    return null
  }

  const bracketedMatch = normalized.match(/^\[([^\]]+)\](?::\d+)?$/)
  const ipv4WithPortMatch = normalized.match(/^((?:\d{1,3}\.){3}\d{1,3}):\d+$/)

  const withoutPort = bracketedMatch
    ? bracketedMatch[1]
    : (ipv4WithPortMatch ? ipv4WithPortMatch[1] : normalized)

  return isIP(withoutPort) ? withoutPort.toLowerCase() : null
}

function getTrustedProxyHops() {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim()
  if (!raw) {
    return 1
  }

  const hops = Number(raw)
  return Number.isSafeInteger(hops) && hops >= 0 ? hops : 1
}

export function getRequestIpFromHeaders(headers: HeaderStore) {
  const forwarded = headers.get("x-forwarded-for")
  if (forwarded) {
    const candidates = forwarded
      .split(",")
      .map((candidate) => normalizeIp(candidate))
      .filter((candidate): candidate is string => Boolean(candidate))

    if (candidates.length > 0) {
      const index = Math.max(0, candidates.length - getTrustedProxyHops())
      return candidates[index] ?? candidates[candidates.length - 1]
    }
  }

  const realIp = normalizeIp(headers.get("x-real-ip"))
  if (realIp) {
    return realIp
  }

  return normalizeIp(headers.get("cf-connecting-ip"))
}

export function getRequestIp(request: Pick<Request, "headers">) {
  return getRequestIpFromHeaders(request.headers)
}
