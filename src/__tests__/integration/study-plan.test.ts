// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    session: { user: { id: 'user-1', email: 'plan-test@example.com', role: 'user' }, expires: '2099-01-01' },
}));

vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.prisma; } }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => mocks.session) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { GET as GET_PLAN } from '@/app/api/study-plan/route';
import { POST as REGENERATE_PLAN } from '@/app/api/study-plan/regenerate/route';
import { GET as GET_HISTORY } from '@/app/api/study-plan/history/route';
import { PATCH as PATCH_ITEM } from '@/app/api/study-plan/items/[id]/route';
import { GET as GET_WEEKLY } from '@/app/api/stats/weekly-report/route';
import { PATCH as PATCH_USER } from '@/app/api/user/route';
import { formatDateTime, getDayRange } from '@/lib/date-time';
import { addDaysToDateKey } from '@/lib/study-plan/core';
import type { StudyPlanHistoryResponse, TodayStudyPlanResponse, WeeklyReportResponse } from '@/lib/study-plan/types';

let database: PrismaClient;
let directory: string;
const EMAIL = 'plan-test@example.com';
const TZ = 'Asia/Shanghai';

function todayKey(): string {
    return formatDateTime(new Date(), 'yyyy-MM-dd', TZ);
}

async function seedUser(overrides: Record<string, unknown> = {}) {
    return database.user.create({
        data: {
            id: 'user-1',
            email: EMAIL,
            password: 'test-only',
            masteryThreshold: 50,
            dailyStudyMinutes: 15,
            studyMinutesPerQuestion: 3,
            ...overrides,
        },
    });
}

async function seedSubject() {
    return database.subject.create({ data: { id: 'math', name: '数学', stage: 'junior_high', subjectKey: 'math', userId: 'user-1' } });
}

async function seedTag(id: string, name: string) {
    return database.knowledgeTag.create({ data: { id, name, subject: 'math', userId: 'user-1' } });
}

async function seedErrorItem(options: {
    id: string;
    questionText?: string;
    masteryProbability?: number | null;
    tags?: string[];
    nextReviewAt?: Date | null;
    reviewStage?: number | null;
    createdAt?: Date;
    masteryEvaluatedAt?: Date | null;
}) {
    return database.errorItem.create({
        data: {
            id: options.id,
            userId: 'user-1',
            subjectId: 'math',
            originalImageUrl: '',
            questionText: options.questionText ?? `题目 ${options.id}`,
            difficultyStars: 3,
            masteryProbability: options.masteryProbability ?? 0.2,
            masteryEvaluatedAt: options.masteryEvaluatedAt ?? null,
            nextReviewAt: options.nextReviewAt ?? null,
            reviewStage: options.reviewStage ?? null,
            reviewTimeZone: TZ,
            createdAt: options.createdAt ?? new Date(),
            tags: options.tags?.length ? { connect: options.tags.map((id) => ({ id })) } : undefined,
        },
    });
}

async function seedPractice(options: { userId?: string; errorItemId: string; result: 'correct' | 'wrong' | 'not_attempted'; createdAt?: Date; source?: string }) {
    return database.practiceRecord.create({
        data: {
            userId: options.userId ?? 'user-1',
            errorItemId: options.errorItemId,
            subject: 'math',
            difficulty: 'medium',
            result: options.result,
            isCorrect: options.result === 'correct',
            source: options.source ?? 'practice',
            createdAt: options.createdAt ?? new Date(),
        },
    });
}

async function resetData() {
    await database.studyPlanItem.deleteMany();
    await database.studyPlan.deleteMany();
    await database.practiceRecord.deleteMany();
    await database.reviewSchedule.deleteMany();
    await database.errorItem.deleteMany();
    await database.knowledgeTag.deleteMany();
    await database.subject.deleteMany();
    await database.user.deleteMany();
    mocks.session = { user: { id: 'user-1', email: EMAIL, role: 'user' }, expires: '2099-01-01' };
}

const getPlan = () => GET_PLAN(new Request('http://localhost/api/study-plan'));
const regeneratePlan = () => REGENERATE_PLAN(new Request('http://localhost/api/study-plan/regenerate', { method: 'POST' }));
const getHistory = (query = '') => GET_HISTORY(new Request(`http://localhost/api/study-plan/history${query}`));
const patchItem = (id: string, body: unknown) => PATCH_ITEM(
    new Request(`http://localhost/api/study-plan/items/${id}`, { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    { params: Promise.resolve({ id }) },
);
const getWeekly = (query = '') => GET_WEEKLY(new Request(`http://localhost/api/stats/weekly-report${query}`));

beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-plan-test-'));
    process.env.CONFIG_DIR = join(directory, 'config');
    const url = `file:${join(directory, 'test.db')}`;
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    await resetData();
});

afterAll(async () => {
    delete process.env.CONFIG_DIR;
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('每日学习计划 API（真实 SQLite）', () => {
    it('生成今日计划：到期优先、薄弱知识点加权、已掌握未到期不入计划，已有计划不重复生成', async () => {
        await seedUser({ studyExamDate: addDaysToDateKey(todayKey(), 5) });
        await seedSubject();
        await seedTag('tag-eq', '方程');
        await seedTag('tag-geo', '几何');

        const yesterdayStart = getDayRange(new Date(), TZ, -1).start;
        // 到期题（即使已掌握也进入到期复习）
        await seedErrorItem({
            id: 'due',
            masteryProbability: 0.95,
            nextReviewAt: yesterdayStart,
            reviewStage: 2,
        });
        await seedPractice({ errorItemId: 'due', result: 'correct', createdAt: new Date(Date.now() - 2 * 86_400_000) });
        // 薄弱知识点 Top1：方程（2 题未掌握）
        await seedErrorItem({ id: 'weak-1', tags: ['tag-eq'], masteryProbability: 0.1 });
        await seedErrorItem({ id: 'weak-2', tags: ['tag-eq'], masteryProbability: 0.15 });
        // 薄弱知识点第二：几何（1 题）
        await seedErrorItem({ id: 'geo-1', tags: ['tag-geo'], masteryProbability: 0.3 });
        // 反复做错（3 次做错、无薄弱标签）
        await seedErrorItem({ id: 'mistake', masteryProbability: 0.3 });
        await seedPractice({ errorItemId: 'mistake', result: 'wrong', createdAt: new Date(Date.now() - 3 * 86_400_000) });
        await seedPractice({ errorItemId: 'mistake', result: 'wrong', createdAt: new Date(Date.now() - 2 * 86_400_000) });
        await seedPractice({ errorItemId: 'mistake', result: 'wrong', createdAt: new Date(Date.now() - 1 * 86_400_000) });
        // 已掌握且未到期：不应进入计划
        await seedErrorItem({ id: 'mastered', masteryProbability: 0.95, nextReviewAt: getDayRange(new Date(), TZ, 5).start });
        await seedPractice({ errorItemId: 'mastered', result: 'correct', createdAt: new Date(Date.now() - 3 * 86_400_000) });

        const response = await getPlan();
        expect(response.status).toBe(200);
        const data = await response.json() as TodayStudyPlanResponse;

        expect(data.todayKey).toBe(todayKey());
        expect(data.plan.date).toBe(todayKey());
        expect(data.preferences).toEqual({ dailyStudyMinutes: 15, studyMinutesPerQuestion: 3, studyExamDate: addDaysToDateKey(todayKey(), 5) });
        expect(data.examDaysLeft).toBe(5);
        // 15 分钟 / 3 分钟 = 最多 5 题
        expect(data.plan.totalCount).toBe(5);
        expect(data.plan.plannedMinutes).toBe(15);
        const ids = data.plan.items.map((item) => item.questionId);
        expect(ids[0]).toBe('due');
        expect(ids).toContain('weak-1');
        expect(ids).toContain('weak-2');
        expect(ids).not.toContain('mastered');
        expect(data.plan.items[0].reason).toBe('due');
        expect(data.plan.items.find((item) => item.questionId === 'weak-1')?.reason).toBe('weak');
        expect(data.plan.items.find((item) => item.questionId === 'mistake')?.reason).toBe('mistake');
        const weak1 = data.plan.items.find((item) => item.questionId === 'weak-1');
        expect(weak1?.question.subjectName).toBe('数学');
        expect(weak1?.question.tags).toContain('方程');
        expect(weak1?.estimatedMinutes).toBe(3);

        // 再次访问直接返回同一份计划，不重复生成
        const again = await getPlan();
        const againData = await again.json() as TodayStudyPlanResponse;
        expect(againData.plan.id).toBe(data.plan.id);
        expect(againData.plan.items.map((item) => item.id)).toEqual(data.plan.items.map((item) => item.id));
        expect(await database.studyPlan.count()).toBe(1);

        // 勾选完成并记录完成时间
        const firstItem = data.plan.items[0];
        const patchResponse = await patchItem(firstItem.id, { done: true });
        expect(patchResponse.status).toBe(200);
        const updated = await patchResponse.json() as { done: boolean; doneAt: string | null };
        expect(updated.done).toBe(true);
        expect(updated.doneAt).toBeTruthy();
        const stored = await database.studyPlanItem.findUniqueOrThrow({ where: { id: firstItem.id } });
        expect(stored.done).toBe(true);
        expect(stored.doneAt).toBeInstanceOf(Date);

        // 取消完成
        const undo = await patchItem(firstItem.id, { done: false });
        expect((await undo.json() as { done: boolean; doneAt: string | null })).toMatchObject({ done: false, doneAt: null });

        // 其他用户不能修改该计划项
        await database.user.create({ data: { id: 'user-2', email: 'other@example.com', password: 'x' } });
        mocks.session = { user: { id: 'user-2', email: 'other@example.com', role: 'user' }, expires: '2099-01-01' };
        const forbidden = await patchItem(firstItem.id, { done: true });
        expect(forbidden.status).toBe(404);
        mocks.session = { user: { id: 'user-1', email: EMAIL, role: 'user' }, expires: '2099-01-01' };

        // 重新生成替换今日计划并清空完成状态
        await patchItem(firstItem.id, { done: true });
        const regenerated = await regeneratePlan();
        expect(regenerated.status).toBe(200);
        const regeneratedData = await regenerated.json() as TodayStudyPlanResponse;
        expect(regeneratedData.plan.date).toBe(todayKey());
        expect(regeneratedData.plan.doneCount).toBe(0);
        expect(await database.studyPlan.count()).toBe(1);
        expect(regeneratedData.plan.items.some((item) => item.questionId === 'due')).toBe(true);
    });

    it('未完成的计划项自动顺延到次日，已完成项不顺延，历史计划可查', async () => {
        await seedUser();
        await seedSubject();
        await seedTag('tag-eq', '方程');
        await seedErrorItem({ id: 'carried', tags: ['tag-eq'], masteryProbability: 0.2 });
        await seedErrorItem({ id: 'finished', masteryProbability: 0.95, nextReviewAt: getDayRange(new Date(), TZ, 5).start });
        await seedPractice({ errorItemId: 'finished', result: 'correct', createdAt: new Date(Date.now() - 3 * 86_400_000) });

        const yesterdayKey = addDaysToDateKey(todayKey(), -1);
        const pastDate = new Date(Date.now() - 2 * 86_400_000);
        const oldPlan = await database.studyPlan.create({
            data: {
                userId: 'user-1',
                date: yesterdayKey,
                items: {
                    create: [
                        { questionId: 'carried', reason: 'weak', estimatedMinutes: 4, done: false, sortOrder: 0, createdAt: pastDate },
                        { questionId: 'finished', reason: 'due', estimatedMinutes: 3, done: true, doneAt: pastDate, sortOrder: 1, createdAt: pastDate },
                    ],
                },
            },
        });

        const response = await getPlan();
        expect(response.status).toBe(200);
        const data = await response.json() as TodayStudyPlanResponse;
        const carriedItem = data.plan.items.find((item) => item.questionId === 'carried');
        expect(carriedItem).toMatchObject({ carriedOver: true, reason: 'weak', estimatedMinutes: 4, done: false });
        const finishedItem = data.plan.items.find((item) => item.questionId === 'finished');
        expect(finishedItem).toBeUndefined();
        // 原计划仍保留在历史中
        expect(await database.studyPlanItem.count({ where: { planId: oldPlan.id } })).toBe(2);

        const historyResponse = await getHistory('?days=7');
        expect(historyResponse.status).toBe(200);
        const history = await historyResponse.json() as StudyPlanHistoryResponse;
        expect(history.days).toBe(7);
        expect(history.plans.map((plan) => plan.date)).toEqual([todayKey(), yesterdayKey]);
        expect(history.plans[0].items.some((item) => item.questionId === 'carried' && item.carriedOver)).toBe(true);
        expect(history.plans[1].id).toBe(oldPlan.id);

        const invalid = await getHistory('?days=0');
        expect(invalid.status).toBe(400);
    });

    it('偏好设置通过 /api/user 读写并校验考试日期', async () => {
        await seedUser();
        const update = await PATCH_USER(new Request('http://localhost/api/user', {
            method: 'PATCH',
            body: JSON.stringify({ dailyStudyMinutes: 45, studyMinutesPerQuestion: 4, studyExamDate: '2027-06-20' }),
            headers: { 'Content-Type': 'application/json' },
        }));
        expect(update.status).toBe(200);
        expect(await update.json()).toMatchObject({ dailyStudyMinutes: 45, studyMinutesPerQuestion: 4, studyExamDate: '2027-06-20' });

        const clear = await PATCH_USER(new Request('http://localhost/api/user', {
            method: 'PATCH',
            body: JSON.stringify({ studyExamDate: null }),
            headers: { 'Content-Type': 'application/json' },
        }));
        expect(clear.status).toBe(200);
        expect((await clear.json() as { studyExamDate: string | null }).studyExamDate).toBeNull();

        const invalidDate = await PATCH_USER(new Request('http://localhost/api/user', {
            method: 'PATCH',
            body: JSON.stringify({ studyExamDate: '2026-02-30' }),
            headers: { 'Content-Type': 'application/json' },
        }));
        expect(invalidDate.status).toBe(400);
    });
});

describe('学习周报 API（真实 SQLite）', () => {
    it('聚合近 7 天数据、对比上周并生成 Top3 薄弱点与 3 条建议', async () => {
        await seedUser({ dailyStudyMinutes: 30 });
        await seedSubject();
        await seedTag('tag-eq', '方程');
        await seedTag('tag-geo', '几何');

        const now = new Date();
        const twoDaysAgo = new Date(now.getTime() - 2 * 86_400_000);
        const nineDaysAgo = new Date(now.getTime() - 9 * 86_400_000);

        // 本周新增 2 题，上周 1 题
        await seedErrorItem({ id: 'w-1', tags: ['tag-eq'], masteryProbability: 0.1, createdAt: twoDaysAgo, masteryEvaluatedAt: twoDaysAgo });
        await seedErrorItem({ id: 'w-2', tags: ['tag-eq', 'tag-geo'], masteryProbability: 0.8, createdAt: twoDaysAgo, masteryEvaluatedAt: twoDaysAgo });
        await seedErrorItem({ id: 'p-1', tags: ['tag-geo'], masteryProbability: 0.2, createdAt: nineDaysAgo });
        // 让 w-2 有作答记录（视为已掌握），该记录放在统计窗口之外不影响练习次数
        await seedPractice({ errorItemId: 'w-2', result: 'correct', createdAt: new Date(now.getTime() - 20 * 86_400_000) });

        // 本周练习 2 次（1 对 1 错），上周 1 次做对
        await seedPractice({ errorItemId: 'w-1', result: 'correct', createdAt: twoDaysAgo });
        await seedPractice({ errorItemId: 'w-1', result: 'wrong', createdAt: twoDaysAgo });
        await seedPractice({ errorItemId: 'p-1', result: 'correct', createdAt: nineDaysAgo });

        // 本周计划：2 项完成 1 项
        await database.studyPlan.create({
            data: {
                userId: 'user-1',
                date: todayKey(),
                items: {
                    create: [
                        { questionId: 'w-1', reason: 'weak', estimatedMinutes: 3, done: true, doneAt: now, sortOrder: 0 },
                        { questionId: 'w-2', reason: 'due', estimatedMinutes: 3, done: false, sortOrder: 1 },
                    ],
                },
            },
        });

        const response = await getWeekly();
        expect(response.status).toBe(200);
        const report = await response.json() as WeeklyReportResponse;

        expect(report.offset).toBe(0);
        expect(report.endKey).toBe(todayKey());
        expect(report.days).toHaveLength(7);
        expect(report.metrics.newErrorCount).toBe(2);
        expect(report.metrics.practiceCount).toBe(2);
        expect(report.metrics.correctCount).toBe(1);
        expect(report.metrics.wrongCount).toBe(1);
        expect(report.metrics.correctRate).toBe(0.5);
        expect(report.metrics.newlyMasteredCount).toBe(1);
        expect(report.metrics.newlyMasteredTagCount).toBe(2);
        expect(report.metrics.planTotalItems).toBe(2);
        expect(report.metrics.planDoneItems).toBe(1);
        expect(report.metrics.planCompletionRate).toBe(0.5);
        expect(report.previous.newErrorCount).toBe(1);
        expect(report.previous.practiceCount).toBe(1);
        expect(report.previous.newlyMasteredCount).toBe(0);
        expect(report.deltas.newErrorCount).toBe(1);
        expect(report.deltas.practiceCount).toBe(1);
        expect(report.deltas.newlyMasteredCount).toBe(1);
        expect(report.deltas.correctRate).toBeCloseTo(-0.5);
        expect(report.topWeakTags[0]).toMatchObject({ tag: '方程', unmastered: 1, total: 2 });
        expect(report.topWeakTags.length).toBeLessThanOrEqual(3);
        expect(report.suggestions).toHaveLength(3);
        expect(report.suggestions[0]).toContain('方程');
        expect(report.checkinDays).toBeGreaterThanOrEqual(1);

        // 上一周：范围前移 7 天，指标按上一周聚合
        const previousResponse = await getWeekly('?weekOffset=1');
        expect(previousResponse.status).toBe(200);
        const previousReport = await previousResponse.json() as WeeklyReportResponse;
        expect(previousReport.offset).toBe(1);
        expect(previousReport.endKey).toBe(addDaysToDateKey(todayKey(), -7));
        expect(previousReport.metrics.newErrorCount).toBe(1);
        expect(previousReport.metrics.practiceCount).toBe(1);
        expect(previousReport.metrics.correctRate).toBe(1);

        const invalid = await getWeekly('?weekOffset=abc');
        expect(invalid.status).toBe(400);
    });

    it('没有数据时返回空周报而不是报错', async () => {
        await seedUser();
        const response = await getWeekly();
        expect(response.status).toBe(200);
        const report = await response.json() as WeeklyReportResponse;
        expect(report.metrics.newErrorCount).toBe(0);
        expect(report.metrics.correctRate).toBeNull();
        expect(report.metrics.planCompletionRate).toBeNull();
        expect(report.topWeakTags).toEqual([]);
        expect(report.suggestions).toHaveLength(3);
        expect(report.checkinDays).toBe(0);
    });
});
