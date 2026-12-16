import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/date-time";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { masteryStatusOf } from "@/lib/mastery-status";
import { accessibleErrorItemOwnerOrShareWhere } from "@/lib/notebook-access";
import { findDueReviewEntries } from "@/lib/review-due";
import { getWeakTagsForUser } from "@/lib/stats/weak-tags-query";
import { truncateQuestionPreview } from "@/lib/question/question-preview";
import {
    DEFAULT_DAILY_STUDY_MINUTES,
    DEFAULT_MINUTES_PER_QUESTION,
    MAX_PLAN_QUESTIONS,
    addDaysToDateKey,
    buildWeakTagWeights,
    diffDateKeys,
    isStudyPlanReason,
    selectPlanItems,
} from "@/lib/study-plan/core";
import type { PlanCandidateInput, SelectedPlanItem } from "@/lib/study-plan/core";
import type {
    StudyPlanItemView,
    StudyPlanPreferences,
    StudyPlanView,
    TodayStudyPlanResponse,
    StudyPlanHistoryResponse,
} from "@/lib/study-plan/types";

const PLAN_ITEM_SELECT = {
    id: true,
    questionId: true,
    reason: true,
    estimatedMinutes: true,
    done: true,
    doneAt: true,
    sortOrder: true,
    carriedOver: true,
    errorItem: {
        select: {
            id: true,
            shortId: true,
            seqNo: true,
            questionText: true,
            subjectId: true,
            difficultyStars: true,
            masteryProbability: true,
            subject: { select: { name: true } },
            tags: { select: { name: true } },
            _count: { select: { practiceRecords: { where: { result: { not: null } } } } },
        },
    },
} satisfies Prisma.StudyPlanItemSelect;

const PLAN_SELECT = {
    id: true,
    date: true,
    generatedAt: true,
    items: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: PLAN_ITEM_SELECT,
    },
} satisfies Prisma.StudyPlanSelect;

type PlanRow = Prisma.StudyPlanGetPayload<{ select: typeof PLAN_SELECT }>;

interface UserStudyPreferences extends StudyPlanPreferences {
    masteryThreshold: number;
}

/** 读取用户学习计划偏好（缺省值兜底旧数据） */
export async function getUserStudyPreferences(userId: string): Promise<UserStudyPreferences> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            dailyStudyMinutes: true,
            studyMinutesPerQuestion: true,
            studyExamDate: true,
            masteryThreshold: true,
        },
    });
    return {
        dailyStudyMinutes: user?.dailyStudyMinutes ?? DEFAULT_DAILY_STUDY_MINUTES,
        studyMinutesPerQuestion: user?.studyMinutesPerQuestion ?? DEFAULT_MINUTES_PER_QUESTION,
        studyExamDate: user?.studyExamDate ?? null,
        masteryThreshold: user?.masteryThreshold ?? 50,
    };
}

/** 转换为前端使用的计划视图（题型摘要、完成进度与耗时汇总） */
export function toStudyPlanView(plan: PlanRow, masteryThreshold: number): StudyPlanView {
    const items: StudyPlanItemView[] = [];
    let doneCount = 0;
    let plannedMinutes = 0;
    let doneMinutes = 0;
    for (const item of plan.items) {
        const question = item.errorItem;
        const reason = isStudyPlanReason(item.reason) ? item.reason : 'low_mastery';
        const done = item.done;
        if (done) doneCount++;
        plannedMinutes += item.estimatedMinutes;
        if (done) doneMinutes += item.estimatedMinutes;
        items.push({
            id: item.id,
            questionId: item.questionId,
            reason,
            estimatedMinutes: item.estimatedMinutes,
            done,
            doneAt: item.doneAt ? item.doneAt.toISOString() : null,
            sortOrder: item.sortOrder,
            carriedOver: item.carriedOver,
            question: {
                id: question.id,
                shortId: question.shortId,
                seqNo: question.seqNo,
                questionText: truncateQuestionPreview(question.questionText, 120),
                subjectId: question.subjectId,
                subjectName: question.subject?.name ?? null,
                tags: question.tags.map((tag) => tag.name),
                difficultyStars: question.difficultyStars,
                masteryStatus: masteryStatusOf(
                    question._count.practiceRecords,
                    question.masteryProbability,
                    masteryThreshold,
                ),
            },
        });
    }
    return {
        id: plan.id,
        date: plan.date,
        generatedAt: plan.generatedAt.toISOString(),
        items,
        totalCount: items.length,
        doneCount,
        plannedMinutes,
        doneMinutes,
    };
}

interface CandidateQuestionInfo {
    id: string;
    subjectId: string | null;
    masteryProbability: number | null;
    createdAt: Date;
    nextReviewAt: Date | null;
    difficultyStars: number | null;
    tags: { name: string }[];
}

const CANDIDATE_INFO_SELECT = {
    id: true,
    subjectId: true,
    masteryProbability: true,
    createdAt: true,
    nextReviewAt: true,
    difficultyStars: true,
    tags: { select: { name: true } },
} satisfies Prisma.ErrorItemSelect;

/**
 * 计算某日应生成的计划项（只读）：
 * - 先顺延之前计划中未完成且后续未完成的题；
 * - 再按到期复习、薄弱知识点、反复做错、掌握度低的综合得分选题；
 * - 按时长与题数上限截断。
 */
async function computePlanItems(
    userId: string,
    todayKey: string,
    preferences: UserStudyPreferences,
    timeZone: string,
    now: Date,
): Promise<SelectedPlanItem[]> {
    const threshold = preferences.masteryThreshold;

    const [dueEntries, weakTags, rows, wrongGroups, answeredGroups, doneItems, unfinishedPastItems] = await Promise.all([
        findDueReviewEntries(userId, { timeZone, now }),
        getWeakTagsForUser(userId, { masteryThreshold: threshold, timeZone, now, limit: 10 }),
        prisma.errorItem.findMany({
            where: accessibleErrorItemOwnerOrShareWhere(userId),
            select: CANDIDATE_INFO_SELECT,
        }),
        prisma.practiceRecord.groupBy({
            by: ['errorItemId'],
            where: { userId, result: 'wrong', errorItemId: { not: null } },
            _count: { id: true },
        }),
        prisma.practiceRecord.groupBy({
            by: ['errorItemId'],
            where: { userId, result: { not: null }, errorItemId: { not: null } },
            _count: { id: true },
        }),
        prisma.studyPlanItem.findMany({
            where: { plan: { userId, date: { lt: todayKey } }, done: true },
            select: { questionId: true },
        }),
        prisma.studyPlanItem.findMany({
            where: { plan: { userId, date: { lt: todayKey } }, done: false },
            orderBy: [{ plan: { date: 'desc' } }, { sortOrder: 'asc' }],
            select: { questionId: true, reason: true, estimatedMinutes: true },
        }),
    ]);

    const weakTagWeights = buildWeakTagWeights(weakTags);
    const wrongCountById = new Map<string, number>();
    for (const group of wrongGroups) {
        if (group.errorItemId) wrongCountById.set(group.errorItemId, group._count.id);
    }
    const answeredCountById = new Map<string, number>();
    for (const group of answeredGroups) {
        if (group.errorItemId) answeredCountById.set(group.errorItemId, group._count.id);
    }

    const infoById = new Map<string, CandidateQuestionInfo>();
    for (const row of rows) infoById.set(row.id, row);

    const dueById = new Map<string, Date | null>();
    for (const entry of dueEntries) dueById.set(entry.id, entry.plan.nextReviewAt);

    // 未完成顺延：同一题只取最近一次计划中的条目；已在任意计划中完成的题不再顺延
    const completedIds = new Set(doneItems.map((item) => item.questionId));
    const carried: { questionId: string; reason: string; estimatedMinutes: number }[] = [];
    const carriedIds = new Set<string>();
    for (const item of unfinishedPastItems) {
        if (completedIds.has(item.questionId) || carriedIds.has(item.questionId)) continue;
        carried.push(item);
        carriedIds.add(item.questionId);
    }

    const missingIds = [...new Set([...dueById.keys(), ...carriedIds])].filter((id) => !infoById.has(id));
    if (missingIds.length > 0) {
        const missing = await prisma.errorItem.findMany({
            where: { id: { in: missingIds } },
            select: CANDIDATE_INFO_SELECT,
        });
        for (const row of missing) infoById.set(row.id, row);
    }

    const toCandidate = (
        info: CandidateQuestionInfo,
        extra: Partial<PlanCandidateInput>,
    ): PlanCandidateInput => {
        const masteryProbability = info.masteryProbability;
        const masteryStatus = masteryStatusOf(answeredCountById.get(info.id) ?? 0, masteryProbability, threshold);
        return {
            id: info.id,
            tags: info.tags.map((tag) => tag.name),
            masteryProbability,
            masteryStatus,
            wrongCount: wrongCountById.get(info.id) ?? 0,
            isDue: dueById.has(info.id),
            dueAt: dueById.get(info.id) ?? info.nextReviewAt,
            createdAt: info.createdAt,
            ...extra,
        };
    };

    const candidates: PlanCandidateInput[] = [];

    for (const item of carried) {
        const info = infoById.get(item.questionId);
        if (!info) continue;
        candidates.push(toCandidate(info, {
            carriedOver: true,
            carriedReason: isStudyPlanReason(item.reason) ? item.reason : 'low_mastery',
            carriedMinutes: item.estimatedMinutes,
        }));
    }

    for (const entry of dueEntries) {
        if (carriedIds.has(entry.id)) continue;
        const info = infoById.get(entry.id);
        if (!info) continue;
        candidates.push(toCandidate(info, { isDue: true }));
    }

    for (const row of rows) {
        if (dueById.has(row.id) || carriedIds.has(row.id)) continue;
        const masteryStatus = masteryStatusOf(answeredCountById.get(row.id) ?? 0, row.masteryProbability, threshold);
        // 已掌握且未到期的题不进计划
        if (masteryStatus === 'mastered') continue;
        candidates.push(toCandidate(row, { isDue: false }));
    }

    return selectPlanItems(candidates, {
        dailyMinutes: preferences.dailyStudyMinutes,
        minutesPerQuestion: preferences.studyMinutesPerQuestion,
        maxQuestions: MAX_PLAN_QUESTIONS,
        weakTagWeights,
        examDateKey: preferences.studyExamDate,
        todayKey,
    });
}

/** 查找指定用户某天的计划详情 */
async function findPlan(userId: string, dateKey: string): Promise<PlanRow | null> {
    return prisma.studyPlan.findUnique({
        where: { userId_date: { userId, date: dateKey } },
        select: PLAN_SELECT,
    });
}

async function findPlanById(planId: string): Promise<PlanRow | null> {
    return prisma.studyPlan.findUnique({ where: { id: planId }, select: PLAN_SELECT });
}

/** 写入计划；replace=true 时替换当天已有计划 */
async function savePlan(
    userId: string,
    dateKey: string,
    selected: SelectedPlanItem[],
    replace: boolean,
): Promise<string> {
    return runSerializedTransaction(async (tx) => {
        const existing = await tx.studyPlan.findUnique({
            where: { userId_date: { userId, date: dateKey } },
            select: { id: true },
        });
        if (existing) {
            if (!replace) return existing.id;
            await tx.studyPlan.delete({ where: { id: existing.id } });
        }
        const plan = await tx.studyPlan.create({
            data: {
                userId,
                date: dateKey,
                items: {
                    create: selected.map((item) => ({
                        questionId: item.questionId,
                        reason: item.reason,
                        estimatedMinutes: item.estimatedMinutes,
                        sortOrder: item.sortOrder,
                        carriedOver: item.carriedOver,
                    })),
                },
            },
            select: { id: true },
        });
        return plan.id;
    });
}

function buildTodayResponse(
    plan: PlanRow,
    preferences: UserStudyPreferences,
    todayKey: string,
): TodayStudyPlanResponse {
    const { masteryThreshold, ...publicPreferences } = preferences;
    const examDaysLeft = publicPreferences.studyExamDate
        ? diffDateKeys(publicPreferences.studyExamDate, todayKey)
        : null;
    return {
        plan: toStudyPlanView(plan, masteryThreshold),
        preferences: publicPreferences,
        todayKey,
        examDaysLeft,
    };
}

/** 获取今日计划：已有直接返回，不重复生成 */
export async function getOrCreateTodayPlan(
    userId: string,
    { timeZone, now = new Date() }: { timeZone: string; now?: Date },
): Promise<TodayStudyPlanResponse> {
    const todayKey = formatDateTime(now, 'yyyy-MM-dd', timeZone);
    const preferences = await getUserStudyPreferences(userId);
    const existing = await findPlan(userId, todayKey);
    if (existing) return buildTodayResponse(existing, preferences, todayKey);

    const selected = await computePlanItems(userId, todayKey, preferences, timeZone, now);
    const planId = await savePlan(userId, todayKey, selected, false);
    const plan = await findPlanById(planId);
    if (!plan) throw new Error('Failed to load generated study plan');
    return buildTodayResponse(plan, preferences, todayKey);
}

/** 重新生成今日计划（清空当天旧计划项后重新选题） */
export async function regenerateTodayPlan(
    userId: string,
    { timeZone, now = new Date() }: { timeZone: string; now?: Date },
): Promise<TodayStudyPlanResponse> {
    const todayKey = formatDateTime(now, 'yyyy-MM-dd', timeZone);
    const preferences = await getUserStudyPreferences(userId);
    const selected = await computePlanItems(userId, todayKey, preferences, timeZone, now);
    const planId = await savePlan(userId, todayKey, selected, true);
    const plan = await findPlanById(planId);
    if (!plan) throw new Error('Failed to regenerate study plan');
    return buildTodayResponse(plan, preferences, todayKey);
}

/** 历史计划（默认近 7 天，按日期倒序） */
export async function getStudyPlanHistory(
    userId: string,
    { days = 7, timeZone, now = new Date() }: { days?: number; timeZone: string; now?: Date },
): Promise<StudyPlanHistoryResponse> {
    const safeDays = Math.min(30, Math.max(1, Math.floor(days) || 7));
    const todayKey = formatDateTime(now, 'yyyy-MM-dd', timeZone);
    const startKey = addDaysToDateKey(todayKey, -(safeDays - 1));
    const preferences = await getUserStudyPreferences(userId);
    const plans = await prisma.studyPlan.findMany({
        where: { userId, date: { gte: startKey, lte: todayKey } },
        orderBy: { date: 'desc' },
        select: PLAN_SELECT,
    });
    return {
        days: safeDays,
        startKey,
        endKey: todayKey,
        plans: plans.map((plan) => toStudyPlanView(plan, preferences.masteryThreshold)),
    };
}

/** 勾选/取消完成计划项；只能操作自己的计划 */
export async function setStudyPlanItemDone(
    userId: string,
    itemId: string,
    done: boolean,
    now = new Date(),
): Promise<{ id: string; questionId: string; done: boolean; doneAt: string | null } | null> {
    const existing = await prisma.studyPlanItem.findFirst({
        where: { id: itemId, plan: { userId } },
        select: { id: true },
    });
    if (!existing) return null;
    const updated = await runSerializedTransaction((tx) => tx.studyPlanItem.update({
        where: { id: itemId },
        data: { done, doneAt: done ? now : null },
        select: { id: true, questionId: true, done: true, doneAt: true },
    }));
    return {
        id: updated.id,
        questionId: updated.questionId,
        done: updated.done,
        doneAt: updated.doneAt ? updated.doneAt.toISOString() : null,
    };
}
