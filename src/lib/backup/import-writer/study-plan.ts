/**
 * 导入步骤：每日学习计划与计划项。
 * 错题在新库中会重建 ID，因此按 errorItemIdMap 映射；找不到对应错题的项跳过。
 */
import type { ImportContext } from "./types";

export async function importStudyPlans(ctx: ImportContext): Promise<void> {
    const { tx, user, importAll, normalized, stats, errorItemIdMap } = ctx;
    for (const plan of normalized.studyPlans) {
        if (!plan.date || !/^\d{4}-\d{2}-\d{2}$/.test(plan.date)) continue;
        const targetUserId = importAll ? plan.userId : user.id;
        const existing = await tx.studyPlan.findUnique({
            where: { userId_date: { userId: targetUserId, date: plan.date } },
            select: { id: true },
        });
        if (existing) continue;

        const items: {
            questionId: string;
            reason: string;
            estimatedMinutes: number;
            done: boolean;
            doneAt?: Date;
            sortOrder: number;
            carriedOver: boolean;
            createdAt?: Date;
        }[] = [];
        const seen = new Set<string>();
        for (const item of plan.items) {
            const questionId = errorItemIdMap.get(item.questionId);
            if (!questionId || seen.has(questionId)) continue;
            seen.add(questionId);
            items.push({
                questionId,
                reason: item.reason,
                estimatedMinutes: item.estimatedMinutes,
                done: item.done,
                ...(item.done && item.doneAt ? { doneAt: item.doneAt } : {}),
                sortOrder: item.sortOrder,
                carriedOver: item.carriedOver,
                ...(item.createdAt ? { createdAt: item.createdAt } : {}),
            });
        }
        if (items.length === 0) continue;

        await tx.studyPlan.create({
            data: {
                userId: targetUserId,
                date: plan.date,
                ...(plan.generatedAt ? { generatedAt: plan.generatedAt } : {}),
                ...(plan.createdAt ? { createdAt: plan.createdAt } : {}),
                items: { create: items },
            },
        });
        stats.studyPlansCreated++;
        stats.studyPlanItemsCreated += items.length;
    }
}
