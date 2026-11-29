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

interface ParsedCidr {
  version: 4 | 6
  network: bigint
  shift: bigint
}

type ProxyTrustMode =
  | { kind: "cidrs"; cidrs: ParsedCidr[] }
  | { kind: "hops"; hops: number }
  | { kind: "all" }
  | { kind: "none" }

const DEFAULT_TRUSTED_PROXIES = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
]

function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split(".")
  if (parts.length !== 4) {
    return null
  }

  let value = BigInt(0)
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null
    }
    const octet = Number(part)
    if (octet > 255) {
      return null
    }
    value = (value << BigInt(8)) | BigInt(octet)
  }

  return value
}

function ipv6ToBigInt(ip: string): bigint | null {
  const lowered = ip.toLowerCase()
  const ipv4Tail = lowered.match(/^([0-9a-f:]*)(?::((?:\d{1,3}\.){3}\d{1,3}))$/)
  let prefix = lowered
  let tailValue: bigint | null = null

  if (ipv4Tail) {
    prefix = ipv4Tail[1] ?? ""
    tailValue = ipv4ToBigInt(ipv4Tail[2] ?? "")
    if (tailValue === null) {
      return null
    }
  }

  const doubleColonIndex = prefix.indexOf("::")
  let parts: string[]

  if (doubleColonIndex >= 0) {
    const left = prefix.slice(0, doubleColonIndex).split(":").filter(Boolean)
    const right = prefix.slice(doubleColonIndex + 2).split(":").filter(Boolean)
    const missing = 8 - left.length - right.length - (tailValue === null ? 0 : 2)
    if (missing < 0) {
      return null
    }
    parts = [...left, ...Array<string>(missing).fill("0"), ...right]
  } else {
    parts = prefix.split(":").filter(Boolean)
    const expectedLength = tailValue === null ? 8 : 6
    if (parts.length !== expectedLength) {
      return null
    }
  }

  if (tailValue !== null) {
    parts.push(
      ((tailValue >> BigInt(16)) & BigInt(65535)).toString(16),
      (tailValue & BigInt(65535)).toString(16),
    )
  }

  if (parts.length !== 8) {
    return null
  }

  let value = BigInt(0)
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) {
      return null
    }
    value = (value << BigInt(16)) | BigInt(`0x${part}`)
  }

  return value
}

function parseCidr(value: string): ParsedCidr | null {
  const trimmed = value.trim()
  const slashIndex = trimmed.lastIndexOf("/")
  const address = slashIndex >= 0 ? trimmed.slice(0, slashIndex) : trimmed
  const prefixText = slashIndex >= 0 ? trimmed.slice(slashIndex + 1) : null
  const version = isIP(address)

  if (version !== 4 && version !== 6) {
    return null
  }

  const maxBits = version === 4 ? 32 : 128
  const bits = prefixText === null ? maxBits : Number(prefixText)
  if (!Number.isInteger(bits) || bits < 0 || bits > maxBits) {
    return null
  }

  const addressValue = version === 4 ? ipv4ToBigInt(address) : ipv6ToBigInt(address)
  if (addressValue === null) {
    return null
  }

  const shift = BigInt(maxBits - bits)
  return { version, network: addressValue >> shift, shift }
}

function isIpInCidr(ip: string, cidr: ParsedCidr): boolean {
  const version = isIP(ip)
  if (version !== cidr.version) {
    return false
  }

  const value = version === 4 ? ipv4ToBigInt(ip) : ipv6ToBigInt(ip)
  return value !== null && value >> cidr.shift === cidr.network
}

const DEFAULT_PARSED_PROXIES = DEFAULT_TRUSTED_PROXIES
  .map(parseCidr)
  .filter((cidr): cidr is ParsedCidr => Boolean(cidr))

let cachedTrustModeKey: string | undefined
let cachedTrustMode: ProxyTrustMode

function getTrustMode(): ProxyTrustMode {
  const key = `${process.env.TRUSTED_PROXIES ?? ""}|${process.env.TRUSTED_PROXY_HOPS ?? ""}`
  if (cachedTrustModeKey === key) {
    return cachedTrustMode
  }

  const rawProxies = process.env.TRUSTED_PROXIES
  let mode: ProxyTrustMode

  if (rawProxies !== undefined) {
    const trimmed = rawProxies.trim()
    if (!trimmed) {
      mode = { kind: "none" }
    } else if (trimmed === "*") {
      mode = { kind: "all" }
    } else {
      mode = {
        kind: "cidrs",
        cidrs: trimmed.split(",")
          .map(parseCidr)
          .filter((cidr): cidr is ParsedCidr => Boolean(cidr)),
      }
    }
  } else {
    const rawHops = process.env.TRUSTED_PROXY_HOPS?.trim()
    const hops = rawHops ? Number(rawHops) : null
    mode = hops !== null && Number.isSafeInteger(hops) && hops >= 0
      ? { kind: "hops", hops }
      : { kind: "cidrs", cidrs: DEFAULT_PARSED_PROXIES }
  }

  cachedTrustModeKey = key
  cachedTrustMode = mode
  return mode
}

function selectForwardedIp(candidates: readonly string[], mode: ProxyTrustMode): string | null {
  if (candidates.length === 0 || mode.kind === "none") {
    return null
  }

  if (mode.kind === "all") {
    return candidates[candidates.length - 1] ?? null
  }

  if (mode.kind === "hops") {
    const index = Math.max(0, candidates.length - mode.hops)
    return candidates[index] ?? candidates[candidates.length - 1] ?? null
  }

  for (let index = candidates.length - 1; index >= 0; index--) {
    const candidate = candidates[index]!
    if (!mode.cidrs.some((cidr) => isIpInCidr(candidate, cidr))) {
      return candidate
    }
  }

  return candidates[candidates.length - 1] ?? null
}

function shouldTrustEdgeIpHeaders() {
  return process.env.TRUST_EDGE_IP_HEADERS?.trim().toLowerCase() === "true"
}

export function getRequestIpFromHeaders(headers: HeaderStore) {
  const forwarded = headers.get("x-forwarded-for")
  if (forwarded) {
    const candidates = forwarded
      .split(",")
      .map((candidate) => normalizeIp(candidate))
      .filter((candidate): candidate is string => Boolean(candidate))
    const selected = selectForwardedIp(candidates, getTrustMode())
    if (selected) {
      return selected
    }
  }

  if (shouldTrustEdgeIpHeaders()) {
    const realIp = normalizeIp(headers.get("x-real-ip"))
    if (realIp) {
      return realIp
    }

    return normalizeIp(headers.get("cf-connecting-ip"))
  }

  return null
}

export function getRequestIp(request: Pick<Request, "headers">) {
  return getRequestIpFromHeaders(request.headers)
}
