import { createPrismaClient } from "@/lib/prisma-client"

type GlobalPrismaState = {
  prisma?: ReturnType<typeof createPrismaClient>
}

const globalForPrisma = globalThis as typeof globalThis & GlobalPrismaState

const prismaClient = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prismaClient
}

export const prisma = prismaClient
export const db = prisma
