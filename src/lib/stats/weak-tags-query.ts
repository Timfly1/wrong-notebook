import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getDayRange } from "@/lib/date-time";
import { accessibleErrorItemOwnerOrShareWhere } from "@/lib/notebook-access";
import { createWeakTagAccumulator } from "@/lib/tags/weak-tags";
import type { WeakTagEntry } from "@/lib/tags/weak-tags";

const WEAK_TAG_ITEM_BATCH_SIZE = 500;

export interface WeakTagsForUserOptions {
    masteryThreshold: number;
    timeZone: string;
    now?: Date;
    limit?: number;
    /** 仅统计该时间之后创建的错题；为空表示全部 */
    createdAtFrom?: Date | null;
}

/**
 * 复用现有薄弱知识点聚合逻辑，供每日计划与周报在服务端直接读取。
 * 口径与 /api/stats/weak-tags 一致（整题、近 30 天作答证据、排除重复导入记录）。
 */
export async function getWeakTagsForUser(
    userId: string,
    { masteryThreshold, timeZone, now = new Date(), limit = 10, createdAtFrom = null }: WeakTagsForUserOptions,
): Promise<WeakTagEntry[]> {
    // 近 30 天窗口：[29 天前的零点, 明日零点)
    const recentStart = getDayRange(now, timeZone, -29).start;
    const recentEnd = getDayRange(now, timeZone, 1).end;
    const accumulator = createWeakTagAccumulator({ masteryThreshold, scope: 'item', recentStart, recentEnd });
    const where: Prisma.ErrorItemWhereInput = {
        ...accessibleErrorItemOwnerOrShareWhere(userId),
        ...(createdAtFrom ? { createdAt: { gte: createdAtFrom } } : {}),
    };

    let cursorId: string | null = null;
    for (;;) {
        const items: {
            id: string;
            subjectId: string | null;
            subject: { name: string } | null;
            masteryProbability: number | null;
            tags: { name: string; tagSet: string }[];
            _count: { practiceRecords: number };
            practiceRecords: { result: string | null; source: string | null }[];
        }[] = await prisma.errorItem.findMany({
            where,
            orderBy: { id: 'asc' },
            take: WEAK_TAG_ITEM_BATCH_SIZE,
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            select: {
                id: true,
                subjectId: true,
                subject: { select: { name: true } },
                masteryProbability: true,
                tags: { select: { name: true, tagSet: true } },
                _count: { select: { practiceRecords: { where: { result: { not: null }, userId } } } },
                practiceRecords: {
                    where: {
                        userId,
                        result: { in: ['correct', 'wrong', 'not_attempted'] },
                        createdAt: { gte: recentStart, lt: recentEnd },
                    },
                    select: { result: true, source: true },
                },
            },
        });
        accumulator.add(items.map((item) => ({
            id: item.id,
            subjectId: item.subjectId,
            subjectName: item.subject?.name ?? null,
            masteryProbability: item.masteryProbability,
            tags: item.tags,
            practiceRecordCount: item._count.practiceRecords,
            recentResults: item.practiceRecords
                .filter((record) => record.source !== 'duplicate_import')
                .map((record) => record.result),
        })));
        cursorId = items[items.length - 1]?.id ?? null;
        if (items.length < WEAK_TAG_ITEM_BATCH_SIZE) break;
    }

    return accumulator.result(limit);
}
