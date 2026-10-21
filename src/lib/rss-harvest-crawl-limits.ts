import { connectRedisClient, createRedisKey, getRedis } from "@/lib/redis"
import { REDIS_KEY_SCOPES } from "@/lib/redis-keys"

// 抓取量限制配置属于运行时状态，存放在 Redis 中，避免对数据库表结构产生改动。
// 这样做的好处：
// 1. 数据库 schema 与上游保持完全一致，fork 可以随时切回官方版本；
// 2. 配置读写不需要额外的 Prisma migration，部署时无需执行数据库变更。
//
// 注意：不能把配置塞进 `rss-harvest:source-runtime:items` 这个 hash。
// 该 hash 的缺失字段会根据队列快照重新推导并整体覆盖，混入配置会导致配置被冲掉。
// 因此这里单独使用一个 hash 保存每个源的限制配置。

export const RSS_DEFAULT_ITEMS_PER_RUN = 500
export const RSS_MIN_ITEMS_PER_RUN = 1
export const RSS_MAX_ITEMS_PER_RUN = 10_000
export const RSS_DEFAULT_ENTRIES_PER_SOURCE = 1_000
export const RSS_MIN_ENTRIES_PER_SOURCE = 100
export const RSS_MAX_ENTRIES_PER_SOURCE = 100_000

const RSS_CRAWL_LIMIT_GLOBAL_KEY = createRedisKey(...REDIS_KEY_SCOPES.rssHarvest.crawlLimitGlobal)
const RSS_CRAWL_LIMIT_SOURCE_KEY = createRedisKey(...REDIS_KEY_SCOPES.rssHarvest.crawlLimitSources)

export interface RssCrawlLimitGlobalConfig {
  defaultMaxItemsPerRun: number
  maxEntriesPerSource: number
}

export interface RssSourceCrawlLimitConfig {
  sourceId: string
  maxItemsPerRun: number | null
  /** 日期窗口，格式固定为 yyyy-mm-dd（按站点本地日历天解释），不存时间戳以避免时区漂移 */
  earliestPublishedAt: string | null
}

function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback
  }

  const truncated = Math.trunc(value)
  if (truncated < min) {
    return min
  }

  if (truncated > max) {
    return max
  }

  return truncated
}

function parseOptionalDate(value: unknown) {
  if (typeof value !== "string") {
    return null
  }

  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return null
  }

  return trimmed
}

function createDefaultGlobalConfig(): RssCrawlLimitGlobalConfig {
  return {
    defaultMaxItemsPerRun: RSS_DEFAULT_ITEMS_PER_RUN,
    maxEntriesPerSource: RSS_DEFAULT_ENTRIES_PER_SOURCE,
  }
}

function createDefaultSourceConfig(sourceId: string): RssSourceCrawlLimitConfig {
  return {
    sourceId,
    maxItemsPerRun: null,
    earliestPublishedAt: null,
  }
}

function parseGlobalConfig(rawValue: string | null | undefined): RssCrawlLimitGlobalConfig {
  if (!rawValue) {
    return createDefaultGlobalConfig()
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>
    return {
      defaultMaxItemsPerRun: clampInteger(
        parsed.defaultMaxItemsPerRun,
        RSS_MIN_ITEMS_PER_RUN,
        RSS_MAX_ITEMS_PER_RUN,
        RSS_DEFAULT_ITEMS_PER_RUN,
      ),
      maxEntriesPerSource: clampInteger(
        parsed.maxEntriesPerSource,
        RSS_MIN_ENTRIES_PER_SOURCE,
        RSS_MAX_ENTRIES_PER_SOURCE,
        RSS_DEFAULT_ENTRIES_PER_SOURCE,
      ),
    }
  } catch {
    return createDefaultGlobalConfig()
  }
}

function parseSourceConfig(sourceId: string, rawValue: string | null | undefined): RssSourceCrawlLimitConfig {
  if (!rawValue) {
    return createDefaultSourceConfig(sourceId)
  }

  try {
    const parsed = JSON.parse(rawValue) as Record<string, unknown>
    const maxItemsPerRun = typeof parsed.maxItemsPerRun === "number" && Number.isFinite(parsed.maxItemsPerRun)
      ? clampInteger(parsed.maxItemsPerRun, RSS_MIN_ITEMS_PER_RUN, RSS_MAX_ITEMS_PER_RUN, RSS_MIN_ITEMS_PER_RUN)
      : null

    return {
      sourceId,
      maxItemsPerRun,
      earliestPublishedAt: parseOptionalDate(parsed.earliestPublishedAt),
    }
  } catch {
    return createDefaultSourceConfig(sourceId)
  }
}

export async function getRssCrawlLimitGlobalConfig(): Promise<RssCrawlLimitGlobalConfig> {
  const redis = getRedis()
  await connectRedisClient(redis)
  const rawValue = await redis.get(RSS_CRAWL_LIMIT_GLOBAL_KEY)
  return parseGlobalConfig(rawValue)
}

export async function saveRssCrawlLimitGlobalConfig(config: RssCrawlLimitGlobalConfig) {
  const redis = getRedis()
  await connectRedisClient(redis)
  const payload = JSON.stringify({
    defaultMaxItemsPerRun: clampInteger(
      config.defaultMaxItemsPerRun,
      RSS_MIN_ITEMS_PER_RUN,
      RSS_MAX_ITEMS_PER_RUN,
      RSS_DEFAULT_ITEMS_PER_RUN,
    ),
    maxEntriesPerSource: clampInteger(
      config.maxEntriesPerSource,
      RSS_MIN_ENTRIES_PER_SOURCE,
      RSS_MAX_ENTRIES_PER_SOURCE,
      RSS_DEFAULT_ENTRIES_PER_SOURCE,
    ),
  })
  await redis.set(RSS_CRAWL_LIMIT_GLOBAL_KEY, payload)
}

export async function listRssSourceCrawlLimitConfigs(sourceIds: string[]) {
  const uniqueSourceIds = Array.from(new Set(sourceIds))
  const configs = new Map<string, RssSourceCrawlLimitConfig>()
  if (uniqueSourceIds.length === 0) {
    return configs
  }

  const redis = getRedis()
  await connectRedisClient(redis)
  const rawValues = await redis.hmget(RSS_CRAWL_LIMIT_SOURCE_KEY, ...uniqueSourceIds)
  uniqueSourceIds.forEach((sourceId, index) => {
    configs.set(sourceId, parseSourceConfig(sourceId, rawValues[index]))
  })

  return configs
}

export async function getRssSourceCrawlLimitConfig(sourceId: string) {
  const configs = await listRssSourceCrawlLimitConfigs([sourceId])
  return configs.get(sourceId) ?? createDefaultSourceConfig(sourceId)
}

export async function saveRssSourceCrawlLimitConfig(config: RssSourceCrawlLimitConfig) {
  const redis = getRedis()
  await connectRedisClient(redis)

  if (config.maxItemsPerRun === null && config.earliestPublishedAt === null) {
    await redis.hdel(RSS_CRAWL_LIMIT_SOURCE_KEY, config.sourceId)
    return
  }

  const payload = JSON.stringify({
    maxItemsPerRun: config.maxItemsPerRun,
    earliestPublishedAt: config.earliestPublishedAt,
  })
  await redis.hset(RSS_CRAWL_LIMIT_SOURCE_KEY, config.sourceId, payload)
}
