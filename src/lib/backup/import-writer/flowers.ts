/**
 * 导入步骤：小红花奖品、规则、流水与兑换申请。
 * 奖品与规则属于全站配置，仅整站导入（管理员导入全部数据）时恢复；流水与兑换记录按账户归属导入。
 */
import {
    FLOWER_REDEMPTION_STATUSES,
    FLOWER_TRANSACTION_TYPES,
    MAX_DAILY_CAP,
    MAX_FLOWER_AMOUNT,
    MAX_REWARD_COST,
    MAX_REWARD_DESCRIPTION_LENGTH,
    MAX_REWARD_IMAGE_LENGTH,
    MAX_REWARD_NAME_LENGTH,
    MAX_REWARD_STOCK,
} from "@/lib/flowers/shared";
import type { ImportContext } from "./types";

function toRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function str(value: unknown, max = 200): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, max);
}

function int(value: unknown): number | null {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    const rounded = Math.trunc(value);
    return Number.isInteger(rounded) ? rounded : null;
}

function parseDate(value: unknown): Date | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
    if (typeof value !== "string" || !value) return undefined;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

async function importRewards(ctx: ImportContext): Promise<void> {
    const { tx, normalized, stats, importAll } = ctx;
    if (!importAll) return;
    for (const rawReward of normalized.flowerRewards) {
        const raw = toRecord(rawReward);
        const id = str(raw.id, 200);
        const name = str(raw.name, MAX_REWARD_NAME_LENGTH);
        const cost = int(raw.cost);
        const stock = int(raw.stock);
        if (!id || !name || cost === null || cost <= 0 || cost > MAX_REWARD_COST) continue;
        if (stock === null || stock < 0 || stock > MAX_REWARD_STOCK) continue;
        const existing = await tx.flowerReward.findUnique({ where: { id }, select: { id: true } });
        if (existing) continue;
        const description = str(raw.description, MAX_REWARD_DESCRIPTION_LENGTH);
        const image = str(raw.image, MAX_REWARD_IMAGE_LENGTH);
        const createdAt = parseDate(raw.createdAt) ?? new Date();
        const updatedAt = parseDate(raw.updatedAt) ?? createdAt;
        await tx.flowerReward.create({
            data: {
                id,
                name,
                description,
                image,
                cost,
                stock,
                isActive: raw.isActive !== false,
                createdAt,
                updatedAt,
            },
        });
        stats.flowerRewardsCreated += 1;
    }
}

async function importConfig(ctx: ImportContext): Promise<void> {
    const { tx, normalized, importAll } = ctx;
    if (!importAll || !normalized.flowerConfig) return;
    const raw = toRecord(normalized.flowerConfig);
    const rawRule = toRecord(raw.rule);
    const reviewAmount = int(rawRule.reviewCorrectAmount);
    const variantAmount = int(rawRule.variantCorrectAmount);
    const dailyCap = int(rawRule.dailyCap);
    if (reviewAmount === null || variantAmount === null || dailyCap === null) return;
    if (reviewAmount < 0 || variantAmount < 0 || dailyCap < 0) return;
    if (reviewAmount > MAX_FLOWER_AMOUNT || variantAmount > MAX_FLOWER_AMOUNT || dailyCap > MAX_DAILY_CAP) return;

    const ruleData = {
        reviewCorrectEnabled: rawRule.reviewCorrectEnabled !== false,
        reviewCorrectAmount: reviewAmount,
        variantCorrectEnabled: rawRule.variantCorrectEnabled !== false,
        variantCorrectAmount: variantAmount,
        dailyCap,
    };
    await tx.flowerRule.upsert({
        where: { id: "default" },
        create: { id: "default", ...ruleData },
        update: ruleData,
    });

    const examTiers = Array.isArray(raw.examTiers) ? raw.examTiers : [];
    const examSeen = new Set<number>();
    const examValues: { minRate: number; amount: number }[] = [];
    for (const rawTier of examTiers.slice(0, 20)) {
        const tier = toRecord(rawTier);
        const minRate = int(tier.minRate);
        const amount = int(tier.amount);
        if (minRate === null || amount === null) continue;
        if (minRate < 0 || minRate > 100 || amount < 0 || amount > MAX_FLOWER_AMOUNT) continue;
        if (examSeen.has(minRate)) continue;
        examSeen.add(minRate);
        examValues.push({ minRate, amount });
    }
    if (examValues.length > 0) {
        await tx.flowerExamTier.deleteMany({});
        for (const tier of examValues) {
            await tx.flowerExamTier.create({ data: tier });
        }
    }

    const streakTiers = Array.isArray(raw.streakTiers) ? raw.streakTiers : [];
    const streakSeen = new Set<number>();
    const streakValues: { days: number; amount: number; enabled: boolean }[] = [];
    for (const rawTier of streakTiers.slice(0, 20)) {
        const tier = toRecord(rawTier);
        const days = int(tier.days);
        const amount = int(tier.amount);
        if (days === null || amount === null) continue;
        if (days < 1 || days > 3650 || amount < 0 || amount > MAX_FLOWER_AMOUNT) continue;
        if (streakSeen.has(days)) continue;
        streakSeen.add(days);
        streakValues.push({ days, amount, enabled: tier.enabled !== false });
    }
    if (streakValues.length > 0) {
        await tx.flowerStreakTier.deleteMany({});
        for (const tier of streakValues) {
            await tx.flowerStreakTier.create({ data: tier });
        }
    }
}

async function importTransactionsAndRedemptions(ctx: ImportContext): Promise<void> {
    const { tx, normalized, stats, importAll, user } = ctx;

    // 整站导入保留原用户归属，先确认这些账号仍存在，避免外键失败
    const candidateUserIds = new Set<string>();
    for (const raw of [...normalized.flowerTransactions, ...normalized.flowerRedemptions]) {
        const item = toRecord(raw);
        const ownerId = importAll ? str(item.userId, 200) : user.id;
        if (ownerId) candidateUserIds.add(ownerId);
    }
    const existingUsers = candidateUserIds.size > 0
        ? await tx.user.findMany({ where: { id: { in: [...candidateUserIds] } }, select: { id: true } })
        : [];
    const validUserIds = new Set(existingUsers.map((row) => row.id));

    const rewardExists = async (rewardId: string | null): Promise<boolean> => {
        if (!rewardId) return false;
        const reward = await tx.flowerReward.findUnique({ where: { id: rewardId }, select: { id: true } });
        return Boolean(reward);
    };

    for (const rawTransaction of normalized.flowerTransactions) {
        const raw = toRecord(rawTransaction);
        const targetUserId = importAll ? str(raw.userId, 200) : user.id;
        if (!targetUserId || !validUserIds.has(targetUserId)) continue;
        const delta = int(raw.delta);
        if (delta === null || delta === 0) continue;
        const type = typeof raw.type === "string" && FLOWER_TRANSACTION_TYPES.includes(raw.type as (typeof FLOWER_TRANSACTION_TYPES)[number])
            ? raw.type
            : "adjust";
        const reason = str(raw.reason, 200) ?? "小花记录";
        const id = str(raw.id, 200);
        const dedupeKey = str(raw.dedupeKey, 300);
        if (id) {
            const existing = await tx.flowerTransaction.findUnique({ where: { id }, select: { id: true } });
            if (existing) continue;
        }
        if (dedupeKey) {
            const existing = await tx.flowerTransaction.findUnique({ where: { dedupeKey }, select: { id: true } });
            if (existing) continue;
        }
        try {
            await tx.flowerTransaction.create({
                data: {
                    ...(id ? { id } : {}),
                    userId: targetUserId,
                    delta,
                    type,
                    reason,
                    refType: str(raw.refType, 100),
                    refId: str(raw.refId, 200),
                    dedupeKey,
                    operatorId: str(raw.operatorId, 200),
                    createdAt: parseDate(raw.createdAt) ?? new Date(),
                },
            });
            stats.flowerTransactionsCreated += 1;
        } catch (error) {
            if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") continue;
            throw error;
        }
    }

    for (const rawRedemption of normalized.flowerRedemptions) {
        const raw = toRecord(rawRedemption);
        const targetUserId = importAll ? str(raw.userId, 200) : user.id;
        if (!targetUserId || !validUserIds.has(targetUserId)) continue;
        const id = str(raw.id, 200);
        if (id) {
            const existing = await tx.flowerRedemption.findUnique({ where: { id }, select: { id: true } });
            if (existing) continue;
        }
        const cost = int(raw.cost);
        if (cost === null || cost <= 0) continue;
        const status = typeof raw.status === "string" && FLOWER_REDEMPTION_STATUSES.includes(raw.status as (typeof FLOWER_REDEMPTION_STATUSES)[number])
            ? raw.status
            : "pending";
        const rewardIdRaw = importAll ? str(raw.rewardId, 200) : null;
        const rewardId = await rewardExists(rewardIdRaw) ? rewardIdRaw : null;
        await tx.flowerRedemption.create({
            data: {
                ...(id ? { id } : {}),
                userId: targetUserId,
                rewardId,
                rewardName: str(raw.rewardName, MAX_REWARD_NAME_LENGTH) ?? "奖品",
                cost,
                status,
                note: str(raw.note, 500),
                handledBy: str(raw.handledBy, 200),
                handledAt: parseDate(raw.handledAt) ?? null,
                createdAt: parseDate(raw.createdAt) ?? new Date(),
            },
        });
        stats.flowerRedemptionsCreated += 1;
    }
}

export async function importFlowerData(ctx: ImportContext): Promise<void> {
    await importRewards(ctx);
    await importConfig(ctx);
    await importTransactionsAndRedemptions(ctx);
}
