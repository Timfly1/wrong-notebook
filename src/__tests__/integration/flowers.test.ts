// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
}));

vi.mock("@/lib/prisma", () => ({ get prisma() { return mocks.prisma; } }));
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import {
    awardPracticeRecord,
    checkStreakAwards,
    createReward,
    FlowerServiceError,
    getFlowerRules,
    getStudentFlowerSummary,
    handleRedemption,
    manualAdjustFlowers,
    onPracticeRecordCreated,
    reconcileExamPaperAward,
    redeemReward,
    revokePracticeRecordAward,
    updateFlowerRules,
} from "@/lib/flowers/service";
import { DEFAULT_FLOWER_RULES } from "@/lib/flowers/shared";
import type { FlowerRulesConfig } from "@/lib/flowers/shared";
import { recordExamResults } from "@/lib/exam/exam-results";
import { dateInputToISOString, formatDateTime, getDayRange } from "@/lib/date-time";

const USER_ID = "flower-user-1";
const OTHER_USER_ID = "flower-user-2";
const ADMIN_ID = "flower-admin";

let database: PrismaClient;
let directory: string;

async function balanceOf(userId: string): Promise<number> {
    const result = await database.flowerTransaction.aggregate({ where: { userId }, _sum: { delta: true } });
    return result._sum.delta ?? 0;
}

async function createErrorItem(id = "item-1", userId = USER_ID) {
    return database.errorItem.create({ data: { id, userId, originalImageUrl: "" } });
}

async function createPracticeQuestion(id = "pq-1", userId = USER_ID) {
    return database.practiceQuestion.create({
        data: { id, userId, questionText: "变式题", answerText: "答案", analysis: "解析" },
    });
}

async function createPracticeRecord(data: {
    id?: string;
    userId?: string;
    errorItemId?: string;
    practiceQuestionId?: string;
    examQuestionId?: string;
    result?: string;
    source?: string;
    score?: number | null;
    createdAt?: Date;
}) {
    return database.practiceRecord.create({
        data: {
            userId: data.userId ?? USER_ID,
            errorItemId: data.errorItemId,
            practiceQuestionId: data.practiceQuestionId,
            examQuestionId: data.examQuestionId,
            result: data.result,
            isCorrect: data.result === "correct",
            source: data.source ?? "manual",
            score: data.score ?? null,
            ...(data.id ? { id: data.id } : {}),
            ...(data.createdAt ? { createdAt: data.createdAt } : {}),
        },
    });
}

async function seedExamPaper(paperId: string, questionDefs: { id: string; score: number; errorItemId?: string }[]) {
    const errorItemId = questionDefs[0]?.errorItemId ?? (await createErrorItem(`item-${paperId}`)).id;
    return database.examPaper.create({
        data: {
            id: paperId,
            userId: USER_ID,
            title: "单元测验",
            scope: "all",
            difficulty: "medium",
            requestedCount: questionDefs.length,
            subjectIds: "[]",
            questions: {
                create: questionDefs.map((question, index) => ({
                    id: question.id,
                    order: index,
                    errorItemId: question.errorItemId ?? errorItemId,
                    sourceShortId: `S${index + 1}`,
                    status: "ready",
                    questionText: "题目",
                    answerText: "答案",
                    score: question.score,
                })),
            },
        },
    });
}

beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "wrong-notebook-flowers-test-"));
    process.env.CONFIG_DIR = join(directory, "config");
    const url = `file:${join(directory, "test.db")}`;
    execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: "pipe",
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    await database.flowerTransaction.deleteMany();
    await database.flowerRedemption.deleteMany();
    await database.flowerReward.deleteMany();
    await database.flowerExamTier.deleteMany();
    await database.flowerStreakTier.deleteMany();
    await database.flowerRule.deleteMany();
    await database.practiceRecord.deleteMany();
    await database.practiceQuestion.deleteMany();
    await database.examPaper.deleteMany();
    await database.errorItem.deleteMany();
    await database.subject.deleteMany();
    await database.user.deleteMany();
    await database.user.create({ data: { id: USER_ID, email: "student@example.com", password: "x" } });
    await database.user.create({ data: { id: OTHER_USER_ID, email: "other@example.com", password: "x" } });
    await database.user.create({ data: { id: ADMIN_ID, email: "admin@example.com", password: "x", role: "admin" } });
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

function updatedConfig(patch: Partial<FlowerRulesConfig>): FlowerRulesConfig {
    return { ...DEFAULT_FLOWER_RULES, ...patch };
}

describe("小红花规则配置与自动发放", () => {
    it("首次读取初始化默认规则，管理员保存后立即生效", async () => {
        const defaults = await getFlowerRules();
        expect(defaults.reviewCorrectAmount).toBe(1);
        expect(defaults.variantCorrectAmount).toBe(2);
        expect(defaults.dailyCap).toBe(20);
        expect(defaults.examTiers).toEqual([
            { minRate: 90, amount: 10 },
            { minRate: 80, amount: 5 },
            { minRate: 60, amount: 3 },
        ]);
        expect(defaults.streakTiers).toEqual([
            { days: 3, amount: 2, enabled: true },
            { days: 7, amount: 5, enabled: true },
        ]);

        const saved = await updateFlowerRules(updatedConfig({
            reviewCorrectAmount: 3,
            dailyCap: 50,
            examTiers: [{ minRate: 90, amount: 11 }, { minRate: 80, amount: 5 }],
            streakTiers: [{ days: 5, amount: 4, enabled: true }],
        }));
        expect(saved.reviewCorrectAmount).toBe(3);
        expect(saved.dailyCap).toBe(50);
        expect(saved.examTiers).toEqual([{ minRate: 90, amount: 11 }, { minRate: 80, amount: 5 }]);
        expect(saved.streakTiers).toEqual([{ days: 5, amount: 4, enabled: true }]);
    });

    it("作答做对自动发放且同题同天幂等，变式题按独立档位发放", async () => {
        const item = await createErrorItem();
        const first = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "manual" });
        await onPracticeRecordCreated(first.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(1);

        // 同一题同一天重复记录做对不再发放
        const second = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "review" });
        await onPracticeRecordCreated(second.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(1);

        // 做错不发放
        const wrong = await createPracticeRecord({ errorItemId: item.id, result: "wrong", source: "manual" });
        await onPracticeRecordCreated(wrong.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(1);

        // 举一反三变式题答对 +2，同一变式题同天重复只计一次
        const pq = await createPracticeQuestion();
        const variant = await createPracticeRecord({ practiceQuestionId: pq.id, result: "correct", source: "practice" });
        await onPracticeRecordCreated(variant.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(3);
        const variantAgain = await createPracticeRecord({ practiceQuestionId: pq.id, result: "correct", source: "practice" });
        await onPracticeRecordCreated(variantAgain.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(3);
    });

    it("每日获取上限限制当天自动获取，超出额度部分不发", async () => {
        await updateFlowerRules(updatedConfig({ dailyCap: 3 }));
        for (let i = 0; i < 5; i += 1) {
            const item = await createErrorItem(`cap-item-${i}`);
            const record = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "manual" });
            await onPracticeRecordCreated(record.id, USER_ID);
        }
        expect(await balanceOf(USER_ID)).toBe(3);
        expect(await database.flowerTransaction.count({ where: { userId: USER_ID, type: "earn" } })).toBe(3);

        // 大额奖励超过当日剩余额度时按剩余额度部分发放
        await database.flowerTransaction.deleteMany();
        await updateFlowerRules(updatedConfig({ dailyCap: 2, variantCorrectAmount: 5 }));
        const pq = await createPracticeQuestion("pq-cap");
        const variant = await createPracticeRecord({ practiceQuestionId: pq.id, result: "correct", source: "practice" });
        await onPracticeRecordCreated(variant.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(2);
    });

    it("连续打卡达到里程碑发放一次且不重复发", async () => {
        const today = formatDateTime(new Date(), "yyyy-MM-dd", "Asia/Shanghai");
        for (let offset = 0; offset <= 2; offset += 1) {
            const date = new Date(`${today}T00:00:00Z`);
            date.setUTCDate(date.getUTCDate() - offset);
            const dayStr = formatDateTime(date, "yyyy-MM-dd", "UTC");
            await createPracticeRecord({
                userId: USER_ID,
                result: "wrong",
                source: "manual",
                createdAt: new Date(dateInputToISOString(dayStr, "Asia/Shanghai")),
            });
        }
        const awarded = await checkStreakAwards(USER_ID);
        expect(awarded).toHaveLength(1);
        expect(await balanceOf(USER_ID)).toBe(2);
        expect(await database.flowerTransaction.findFirst({ where: { userId: USER_ID, refType: "streak" } }))
            .toMatchObject({ delta: 2, type: "earn" });
        expect(await checkStreakAwards(USER_ID)).toEqual([]);
        expect(await balanceOf(USER_ID)).toBe(2);
    });
});

describe("试卷得分率奖励与改判撤销", () => {
    it("按得分率档位发放且同卷只计一次，改判降分时撤销差额", async () => {
        const item = await createErrorItem();
        await seedExamPaper("paper-1", [
            { id: "q-1", score: 100, errorItemId: item.id },
            { id: "q-2", score: 100, errorItemId: item.id },
        ]);
        const r1 = await createPracticeRecord({ examQuestionId: "q-1", result: "correct", source: "exam", score: 90 });
        await createPracticeRecord({ examQuestionId: "q-2", result: "correct", source: "exam", score: 90 });
        expect((await reconcileExamPaperAward("paper-1", USER_ID))?.delta).toBe(10);
        expect(await balanceOf(USER_ID)).toBe(10);
        // 重复结算不重复发
        await reconcileExamPaperAward("paper-1", USER_ID);
        expect(await balanceOf(USER_ID)).toBe(10);

        // 人工改判一题降到 50 分：得分率 70% 对应 3 朵，撤销 7 朵
        await database.practiceRecord.update({ where: { id: r1.id }, data: { score: 50 } });
        await reconcileExamPaperAward("paper-1", USER_ID);
        expect(await balanceOf(USER_ID)).toBe(3);

        // 再降为 25% 不达档位，撤销剩余 3 朵，余额不为负
        await database.practiceRecord.updateMany({ where: { userId: USER_ID, source: "exam" }, data: { score: 0, result: "wrong" } });
        await reconcileExamPaperAward("paper-1", USER_ID);
        expect(await balanceOf(USER_ID)).toBe(0);
    });

    it("试卷录分（recordExamResults）成功后自动触发奖励", async () => {
        const item = await createErrorItem();
        await seedExamPaper("paper-2", [{ id: "q-b", score: 100, errorItemId: item.id }]);
        const affected = await recordExamResults("paper-2", USER_ID, new Date(), [{ questionId: "q-b", result: "correct" }]);
        expect(affected).toEqual([item.id]);
        expect(await balanceOf(USER_ID)).toBe(10);
        const tx = await database.flowerTransaction.findFirst({ where: { userId: USER_ID, refType: "exam_paper" } });
        expect(tx).toMatchObject({ delta: 10, refId: "paper-2" });
    });

    it("删除/改判作答记录时撤销题目小红花，重复撤销不会扣成负数", async () => {
        const item = await createErrorItem();
        const record = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "manual" });
        expect((await awardPracticeRecord(record.id, USER_ID))?.delta).toBe(1);
        expect(await balanceOf(USER_ID)).toBe(1);
        expect((await revokePracticeRecordAward(record.id, USER_ID))?.delta).toBe(-1);
        expect(await balanceOf(USER_ID)).toBe(0);
        await revokePracticeRecordAward(record.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBe(0);

        // 余额已不足时撤销最多扣到 0
        const record2 = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "manual" });
        await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "review" });
        await database.practiceRecord.update({ where: { id: record2.id }, data: { createdAt: new Date(Date.now() + 86_400_000) } });
        // 直接发放 2 朵作为另一天记录，然后手动扣完，再撤销仍不为负
        await database.flowerTransaction.create({
            data: { userId: USER_ID, delta: 2, type: "earn", reason: "测试奖励", dedupeKey: "test:extra" },
        });
        await manualAdjustFlowers(ADMIN_ID, USER_ID, -2, "测试扣完");
        expect(await balanceOf(USER_ID)).toBe(0);
        await revokePracticeRecordAward(record.id, USER_ID);
        expect(await balanceOf(USER_ID)).toBeGreaterThanOrEqual(0);
    });
});

describe("兑换扣减、审核与余额不为负", () => {
    async function seedReward(cost = 5, stock = 2) {
        return createReward({ name: "冰淇淋", description: "文具店兑换", image: "🍦", cost, stock, isActive: true });
    }

    it("兑换扣减余额与库存，驳回退回小红花与库存", async () => {
        const reward = await seedReward(5, 2);
        await manualAdjustFlowers(ADMIN_ID, USER_ID, 10, "初始发放");
        expect(await balanceOf(USER_ID)).toBe(10);

        const { redemption, balance } = await redeemReward(USER_ID, reward.id);
        expect(balance).toBe(5);
        expect(redemption.status).toBe("pending");
        expect((await database.flowerReward.findUnique({ where: { id: reward.id } }))?.stock).toBe(1);
        expect(await balanceOf(USER_ID)).toBe(5);

        const rejected = await handleRedemption(ADMIN_ID, redemption.id, "reject", "缺货");
        expect(rejected.status).toBe("rejected");
        expect(await balanceOf(USER_ID)).toBe(10);
        expect((await database.flowerReward.findUnique({ where: { id: reward.id } }))?.stock).toBe(2);
        expect(await database.flowerTransaction.count({ where: { userId: USER_ID, type: "refund" } })).toBe(1);

        // 重复驳回报错且不会二次退回
        await expect(handleRedemption(ADMIN_ID, redemption.id, "reject")).rejects.toMatchObject({ code: "INVALID_REDEMPTION_STATUS" });
        expect(await balanceOf(USER_ID)).toBe(10);
        expect((await database.flowerReward.findUnique({ where: { id: reward.id } }))?.stock).toBe(2);
    });

    it("通过 → 待发放 → 标记已发放；状态不合法时报错", async () => {
        const reward = await seedReward(5, 2);
        await manualAdjustFlowers(ADMIN_ID, USER_ID, 10, "初始发放");
        const { redemption } = await redeemReward(USER_ID, reward.id);

        await expect(handleRedemption(ADMIN_ID, redemption.id, "deliver")).rejects.toMatchObject({ code: "INVALID_REDEMPTION_STATUS" });
        const approved = await handleRedemption(ADMIN_ID, redemption.id, "approve", "已确认");
        expect(approved.status).toBe("approved");
        expect(approved.handledBy).toBe(ADMIN_ID);
        expect(await balanceOf(USER_ID)).toBe(5);

        const delivered = await handleRedemption(ADMIN_ID, redemption.id, "deliver");
        expect(delivered.status).toBe("delivered");
        expect(await balanceOf(USER_ID)).toBe(5);
        await expect(handleRedemption(ADMIN_ID, redemption.id, "approve")).rejects.toMatchObject({ code: "INVALID_REDEMPTION_STATUS" });
    });

    it("余额不足、库存不足或已下架时无法兑换且数据不变", async () => {
        const reward = await seedReward(5, 1);
        await expect(redeemReward(USER_ID, reward.id)).rejects.toMatchObject({ code: "INSUFFICIENT_FLOWERS" });
        expect(await balanceOf(USER_ID)).toBe(0);
        expect(await database.flowerRedemption.count()).toBe(0);
        expect((await database.flowerReward.findUnique({ where: { id: reward.id } }))?.stock).toBe(1);

        await manualAdjustFlowers(ADMIN_ID, USER_ID, 20, "发放");
        // 扣完库存后第二次兑换库存不足
        await redeemReward(USER_ID, reward.id);
        await expect(redeemReward(USER_ID, reward.id)).rejects.toMatchObject({ code: "OUT_OF_STOCK" });
        expect((await database.flowerReward.findUnique({ where: { id: reward.id } }))?.stock).toBe(0);

        const inactive = await database.flowerReward.create({ data: { name: "下架奖品", cost: 1, stock: 5, isActive: false } });
        await expect(redeemReward(USER_ID, inactive.id)).rejects.toMatchObject({ code: "REWARD_INACTIVE" });
        expect(await balanceOf(USER_ID)).toBe(15);
    });

    it("手动扣除不能超过余额，余额保持不为负", async () => {
        await manualAdjustFlowers(ADMIN_ID, USER_ID, 3, "发放");
        await expect(manualAdjustFlowers(ADMIN_ID, USER_ID, -4, "扣除")).rejects.toMatchObject({ code: "INSUFFICIENT_FLOWERS" });
        expect(await balanceOf(USER_ID)).toBe(3);
        const adjusted = await manualAdjustFlowers(ADMIN_ID, USER_ID, -3, "扣除");
        expect(adjusted.balance).toBe(0);
        expect(adjusted.transaction).toMatchObject({ delta: -3, type: "adjust", operatorId: ADMIN_ID, reason: "扣除" });
    });

    it("并发兑换不会超扣余额或超卖库存", async () => {
        const reward = await seedReward(3, 5);
        await manualAdjustFlowers(ADMIN_ID, USER_ID, 10, "发放");
        const results = await Promise.allSettled(Array.from({ length: 4 }, () => redeemReward(USER_ID, reward.id)));
        const fulfilled = results.filter((result) => result.status === "fulfilled");
        expect(fulfilled).toHaveLength(3);
        expect(await balanceOf(USER_ID)).toBe(1);
        expect((await database.flowerReward.findUnique({ where: { id: reward.id } }))?.stock).toBe(2);
        expect(await database.flowerRedemption.count({ where: { userId: USER_ID } })).toBe(3);
    });

    it("并发触发同一题同天发放不会重复记账", async () => {
        const item = await createErrorItem();
        const recordA = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "manual" });
        const recordB = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "review" });
        await Promise.all([
            onPracticeRecordCreated(recordA.id, USER_ID),
            onPracticeRecordCreated(recordB.id, USER_ID),
        ]);
        expect(await balanceOf(USER_ID)).toBe(1);
    });

    it("学生概览返回余额、今日已获、明细、奖品柜与兑换记录", async () => {
        const reward = await seedReward(2, 3);
        await manualAdjustFlowers(ADMIN_ID, USER_ID, 6, "奖励");
        // 手动发放不占今日自动上限，今日已获为 0
        const { redemption } = await redeemReward(USER_ID, reward.id);
        const summary = await getStudentFlowerSummary(USER_ID);
        expect(summary.balance).toBe(4);
        expect(summary.todayEarned).toBe(0);
        expect(summary.dailyCap).toBe(20);
        expect(summary.rewards).toHaveLength(1);
        expect(summary.rewards[0]).toMatchObject({ name: "冰淇淋", cost: 2, stock: 2 });
        expect(summary.transactions.map((item) => item.delta)).toEqual([-2, 6]);
        expect(summary.redemptions).toHaveLength(1);
        expect(summary.redemptions[0]).toMatchObject({ id: redemption.id, status: "pending" });

        // 今日自动获得计入今日已获
        const item = await createErrorItem();
        const record = await createPracticeRecord({ errorItemId: item.id, result: "correct", source: "manual" });
        await onPracticeRecordCreated(record.id, USER_ID);
        const afterEarn = await getStudentFlowerSummary(USER_ID);
        expect(afterEarn.balance).toBe(5);
        expect(afterEarn.todayEarned).toBe(1);
        // 今日时间范围与日期统计一致
        const { start, end } = getDayRange(new Date(), "Asia/Shanghai");
        expect(end.getTime()).toBeGreaterThan(start.getTime());
    });

    it("兑换与调整的错误类型可被路由层映射", async () => {
        const error = await redeemReward(USER_ID, "missing-reward").catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(FlowerServiceError);
        expect(error).toMatchObject({ code: "REWARD_NOT_FOUND", status: 404 });
    });
});
