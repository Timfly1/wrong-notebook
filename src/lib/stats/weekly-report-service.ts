import "server-only";

import { prisma } from "@/lib/prisma";
import { accessibleErrorItemOwnerOrShareWhere } from "@/lib/notebook-access";
import { findDueReviewEntries } from "@/lib/review-due";
import { formatDateTime } from "@/lib/date-time";
import { EXCLUDE_DUPLICATE_IMPORT } from "@/lib/stats/stats-filter";
import { getWeakTagsForUser } from "@/lib/stats/weak-tags-query";
import { buildWeeklySuggestions, getWeekWindow } from "@/lib/stats/weekly-report-core";
import type { WeeklyReportDay, WeeklyReportMetrics, WeeklyReportResponse } from "@/lib/study-plan/types";

export async function getWeeklyReport(
    userId: string,
    {
        offset = 0,
        timeZone,
        now = new Date(),
        masteryThreshold,
    }: { offset?: number; timeZone: string; now?: Date; masteryThreshold: number },
): Promise<WeeklyReportResponse> {
    const window = getWeekWindow(offset, now, timeZone);
    const previousWindow = getWeekWindow(window.offset + 1, now, timeZone);
    const accessible = accessibleErrorItemOwnerOrShareWhere(userId);

    const [currentErrors, currentPractices, currentMastered, previousErrors, previousPractices, previousMastered, plans, weakTags, dueEntries] = await Promise.all([
        prisma.errorItem.findMany({
            where: { AND: [accessible, { createdAt: { gte: window.start, lt: window.end } }] },
            select: { id: true, createdAt: true },
        }),
        prisma.practiceRecord.findMany({
            where: {
                userId,
                ...EXCLUDE_DUPLICATE_IMPORT,
                result: { not: null },
                createdAt: { gte: window.start, lt: window.end },
            },
            select: { result: true, createdAt: true },
        }),
        prisma.errorItem.findMany({
            where: {
                AND: [
                    accessible,
                    { masteryEvaluatedAt: { gte: window.start, lt: window.end } },
                    { masteryProbability: { gte: masteryThreshold / 100 } },
                ],
            },
            select: { id: true, tags: { select: { name: true } } },
        }),
        prisma.errorItem.findMany({
            where: { AND: [accessible, { createdAt: { gte: previousWindow.start, lt: previousWindow.end } }] },
            select: { id: true },
        }),
        prisma.practiceRecord.findMany({
            where: {
                userId,
                ...EXCLUDE_DUPLICATE_IMPORT,
                result: { not: null },
                createdAt: { gte: previousWindow.start, lt: previousWindow.end },
            },
            select: { result: true },
        }),
        prisma.errorItem.findMany({
            where: {
                AND: [
                    accessible,
                    { masteryEvaluatedAt: { gte: previousWindow.start, lt: previousWindow.end } },
                    { masteryProbability: { gte: masteryThreshold / 100 } },
                ],
            },
            select: { id: true, tags: { select: { name: true } } },
        }),
        prisma.studyPlan.findMany({
            where: { userId, date: { in: window.dateKeys } },
            select: { items: { select: { done: true } } },
        }),
        getWeakTagsForUser(userId, { masteryThreshold, timeZone, now, limit: 3 }),
        findDueReviewEntries(userId, { timeZone, now }),
    ]);

    // 每日活动：错题按应用时区归日；练习记录取包括重复导入在内的全部记录，与学习日历口径一致
    const allPracticesInWindow = await prisma.practiceRecord.findMany({
        where: { userId, createdAt: { gte: window.start, lt: window.end } },
        select: { createdAt: true },
    });

    const errorCountByDay = new Map<string, number>();
    for (const error of currentErrors) {
        const key = formatDateTime(error.createdAt, 'yyyy-MM-dd', timeZone);
        errorCountByDay.set(key, (errorCountByDay.get(key) ?? 0) + 1);
    }
    const practiceCountByDay = new Map<string, number>();
    for (const record of allPracticesInWindow) {
        const key = formatDateTime(record.createdAt, 'yyyy-MM-dd', timeZone);
        practiceCountByDay.set(key, (practiceCountByDay.get(key) ?? 0) + 1);
    }
    const days: WeeklyReportDay[] = window.dateKeys.map((date) => {
        const errors = errorCountByDay.get(date) ?? 0;
        const practices = practiceCountByDay.get(date) ?? 0;
        return { date, errors, practices, active: errors > 0 || practices > 0 };
    });

    const correctCount = currentPractices.filter((record) => record.result === 'correct').length;
    const wrongCount = currentPractices.filter((record) => record.result === 'wrong').length;
    const attemptedCount = correctCount + wrongCount;
    const currentCorrectRate = attemptedCount > 0 ? correctCount / attemptedCount : null;

    const previousCorrect = previousPractices.filter((record) => record.result === 'correct').length;
    const previousWrong = previousPractices.filter((record) => record.result === 'wrong').length;
    const previousAttempted = previousCorrect + previousWrong;
    const previousCorrectRate = previousAttempted > 0 ? previousCorrect / previousAttempted : null;

    const currentMasteredTags = new Set<string>();
    for (const item of currentMastered) {
        for (const tag of item.tags) currentMasteredTags.add(tag.name);
    }
    const previousMasteredTags = new Set<string>();
    for (const item of previousMastered) {
        for (const tag of item.tags) previousMasteredTags.add(tag.name);
    }

    const planTotalItems = plans.reduce((sum, plan) => sum + plan.items.length, 0);
    const planDoneItems = plans.reduce((sum, plan) => sum + plan.items.filter((item) => item.done).length, 0);
    const planCompletionRate = planTotalItems > 0 ? planDoneItems / planTotalItems : null;

    const metrics: WeeklyReportMetrics = {
        newErrorCount: currentErrors.length,
        practiceCount: currentPractices.length,
        correctCount,
        wrongCount,
        correctRate: currentCorrectRate,
        newlyMasteredCount: currentMastered.length,
        newlyMasteredTagCount: currentMasteredTags.size,
        planTotalItems,
        planDoneItems,
        planCompletionRate,
    };
    const previous: WeeklyReportMetrics = {
        newErrorCount: previousErrors.length,
        practiceCount: previousPractices.length,
        correctCount: previousCorrect,
        wrongCount: previousWrong,
        correctRate: previousCorrectRate,
        newlyMasteredCount: previousMastered.length,
        newlyMasteredTagCount: previousMasteredTags.size,
        planTotalItems: 0,
        planDoneItems: 0,
        planCompletionRate: null,
    };

    const topWeakTags = weakTags.map((entry) => ({
        tag: entry.tag,
        subjectName: entry.subjectName,
        unmastered: entry.unmastered,
        total: entry.total,
        recentErrorRate: entry.recentErrorRate,
    }));

    const suggestions = buildWeeklySuggestions({
        topWeakTags: topWeakTags.map((entry) => ({ tag: entry.tag, unmastered: entry.unmastered })),
        dueCount: dueEntries.length,
        planCompletionRate,
        planTotalItems,
        newlyMasteredCount: currentMastered.length,
        previousNewlyMasteredCount: previousMastered.length,
    });

    return {
        offset: window.offset,
        startKey: window.startKey,
        endKey: window.endKey,
        previousStartKey: window.previousStartKey,
        previousEndKey: window.previousEndKey,
        metrics,
        previous,
        deltas: {
            newErrorCount: metrics.newErrorCount - previous.newErrorCount,
            practiceCount: metrics.practiceCount - previous.practiceCount,
            correctRate: currentCorrectRate !== null && previousCorrectRate !== null
                ? currentCorrectRate - previousCorrectRate
                : null,
            newlyMasteredCount: metrics.newlyMasteredCount - previous.newlyMasteredCount,
            newlyMasteredTagCount: metrics.newlyMasteredTagCount - previous.newlyMasteredTagCount,
        },
        topWeakTags,
        suggestions,
        checkinDays: days.filter((day) => day.active).length,
        days,
        dueToday: dueEntries.length,
    };
}
