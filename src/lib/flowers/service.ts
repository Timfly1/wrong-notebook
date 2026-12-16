import "server-only";

import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime, getDayRange } from "@/lib/date-time";
import { accessibleErrorItemOwnerOrShareWhere } from "@/lib/notebook-access";
import { EXCLUDE_DUPLICATE_IMPORT } from "@/lib/stats/stats-filter";
import { computeCurrentStreak } from "@/lib/stats/stats-streak";
import {
    DEFAULT_FLOWER_RULES,
    MAX_REWARD_COST,
    MAX_REWARD_DESCRIPTION_LENGTH,
    MAX_REWARD_IMAGE_LENGTH,
    MAX_REWARD_NAME_LENGTH,
    MAX_REWARD_STOCK,
    computeExamScoreRate,
    formatScoreRate,
    selectExamTier,
} from "@/lib/flowers/shared";
import type {
    AdminFlowerStudent,
    FlowerRedemptionStatus,
    FlowerRedemptionView,
    FlowerRewardView,
    FlowerRulesConfig,
    FlowerRulesResponse,
    FlowerTransactionType,
    FlowerTransactionView,
    StudentFlowerSummary,
} from "@/lib/flowers/shared";

const RULE_ID = "default";

type DbClient = PrismaClient | Prisma.TransactionClient;

/** 业务错误：路由层据此返回明确的错误码与状态码 */
export class FlowerServiceError extends Error {
    constructor(
        public readonly code: string,
        public readonly status: number = 400,
        message?: string,
    ) {
        super(message ?? code);
        this.name = "FlowerServiceError";
    }
}

function isUniqueConflict(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}

function toTransactionView(row: {
    id: string;
    delta: number;
    type: string;
    reason: string;
    refType: string | null;
    refId: string | null;
    operatorId: string | null;
    createdAt: Date;
}): FlowerTransactionView {
    return {
        id: row.id,
        delta: row.delta,
        type: row.type as FlowerTransactionType,
        reason: row.reason,
        refType: row.refType,
        refId: row.refId,
        operatorId: row.operatorId,
        createdAt: row.createdAt.toISOString(),
    };
}

function toRewardView(row: {
    id: string;
    name: string;
    description: string | null;
    image: string | null;
    cost: number;
    stock: number;
    isActive: boolean;
    createdAt?: Date;
    updatedAt?: Date;
}): FlowerRewardView {
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        image: row.image,
        cost: row.cost,
        stock: row.stock,
        isActive: row.isActive,
        ...(row.createdAt ? { createdAt: row.createdAt.toISOString() } : {}),
        ...(row.updatedAt ? { updatedAt: row.updatedAt.toISOString() } : {}),
    };
}

function toRedemptionView(row: {
    id: string;
    userId: string;
    rewardId: string | null;
    rewardName: string;
    cost: number;
    status: string;
    note: string | null;
    handledBy: string | null;
    handledAt: Date | null;
    createdAt: Date;
}): FlowerRedemptionView {
    return {
        id: row.id,
        userId: row.userId,
        rewardId: row.rewardId,
        rewardName: row.rewardName,
        cost: row.cost,
        status: row.status as FlowerRedemptionStatus,
        note: row.note,
        handledBy: row.handledBy,
        handledAt: row.handledAt ? row.handledAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

/** 读取全站小红花规则；首次访问且数据库中没有任何规则行时初始化默认规则与档位 */
export async function getFlowerRules(): Promise<FlowerRulesResponse> {
    let rule = await prisma.flowerRule.findUnique({ where: { id: RULE_ID } });
    if (!rule) {
        await runSerializedTransaction(async (tx) => {
            const existing = await tx.flowerRule.findUnique({ where: { id: RULE_ID } });
            if (existing) return;
            await tx.flowerRule.create({
                data: {
                    id: RULE_ID,
                    reviewCorrectEnabled: DEFAULT_FLOWER_RULES.reviewCorrectEnabled,
                    reviewCorrectAmount: DEFAULT_FLOWER_RULES.reviewCorrectAmount,
                    variantCorrectEnabled: DEFAULT_FLOWER_RULES.variantCorrectEnabled,
                    variantCorrectAmount: DEFAULT_FLOWER_RULES.variantCorrectAmount,
                    dailyCap: DEFAULT_FLOWER_RULES.dailyCap,
                },
            });
            for (const tier of DEFAULT_FLOWER_RULES.examTiers) {
                await tx.flowerExamTier.create({ data: { minRate: tier.minRate, amount: tier.amount } });
            }
            for (const tier of DEFAULT_FLOWER_RULES.streakTiers) {
                await tx.flowerStreakTier.create({ data: { days: tier.days, amount: tier.amount, enabled: tier.enabled } });
            }
        });
        rule = await prisma.flowerRule.findUnique({ where: { id: RULE_ID } });
    }
    if (!rule) {
        const { examTiers, streakTiers, ...rest } = DEFAULT_FLOWER_RULES;
        return { ...rest, examTiers: [...examTiers], streakTiers: [...streakTiers] };
    }
    const [examTiers, streakTiers] = await Promise.all([
        prisma.flowerExamTier.findMany({ orderBy: [{ minRate: "desc" }, { id: "asc" }] }),
        prisma.flowerStreakTier.findMany({ orderBy: [{ days: "asc" }, { id: "asc" }] }),
    ]);
    return {
        reviewCorrectEnabled: rule.reviewCorrectEnabled,
        reviewCorrectAmount: rule.reviewCorrectAmount,
        variantCorrectEnabled: rule.variantCorrectEnabled,
        variantCorrectAmount: rule.variantCorrectAmount,
        dailyCap: rule.dailyCap,
        examTiers: examTiers.map(({ minRate, amount }) => ({ minRate, amount })),
        streakTiers: streakTiers.map(({ days, amount, enabled }) => ({ days, amount, enabled })),
        updatedAt: rule.updatedAt.toISOString(),
    };
}

/** 管理员保存规则与档位：整体替换档位列表，保存后立即生效 */
export async function updateFlowerRules(config: FlowerRulesConfig): Promise<FlowerRulesResponse> {
    await runSerializedTransaction(async (tx) => {
        await tx.flowerRule.upsert({
            where: { id: RULE_ID },
            create: {
                id: RULE_ID,
                reviewCorrectEnabled: config.reviewCorrectEnabled,
                reviewCorrectAmount: config.reviewCorrectAmount,
                variantCorrectEnabled: config.variantCorrectEnabled,
                variantCorrectAmount: config.variantCorrectAmount,
                dailyCap: config.dailyCap,
            },
            update: {
                reviewCorrectEnabled: config.reviewCorrectEnabled,
                reviewCorrectAmount: config.reviewCorrectAmount,
                variantCorrectEnabled: config.variantCorrectEnabled,
                variantCorrectAmount: config.variantCorrectAmount,
                dailyCap: config.dailyCap,
            },
        });
        await tx.flowerExamTier.deleteMany({});
        for (const tier of config.examTiers) {
            await tx.flowerExamTier.create({ data: { minRate: tier.minRate, amount: tier.amount } });
        }
        await tx.flowerStreakTier.deleteMany({});
        for (const tier of config.streakTiers) {
            await tx.flowerStreakTier.create({
                data: { days: tier.days, amount: tier.amount, enabled: tier.enabled },
            });
        }
    });
    return getFlowerRules();
}

async function sumDelta(userId: string, client: DbClient): Promise<number> {
    const result = await client.flowerTransaction.aggregate({
        where: { userId },
        _sum: { delta: true },
    });
    return result._sum.delta ?? 0;
}

async function sumTodayEarned(userId: string, client: DbClient, now: Date): Promise<number> {
    const { start, end } = getDayRange(now, getAppTimeZone());
    const result = await client.flowerTransaction.aggregate({
        where: {
            userId,
            type: "earn",
            delta: { gt: 0 },
            createdAt: { gte: start, lt: end },
        },
        _sum: { delta: true },
    });
    return result._sum.delta ?? 0;
}

/** 在写入事务内按每日上限裁剪本次自动发放的朵数 */
async function applyDailyCap(
    userId: string,
    amount: number,
    dailyCap: number,
    client: DbClient,
    now: Date,
): Promise<number> {
    if (amount <= 0) return 0;
    if (dailyCap <= 0) return amount;
    const earned = await sumTodayEarned(userId, client, now);
    const remaining = Math.max(0, dailyCap - earned);
    return Math.min(amount, remaining);
}

interface AwardEarnInput {
    userId: string;
    amount: number;
    dailyCap: number;
    reason: string;
    refType: string;
    refId: string | null;
    dedupeKey: string;
    now?: Date;
}

/**
 * 幂等发放自动获取的小红花：同一 dedupeKey 只发一次；发放时检查每日上限，达到上限按剩余额度部分发放。
 * 放入串行写事务并以唯一 dedupeKey 兜底并发重复。
 */
async function awardEarn(input: AwardEarnInput): Promise<FlowerTransactionView | null> {
    if (input.amount <= 0) return null;
    const now = input.now ?? new Date();
    try {
        const created = await runSerializedTransaction(async (tx) => {
            const existing = await tx.flowerTransaction.findUnique({ where: { dedupeKey: input.dedupeKey } });
            if (existing) return null;
            const delta = await applyDailyCap(input.userId, input.amount, input.dailyCap, tx, now);
            if (delta <= 0) return null;
            return tx.flowerTransaction.create({
                data: {
                    userId: input.userId,
                    delta,
                    type: "earn",
                    reason: input.reason,
                    refType: input.refType,
                    refId: input.refId,
                    dedupeKey: input.dedupeKey,
                    createdAt: now,
                },
            });
        });
        return created ? toTransactionView(created) : null;
    } catch (error) {
        if (isUniqueConflict(error)) return null;
        throw error;
    }
}

/**
 * 作答记录创建后发放：错题复习/重做做对按规则 1 发，举一反三/变式题答对按规则 2 发；
 * 同一题同一学生每天只计一次；考试作答不走这里，由试卷得分率统一奖励。
 */
export async function awardPracticeRecord(recordId: string, userId: string): Promise<FlowerTransactionView | null> {
    const record = await prisma.practiceRecord.findUnique({
        where: { id: recordId },
        select: {
            id: true,
            userId: true,
            source: true,
            result: true,
            isCorrect: true,
            practiceQuestionId: true,
            errorItemId: true,
            examQuestionId: true,
            createdAt: true,
        },
    });
    if (!record || record.userId !== userId) return null;
    if (record.examQuestionId || record.source === "exam" || record.source === "duplicate_import") return null;
    if (record.result !== "correct" && record.isCorrect !== true) return null;

    const rules = await getFlowerRules();
    const dayKey = formatDateTime(record.createdAt, "yyyy-MM-dd", getAppTimeZone());
    const isVariant = Boolean(record.practiceQuestionId) || record.source === "practice";
    if (isVariant) {
        if (!rules.variantCorrectEnabled || rules.variantCorrectAmount <= 0) return null;
        const questionKey = record.practiceQuestionId ?? record.errorItemId ?? record.id;
        return awardEarn({
            userId,
            amount: rules.variantCorrectAmount,
            dailyCap: rules.dailyCap,
            reason: "举一反三答对",
            refType: "practice_record",
            refId: record.id,
            dedupeKey: `earn:variant:${userId}:${questionKey}:${dayKey}`,
        });
    }
    if (!rules.reviewCorrectEnabled || rules.reviewCorrectAmount <= 0) return null;
    const questionKey = record.errorItemId ?? record.id;
    return awardEarn({
        userId,
        amount: rules.reviewCorrectAmount,
        dailyCap: rules.dailyCap,
        reason: "错题复习/重做做对",
        refType: "practice_record",
        refId: record.id,
        dedupeKey: `earn:review:${userId}:${questionKey}:${dayKey}`,
    });
}

/** 撤销某条作答记录对应的小红花：记一条负流水，余额不足时最多扣到 0，保证余额不为负 */
export async function revokePracticeRecordAward(recordId: string, userId: string): Promise<FlowerTransactionView | null> {
    const result = await runSerializedTransaction(async (tx) => {
        const earn = await tx.flowerTransaction.findFirst({
            where: { userId, type: "earn", refType: "practice_record", refId: recordId, delta: { gt: 0 } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        if (!earn) return null;
        const revokeKey = `revoke:practice_record:${earn.id}`;
        const existing = await tx.flowerTransaction.findUnique({ where: { dedupeKey: revokeKey } });
        if (existing) return existing;
        const balance = await sumDelta(userId, tx);
        const amount = Math.max(0, Math.min(earn.delta, balance));
        return tx.flowerTransaction.create({
            data: {
                userId,
                delta: -amount,
                type: "adjust",
                reason: `撤销奖励：${earn.reason}`,
                refType: "practice_record_revoke",
                refId: recordId,
                dedupeKey: revokeKey,
            },
        });
    });
    return result ? toTransactionView(result) : null;
}

/**
 * 按试卷当前得分率同步奖励：首次达到档位时按档位发放一次（同卷只计一次，受每日上限约束）；
 * 人工改判/删除作答导致得分率降档时撤销差额，保证不重复发、也不保留虚高奖励。
 */
export async function reconcileExamPaperAward(paperId: string, userId: string): Promise<FlowerTransactionView | null> {
    const rules = await getFlowerRules();
    try {
        const result = await runSerializedTransaction(async (tx) => {
            const paper = await tx.examPaper.findUnique({
                where: { id: paperId },
                select: {
                    userId: true,
                    title: true,
                    questions: {
                        where: { status: "ready" },
                        select: {
                            score: true,
                            practiceRecords: {
                                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                                select: { score: true, result: true },
                            },
                        },
                    },
                },
            });
            if (!paper || paper.userId !== userId) return null;
            const rate = computeExamScoreRate(paper.questions.map((question) => ({
                maxScore: question.score,
                latestAttempt: question.practiceRecords.length > 0
                    ? question.practiceRecords[question.practiceRecords.length - 1]
                    : null,
            })));
            const tierAmount = rate === null ? 0 : selectExamTier(rate, rules.examTiers);
            const dedupeKey = `earn:exam_paper:${userId}:${paperId}`;
            const earn = await tx.flowerTransaction.findUnique({ where: { dedupeKey } });
            if (!earn) {
                if (tierAmount <= 0 || rate === null) return null;
                const now = new Date();
                const delta = await applyDailyCap(userId, tierAmount, rules.dailyCap, tx, now);
                if (delta <= 0) return null;
                return tx.flowerTransaction.create({
                    data: {
                        userId,
                        delta,
                        type: "earn",
                        reason: `试卷《${paper.title}》得分率 ${formatScoreRate(rate)}%`,
                        refType: "exam_paper",
                        refId: paperId,
                        dedupeKey,
                        createdAt: now,
                    },
                });
            }
            const revokedAgg = await tx.flowerTransaction.aggregate({
                where: { userId, refType: "exam_paper_revoke", refId: earn.id },
                _sum: { delta: true },
            });
            const revoked = -(revokedAgg._sum.delta ?? 0);
            const netAward = Math.max(0, earn.delta - revoked);
            if (tierAmount >= netAward) return null;
            const diff = netAward - tierAmount;
            const revokeKey = `revoke:exam_paper:${earn.id}:${tierAmount}`;
            const existing = await tx.flowerTransaction.findUnique({ where: { dedupeKey: revokeKey } });
            if (existing) return existing;
            const balance = await sumDelta(userId, tx);
            const amount = Math.max(0, Math.min(diff, balance));
            return tx.flowerTransaction.create({
                data: {
                    userId,
                    delta: -amount,
                    type: "adjust",
                    reason: `试卷奖励调整：${paper.title}`,
                    refType: "exam_paper_revoke",
                    refId: earn.id,
                    dedupeKey: revokeKey,
                },
            });
        });
        return result ? toTransactionView(result) : null;
    } catch (error) {
        if (isUniqueConflict(error)) return null;
        throw error;
    }
}

/**
 * 连续打卡奖励：基于学习记录（错题录入与作答日期）计算当前连续天数，
 * 达到已启用的里程碑就奖励一次；同一里程碑只发一次。
 */
export async function checkStreakAwards(userId: string): Promise<FlowerTransactionView[]> {
    const rules = await getFlowerRules();
    const enabledTiers = rules.streakTiers
        .filter((tier) => tier.enabled && tier.amount > 0 && tier.days > 0)
        .sort((a, b) => a.days - b.days);
    if (enabledTiers.length === 0) return [];

    const timeZone = getAppTimeZone();
    const now = new Date();
    const todayKey = formatDateTime(now, "yyyy-MM-dd", timeZone);
    const [errorItems, practiceRecords] = await Promise.all([
        prisma.errorItem.findMany({
            where: accessibleErrorItemOwnerOrShareWhere(userId),
            select: { createdAt: true },
        }),
        prisma.practiceRecord.findMany({
            where: { userId, ...EXCLUDE_DUPLICATE_IMPORT },
            select: { createdAt: true },
        }),
    ]);
    const activeDays = new Set<string>();
    for (const item of errorItems) activeDays.add(formatDateTime(item.createdAt, "yyyy-MM-dd", timeZone));
    for (const record of practiceRecords) activeDays.add(formatDateTime(record.createdAt, "yyyy-MM-dd", timeZone));
    const currentStreak = activeDays.size > 0 ? computeCurrentStreak(activeDays, todayKey) : 0;
    if (currentStreak < enabledTiers[0].days) return [];

    const awarded: FlowerTransactionView[] = [];
    for (const tier of enabledTiers) {
        if (currentStreak < tier.days) continue;
        const transaction = await awardEarn({
            userId,
            amount: tier.amount,
            dailyCap: rules.dailyCap,
            reason: `连续打卡 ${tier.days} 天`,
            refType: "streak",
            refId: String(tier.days),
            dedupeKey: `earn:streak:${userId}:${tier.days}`,
            now,
        });
        if (transaction) awarded.push(transaction);
    }
    return awarded;
}

/** 作答记录创建后的统一入口：非考试记录发题目奖励、考试记录按试卷结算，并检查连续打卡 */
export async function onPracticeRecordCreated(recordId: string, userId: string): Promise<void> {
    const record = await prisma.practiceRecord.findUnique({
        where: { id: recordId },
        select: {
            userId: true,
            source: true,
            examQuestion: { select: { paperId: true } },
        },
    });
    if (!record || record.userId !== userId) return;
    const paperId = record.examQuestion?.paperId;
    if (paperId) {
        await reconcileExamPaperAward(paperId, userId);
    } else if (record.source !== "exam") {
        await awardPracticeRecord(recordId, userId);
    }
    await checkStreakAwards(userId);
}

/** 试卷录分/拍照批改完成后的统一入口 */
export async function onExamResultsRecorded(paperId: string, userId: string): Promise<void> {
    await reconcileExamPaperAward(paperId, userId);
    await checkStreakAwards(userId);
}

/** 学生端：小红花概览（余额、今日已获、明细、奖品柜、我的兑换） */
export async function getStudentFlowerSummary(userId: string): Promise<StudentFlowerSummary> {
    const rules = await getFlowerRules();
    const now = new Date();
    const [balance, todayEarned, transactions, rewards, redemptions] = await Promise.all([
        sumDelta(userId, prisma),
        sumTodayEarned(userId, prisma, now),
        prisma.flowerTransaction.findMany({
            where: { userId, delta: { not: 0 } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 100,
        }),
        prisma.flowerReward.findMany({
            where: { isActive: true },
            orderBy: [{ cost: "asc" }, { createdAt: "asc" }],
        }),
        prisma.flowerRedemption.findMany({
            where: { userId },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 100,
        }),
    ]);
    return {
        balance,
        todayEarned,
        dailyCap: rules.dailyCap,
        transactions: transactions.map(toTransactionView),
        rewards: rewards.map(toRewardView),
        redemptions: redemptions.map(toRedemptionView),
    };
}

/** 学生兑换奖品：事务内校验余额与库存、扣减库存并记 -cost 流水、生成待审核申请 */
export async function redeemReward(userId: string, rewardId: string): Promise<{ redemption: FlowerRedemptionView; balance: number }> {
    const result = await runSerializedTransaction(async (tx) => {
        const reward = await tx.flowerReward.findUnique({ where: { id: rewardId } });
        if (!reward) throw new FlowerServiceError("REWARD_NOT_FOUND", 404);
        if (!reward.isActive) throw new FlowerServiceError("REWARD_INACTIVE", 400);
        if (reward.cost <= 0) throw new FlowerServiceError("REWARD_INVALID", 400);
        if (reward.stock <= 0) throw new FlowerServiceError("OUT_OF_STOCK", 400);
        const balance = await sumDelta(userId, tx);
        if (balance < reward.cost) throw new FlowerServiceError("INSUFFICIENT_FLOWERS", 400);
        const stockUpdate = await tx.flowerReward.updateMany({
            where: { id: reward.id, isActive: true, stock: { gte: 1 } },
            data: { stock: { decrement: 1 } },
        });
        if (stockUpdate.count === 0) throw new FlowerServiceError("OUT_OF_STOCK", 400);
        const redemption = await tx.flowerRedemption.create({
            data: {
                userId,
                rewardId: reward.id,
                rewardName: reward.name,
                cost: reward.cost,
                status: "pending",
            },
        });
        await tx.flowerTransaction.create({
            data: {
                userId,
                delta: -reward.cost,
                type: "spend",
                reason: `兑换奖品：${reward.name}`,
                refType: "redemption",
                refId: redemption.id,
                dedupeKey: `spend:redemption:${redemption.id}`,
            },
        });
        return { redemption: toRedemptionView(redemption), balance: balance - reward.cost };
    });
    return result;
}

/** 管理员审核兑换：approve 通过待发放；reject 驳回并退回小红花与库存；deliver 标记已发放 */
export async function handleRedemption(
    adminId: string,
    redemptionId: string,
    action: "approve" | "reject" | "deliver",
    note?: string | null,
): Promise<FlowerRedemptionView> {
    const result = await runSerializedTransaction(async (tx) => {
        const redemption = await tx.flowerRedemption.findUnique({ where: { id: redemptionId } });
        if (!redemption) throw new FlowerServiceError("REDEMPTION_NOT_FOUND", 404);
        const now = new Date();
        const normalizedNote = note === undefined ? undefined : (note?.trim() || null);

        if (action === "approve") {
            if (redemption.status !== "pending") throw new FlowerServiceError("INVALID_REDEMPTION_STATUS", 400);
            const updated = await tx.flowerRedemption.update({
                where: { id: redemption.id },
                data: {
                    status: "approved",
                    handledBy: adminId,
                    handledAt: now,
                    ...(normalizedNote !== undefined ? { note: normalizedNote } : {}),
                },
            });
            return updated;
        }
        if (action === "deliver") {
            if (redemption.status !== "approved") throw new FlowerServiceError("INVALID_REDEMPTION_STATUS", 400);
            const updated = await tx.flowerRedemption.update({
                where: { id: redemption.id },
                data: {
                    status: "delivered",
                    handledBy: adminId,
                    handledAt: now,
                    ...(normalizedNote !== undefined ? { note: normalizedNote } : {}),
                },
            });
            return updated;
        }
        // reject：待审核或已通过待发放均可驳回，已驳回/已发放不可再驳回
        if (redemption.status !== "pending" && redemption.status !== "approved") {
            throw new FlowerServiceError("INVALID_REDEMPTION_STATUS", 400);
        }
        const updated = await tx.flowerRedemption.update({
            where: { id: redemption.id },
            data: {
                status: "rejected",
                handledBy: adminId,
                handledAt: now,
                ...(normalizedNote !== undefined ? { note: normalizedNote } : {}),
            },
        });
        if (redemption.rewardId) {
            await tx.flowerReward.update({
                where: { id: redemption.rewardId },
                data: { stock: { increment: 1 } },
            });
        }
        const refundKey = `refund:redemption:${redemption.id}`;
        const existingRefund = await tx.flowerTransaction.findUnique({ where: { dedupeKey: refundKey } });
        if (!existingRefund) {
            await tx.flowerTransaction.create({
                data: {
                    userId: redemption.userId,
                    delta: redemption.cost,
                    type: "refund",
                    reason: `兑换驳回退回：${redemption.rewardName}`,
                    refType: "redemption",
                    refId: redemption.id,
                    dedupeKey: refundKey,
                },
            });
        }
        return updated;
    });
    return toRedemptionView(result);
}

/** 管理员手动发放/扣除：写 adjust 流水并记录操作者；扣减时余额不足报错，不产生负余额 */
export async function manualAdjustFlowers(
    adminId: string,
    userId: string,
    delta: number,
    reason: string,
): Promise<{ transaction: FlowerTransactionView; balance: number }> {
    if (!Number.isInteger(delta) || delta === 0) throw new FlowerServiceError("INVALID_AMOUNT", 400);
    const normalizedReason = reason.trim();
    if (!normalizedReason) throw new FlowerServiceError("REASON_REQUIRED", 400);
    const result = await runSerializedTransaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
        if (!user) throw new FlowerServiceError("USER_NOT_FOUND", 404);
        const balance = await sumDelta(userId, tx);
        if (delta < 0 && balance + delta < 0) throw new FlowerServiceError("INSUFFICIENT_FLOWERS", 400);
        const transaction = await tx.flowerTransaction.create({
            data: {
                userId,
                delta,
                type: "adjust",
                reason: normalizedReason,
                refType: "manual",
                refId: null,
                operatorId: adminId,
            },
        });
        return { transaction: toTransactionView(transaction), balance: balance + delta };
    });
    return result;
}

/** 管理员：查看所有账号余额与今日已获 */
export async function listAdminFlowerStudents(): Promise<AdminFlowerStudent[]> {
    const now = new Date();
    const { start, end } = getDayRange(now, getAppTimeZone());
    const [users, totals, todayEarned] = await Promise.all([
        prisma.user.findMany({
            select: { id: true, name: true, email: true, role: true, isActive: true },
            orderBy: { createdAt: "desc" },
        }),
        prisma.flowerTransaction.groupBy({
            by: ["userId"],
            _sum: { delta: true },
        }),
        prisma.flowerTransaction.groupBy({
            by: ["userId"],
            where: { type: "earn", delta: { gt: 0 }, createdAt: { gte: start, lt: end } },
            _sum: { delta: true },
        }),
    ]);
    const totalMap = new Map(totals.map((row) => [row.userId, row._sum.delta ?? 0]));
    const todayMap = new Map(todayEarned.map((row) => [row.userId, row._sum.delta ?? 0]));
    return users.map((user) => ({
        ...user,
        balance: totalMap.get(user.id) ?? 0,
        todayEarned: todayMap.get(user.id) ?? 0,
    }));
}

/** 管理员：查看指定账号的流水 */
export async function listUserFlowerTransactions(userId: string): Promise<FlowerTransactionView[]> {
    const rows = await prisma.flowerTransaction.findMany({
        where: { userId, delta: { not: 0 } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 200,
    });
    return rows.map(toTransactionView);
}

/** 管理员：列出兑换申请（可按状态筛选） */
export async function listAdminRedemptions(status?: string): Promise<FlowerRedemptionView[]> {
    const rows = await prisma.flowerRedemption.findMany({
        where: status ? { status } : {},
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 200,
        include: { user: { select: { name: true, email: true } } },
    });
    return rows.map((row) => ({
        ...toRedemptionView(row),
        userName: row.user.name,
        userEmail: row.user.email,
    }));
}

/** 管理员：列出全部奖品（含下架） */
export async function listAllRewards(): Promise<FlowerRewardView[]> {
    const rows = await prisma.flowerReward.findMany({
        orderBy: [{ isActive: "desc" }, { cost: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toRewardView);
}

export interface RewardInput {
    name: string;
    description?: string | null;
    image?: string | null;
    cost: number;
    stock: number;
    isActive?: boolean;
}

function normalizeRewardInput(input: RewardInput) {
    const name = input.name.trim();
    if (!name || name.length > MAX_REWARD_NAME_LENGTH) throw new FlowerServiceError("INVALID_REWARD", 400);
    const description = input.description?.trim() || null;
    if (description && description.length > MAX_REWARD_DESCRIPTION_LENGTH) throw new FlowerServiceError("INVALID_REWARD", 400);
    const image = input.image?.trim() || null;
    if (image && image.length > MAX_REWARD_IMAGE_LENGTH) throw new FlowerServiceError("INVALID_REWARD", 400);
    if (!Number.isInteger(input.cost) || input.cost <= 0 || input.cost > MAX_REWARD_COST) {
        throw new FlowerServiceError("INVALID_REWARD", 400);
    }
    if (!Number.isInteger(input.stock) || input.stock < 0 || input.stock > MAX_REWARD_STOCK) {
        throw new FlowerServiceError("INVALID_REWARD", 400);
    }
    return {
        name,
        description,
        image,
        cost: input.cost,
        stock: input.stock,
        isActive: input.isActive ?? true,
    };
}

export async function createReward(input: RewardInput): Promise<FlowerRewardView> {
    const data = normalizeRewardInput(input);
    const created = await prisma.flowerReward.create({ data });
    return toRewardView(created);
}

export async function updateReward(id: string, input: RewardInput): Promise<FlowerRewardView> {
    const data = normalizeRewardInput(input);
    const existing = await prisma.flowerReward.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new FlowerServiceError("REWARD_NOT_FOUND", 404);
    const updated = await prisma.flowerReward.update({ where: { id }, data });
    return toRewardView(updated);
}

export async function deleteReward(id: string): Promise<void> {
    const existing = await prisma.flowerReward.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new FlowerServiceError("REWARD_NOT_FOUND", 404);
    await prisma.flowerReward.delete({ where: { id } });
}

/** 导出供测试或后续扩展使用 */
export const flowerRuleDefaults = DEFAULT_FLOWER_RULES;
export type { FlowerRulesConfig };
