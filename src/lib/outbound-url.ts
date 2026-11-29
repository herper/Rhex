import { lookup } from "node:dns/promises"
import { isIP } from "node:net"

export function isPrivateIpv4(ip: string) {
  const [a = 0, b = 0] = ip.split(".").map((item) => Number(item))

  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true

  return false
}

export function isPrivateIpv6(ip: string) {
  const normalized = ip.toLowerCase()

  if (normalized === "::1" || normalized === "::") return true
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true
  if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) return true

  return false
}

/**
 * 校验服务端主动发起的 HTTP(S) 请求目标，阻止明显的本地/内网地址。
 * DNS 解析结果只在校验时检查，调用方应使用 redirect: "error" 禁止再次跳转到未校验地址。
 */
export async function assertSafeOutboundUrl(rawUrl: string) {
  const url = new URL(rawUrl)

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("仅允许访问 http 或 https 地址")
  }

  if (url.username || url.password) {
    throw new Error("目标地址不允许包含账号密码")
  }

  const hostname = url.hostname.trim().toLowerCase().replace(/^\[|\]$/g, "")
  if (!hostname) {
    throw new Error("目标地址缺少主机名")
  }

  if (hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error("禁止访问本地或内网主机名")
  }

  const ipVersion = isIP(hostname)
  if (ipVersion === 4) {
    if (isPrivateIpv4(hostname)) {
      throw new Error("禁止访问内网 IPv4 地址")
    }
    return
  }

  if (ipVersion === 6) {
    if (isPrivateIpv6(hostname)) {
      throw new Error("禁止访问内网 IPv6 地址")
    }
    return
  }

  const addresses = await lookup(hostname, { all: true, verbatim: true })
  if (addresses.length === 0) {
    throw new Error("主机名解析失败")
  }

  for (const address of addresses) {
    if ((address.family === 4 && isPrivateIpv4(address.address)) || (address.family === 6 && isPrivateIpv6(address.address))) {
      throw new Error("目标主机解析到了内网地址，已拒绝访问")
    }
  }
}
