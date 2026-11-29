import { PrismaPg } from "@prisma/adapter-pg"

import { PrismaClient } from "../generated/prisma/client"

function resolvePoolConfig(connectionString: string) {
  if (!connectionString) {
    return { connectionString }
  }

  try {
    const parsed = new URL(connectionString)
    if (parsed.username && !parsed.password) {
      // pg 在 SCRAM 认证下要求 password 是字符串；无密码连接需要显式传空字符串。
      return { connectionString, password: "" }
    }
  } catch {
    // 交给 pg / Prisma 在真正连接时报告格式错误。
  }

  return { connectionString }
}

export function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL?.trim() ?? ""

  return new PrismaClient({
    adapter: new PrismaPg(resolvePoolConfig(connectionString)),
    log: ["error"],
  })
}
