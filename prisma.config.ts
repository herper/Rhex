import "dotenv/config"

import { defineConfig } from "prisma/config"

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // prisma generate 在无 DATABASE_URL 的构建环境也必须可执行；
    // 需要连接数据库的命令会在缺少该变量时明确失败。
    url: process.env.DATABASE_URL ?? "",
  },
})
