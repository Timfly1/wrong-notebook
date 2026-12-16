/**
 * 小红花奖励机制的纯类型、常量与纯函数。
 * 不依赖数据库与服务端模块，可供前后端共用与单元测试引用。
 */

export const FLOWER_TRANSACTION_TYPES = ['earn', 'spend', 'refund', 'adjust'] as const;
export type FlowerTransactionType = typeof FLOWER_TRANSACTION_TYPES[number];

export const FLOWER_REDEMPTION_STATUSES = ['pending', 'approved', 'rejected', 'delivered'] as const;
export type FlowerRedemptionStatus = typeof FLOWER_REDEMPTION_STATUSES[number];

export const MAX_FLOWER_AMOUNT = 1000;
export const MAX_DAILY_CAP = 10000;
export const MAX_REWARD_COST = 100000;
export const MAX_REWARD_STOCK = 999999;
export const MAX_MANUAL_ADJUST = 100000;
export const MAX_FLOWER_REASON_LENGTH = 200;
export const MAX_REWARD_NAME_LENGTH = 100;
export const MAX_REWARD_DESCRIPTION_LENGTH = 500;
export const MAX_REWARD_IMAGE_LENGTH = 2000;

export interface FlowerExamTierConfig {
    minRate: number;
    amount: number;
}

export interface FlowerStreakTierConfig {
    days: number;
    amount: number;
    enabled: boolean;
}

export interface FlowerRulesConfig {
    reviewCorrectEnabled: boolean;
    reviewCorrectAmount: number;
    variantCorrectEnabled: boolean;
    variantCorrectAmount: number;
    dailyCap: number;
    examTiers: FlowerExamTierConfig[];
    streakTiers: FlowerStreakTierConfig[];
}

/** 默认规则（与迁移中初始化的默认值保持一致） */
export const DEFAULT_FLOWER_RULES: FlowerRulesConfig = {
    reviewCorrectEnabled: true,
    reviewCorrectAmount: 1,
    variantCorrectEnabled: true,
    variantCorrectAmount: 2,
    dailyCap: 20,
    examTiers: [
        { minRate: 90, amount: 10 },
        { minRate: 80, amount: 5 },
        { minRate: 60, amount: 3 },
    ],
    streakTiers: [
        { days: 3, amount: 2, enabled: true },
        { days: 7, amount: 5, enabled: true },
    ],
};

export interface FlowerTransactionView {
    id: string;
    delta: number;
    type: FlowerTransactionType;
    reason: string;
    refType: string | null;
    refId: string | null;
    operatorId: string | null;
    createdAt: string;
}

export interface FlowerRewardView {
    id: string;
    name: string;
    description: string | null;
    image: string | null;
    cost: number;
    stock: number;
    isActive: boolean;
    createdAt?: string;
    updatedAt?: string;
}

export interface FlowerRedemptionView {
    id: string;
    userId?: string;
    userName?: string | null;
    userEmail?: string;
    rewardId: string | null;
    rewardName: string;
    cost: number;
    status: FlowerRedemptionStatus;
    note: string | null;
    handledBy: string | null;
    handledAt: string | null;
    createdAt: string;
}

export interface StudentFlowerSummary {
    balance: number;
    todayEarned: number;
    dailyCap: number;
    transactions: FlowerTransactionView[];
    rewards: FlowerRewardView[];
    redemptions: FlowerRedemptionView[];
}

export interface AdminFlowerStudent {
    id: string;
    name: string | null;
    email: string;
    role: string;
    isActive: boolean;
    balance: number;
    todayEarned: number;
}

export interface FlowerRulesResponse extends FlowerRulesConfig {
    updatedAt?: string;
}

/**
 * 按试卷得分率匹配奖励档位：取所有满足 scoreRate >= minRate 的档位中门槛最高的一档的奖励，
 * 没有符合条件的档位时返回 0。
 */
export function selectExamTier(
    scoreRatePercent: number,
    tiers: ReadonlyArray<FlowerExamTierConfig>,
): number {
    if (!Number.isFinite(scoreRatePercent)) return 0;
    let best: FlowerExamTierConfig | null = null;
    for (const tier of tiers) {
        if (scoreRatePercent + 1e-9 < tier.minRate) continue;
        if (!best || tier.minRate > best.minRate) best = tier;
    }
    return best && best.amount > 0 ? best.amount : 0;
}

export interface ExamQuestionScoreInput {
    /** 题目满分分值；未设分值的题目不参与得分率计算 */
    maxScore: number | null | undefined;
    /** 最近一次作答记录：有得分用得分，无得分但判定正确按满分计 */
    latestAttempt: { score?: number | null; result?: string | null } | null;
}

/**
 * 计算试卷得分率（0~100 的百分比）：已设分值的题目参与分母，
 * 每题取最近一次作答的得分（未填得分但判定为 correct 时按满分），没有作答按 0 分。
 * 没有任何已设分值题目时返回 null。
 */
export function computeExamScoreRate(questions: ReadonlyArray<ExamQuestionScoreInput>): number | null {
    let total = 0;
    let earned = 0;
    for (const question of questions) {
        const maxScore = question.maxScore;
        if (typeof maxScore !== 'number' || !Number.isFinite(maxScore) || maxScore <= 0) continue;
        total += maxScore;
        const attempt = question.latestAttempt;
        if (!attempt) continue;
        if (typeof attempt.score === 'number' && Number.isFinite(attempt.score)) {
            earned += Math.min(maxScore, Math.max(0, attempt.score));
        } else if (attempt.result === 'correct') {
            earned += maxScore;
        }
    }
    if (total <= 0) return null;
    return Math.min(100, Math.max(0, (earned / total) * 100));
}

/** 得分率显示文本：保留一位小数并去掉末尾 .0 */
export function formatScoreRate(ratePercent: number): string {
    return String(Math.round(ratePercent * 10) / 10);
}

/** 待审核/已通过/已驳回/已发放的状态中文文案（用于流水与兑换记录展示的缺省回退） */
export const DEFAULT_REWARD_PLACEHOLDER_ICON = '🎁';

/** 奖品图标上传：允许的图片 MIME 类型（不支持 SVG，避免脚本注入） */
export const ALLOWED_REWARD_IMAGE_MIME_TYPES = [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
] as const;

export const REWARD_IMAGE_UPLOAD_URL_PREFIX = '/api/uploads/flowers/';
export const MAX_REWARD_IMAGE_BYTES = 5 * 1024 * 1024;
export const REWARD_IMAGE_FILENAME_PATTERN = /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/;

export type RewardIconKind = 'empty' | 'image' | 'emoji';

/**
 * 区分奖品图标字段的展示方式：
 * - 上传得到的站内路径（/api/uploads/flowers/...）、http(s) 地址与 data:image 按图片渲染；
 * - 其余非空文本（历史数据中的 emoji/短文字）按文字渲染；
 * - 空值回退默认图标。
 */
export function classifyRewardIcon(value: string | null | undefined): RewardIconKind {
    const trimmed = value?.trim();
    if (!trimmed) return 'empty';
    if (/^(https?:|data:image\/|\/)/i.test(trimmed)) return 'image';
    return 'emoji';
}
