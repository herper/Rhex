import { Prisma } from "@/generated/prisma/client"

import { prisma } from "@/db/client"
import { recalculatePostScore, recalculatePostScores } from "@/db/post-score-queries"
import { buildPostDetailInclude, pinnedPostOrderBy, postListInclude } from "@/db/queries"
import { PUBLIC_READABLE_POST_STATUSES } from "@/lib/post-types"

const postSeoSelect = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  content: true,
} satisfies Prisma.PostSelect

function extractPostRouteIdentifier(slug: string) {
  const trimmed = slug.trim()

  if (!trimmed) {
    return null
  }

  return trimmed.match(/-([a-z0-9]+)$/i)?.[1] ?? trimmed.match(/^[a-z0-9]+$/i)?.[0] ?? null
}

function buildPostRouteFallbackFilter(slug: string): Prisma.PostWhereInput | null {
  const identifier = extractPostRouteIdentifier(slug)

  if (!identifier) {
    return null
  }

  return {
    OR: [
      {
        id: identifier,
      },
      {
        slug: {
          endsWith: `-${identifier}`,
        },
      },
    ],
  }
}

export async function findPostDetailBySlug(slug: string, currentUserId?: number) {
  const include = buildPostDetailInclude(currentUserId)

  const post = await prisma.post.findUnique({
    where: { slug },
    include,
  })

  if (post) {
    return post
  }

  const fallbackWhere = buildPostRouteFallbackFilter(slug)

  if (!fallbackWhere) {
    return null
  }

  return prisma.post.findFirst({
    where: fallbackWhere,
    include,
  })
}

export async function findPostRouteIdentityBySlug(slug: string) {
  const post = await prisma.post.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
    },
  })

  if (post) {
    return post
  }

  const fallbackWhere = buildPostRouteFallbackFilter(slug)

  if (!fallbackWhere) {
    return null
  }

  return prisma.post.findFirst({
    where: fallbackWhere,
    select: {
      id: true,
      slug: true,
    },
  })
}

export async function findPostDetailById(postId: string, currentUserId?: number) {
  return prisma.post.findUnique({
    where: { id: postId },
    include: buildPostDetailInclude(currentUserId),
  })
}

export async function findHomepagePosts(page: number, pageSize: number) {
  const normalizedPageSize = Math.min(Math.max(1, pageSize), 50)

  return prisma.post.findMany({
    where: {
      status: { in: [...PUBLIC_READABLE_POST_STATUSES] },
    },
    include: postListInclude,
    orderBy: pinnedPostOrderBy,
    skip: (page - 1) * normalizedPageSize,
    take: normalizedPageSize,
  })
}

export async function findEditablePostBySlug(slug: string) {
  return prisma.post.findUnique({
    where: { slug },
    include: {
      board: {
        include: {
          zone: true,
        },
      },
      pollOptions: {
        orderBy: {
          sortOrder: "asc",
        },
      },
      lotteryPrizes: {
        orderBy: {
          sortOrder: "asc",
        },
      },
      lotteryConditions: {
        orderBy: [
          { groupKey: "asc" },
          { sortOrder: "asc" },
        ],
      },
      redPacket: true,
      auction: true,
      tags: {
        include: {
          tag: {
            select: {
              name: true,
            },
          },
        },
      },
      attachments: {
        orderBy: {
          sortOrder: "asc",
        },
        include: {
          upload: {
            select: {
              id: true,
              originalName: true,
              fileExt: true,
              mimeType: true,
              fileSize: true,
            },
          },
        },
      },
    },
  })
}

export async function increasePostViewCount(postId: string) {
  return prisma.$transaction(async (tx) => {
    const post = await tx.post.update({
      where: { id: postId },
      data: {
        viewCount: {
          increment: 1,
        },
      },
    })
    await recalculatePostScore(postId, tx)
    return post
  })
}

export async function increasePostViewCounts(
  increments: Array<{ postId: string; count: number }>,
) {
  const normalized = increments
    .map((item) => ({
      postId: item.postId.trim(),
      count: Math.trunc(item.count),
    }))
    .filter((item) => item.postId && item.count > 0)

  if (normalized.length === 0) {
    return 0
  }

  const chunkSize = 500

  return prisma.$transaction(async (tx) => {
    const results: number[] = []

    for (let index = 0; index < normalized.length; index += chunkSize) {
      const chunk = normalized.slice(index, index + chunkSize)
      // Prisma 7 driver adapter 的 raw 参数没有显式 OID；VALUES 中全为未知类型的列会被
      // PostgreSQL 推断为 text，导致 p."viewCount" + v.delta 报 integer + text。
      const values = Prisma.join(chunk.map((item) => Prisma.sql`(${item.postId}::text, ${item.count}::integer)`))

      const updatedCount = await tx.$executeRaw`
        UPDATE "Post" AS p
        SET "viewCount" = p."viewCount" + v.delta
        FROM (VALUES ${values}) AS v(id, delta)
        WHERE p.id = v.id
      `
      results.push(updatedCount)
    }

    await recalculatePostScores(normalized.map((item) => item.postId), tx)

    return results.reduce((total, count) => total + count, 0)
  })
}

export async function findPostSeoBySlug(slug: string) {
  const post = await prisma.post.findUnique({
    where: { slug },
    select: postSeoSelect,
  })

  if (post) {
    return post
  }

  const fallbackWhere = buildPostRouteFallbackFilter(slug)

  if (!fallbackWhere) {
    return null
  }

  return prisma.post.findFirst({
    where: fallbackWhere,
    select: postSeoSelect,
  })
}
