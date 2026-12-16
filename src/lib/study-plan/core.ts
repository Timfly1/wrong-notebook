/**
 * 每日学习计划的共享常量与纯函数（客户端与服务端均可引用）。
 * 评分与选题不依赖数据库，便于单元测试覆盖。
 */

export const DEFAULT_DAILY_STUDY_MINUTES = 30;
export const DAILY_STUDY_MINUTES_PRESETS = [15, 30, 45, 60, 90] as const;
export const MIN_DAILY_STUDY_MINUTES = 5;
export const MAX_DAILY_STUDY_MINUTES = 480;

export const DEFAULT_MINUTES_PER_QUESTION = 3;
export const MIN_MINUTES_PER_QUESTION = 1;
export const MAX_MINUTES_PER_QUESTION = 30;

/** 单日计划题目数量上限，避免题量过多 */
export const MAX_PLAN_QUESTIONS = 30;

/** 考试日期在多少天内视为临近，对薄弱项加权 */
export const EXAM_PROXIMITY_DAYS = 30;

export const STUDY_PLAN_REASONS = ['due', 'weak', 'mistake', 'low_mastery'] as const;
export type StudyPlanReason = (typeof STUDY_PLAN_REASONS)[number];

export function isStudyPlanReason(value: unknown): value is StudyPlanReason {
    return typeof value === 'string' && (STUDY_PLAN_REASONS as readonly string[]).includes(value);
}

/** 校验 yyyy-MM-dd 是否为真实存在的日历日期 */
export function isValidDateKey(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** 日历日期加减天数（按 UTC 计算，避免时区偏移） */
export function addDaysToDateKey(dateKey: string, days: number): string {
    const [year, month, day] = dateKey.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** a - b 的天数差（均为 yyyy-MM-dd） */
export function diffDateKeys(a: string, b: string): number {
    const toMs = (key: string) => {
        const [year, month, day] = key.split('-').map(Number);
        return Date.UTC(year, month - 1, day);
    };
    return Math.round((toMs(a) - toMs(b)) / 86_400_000);
}

export interface PlanCandidateInput {
    id: string;
    tags: string[];
    masteryProbability: number | null;
    masteryStatus: 'new' | 'reviewing' | 'mastered';
    /** 该错题在举一反三中的做错次数 */
    wrongCount: number;
    /** 是否今日到期复习（复用艾宾浩斯到期逻辑） */
    isDue: boolean;
    dueAt: ComparableDate | null;
    createdAt: ComparableDate;
    /** 顺延自前一日未完成计划项时为 true */
    carriedOver?: boolean;
    /** 顺延时沿用原计划项的原因与耗时 */
    carriedReason?: StudyPlanReason;
    carriedMinutes?: number;
}

type ComparableDate = Date | string;

function toTime(value: ComparableDate | null | undefined): number {
    if (!value) return 0;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

export interface PlanSelectionOptions {
    dailyMinutes: number;
    minutesPerQuestion: number;
    maxQuestions?: number;
    /** 薄弱知识点权重：标签名 → 权重 */
    weakTagWeights: Map<string, number>;
    /** 考试日期 yyyy-MM-dd，可为空 */
    examDateKey?: string | null;
    /** 今日 yyyy-MM-dd，用于计算考试临近度 */
    todayKey: string;
}

export interface SelectedPlanItem {
    questionId: string;
    reason: StudyPlanReason;
    estimatedMinutes: number;
    sortOrder: number;
    carriedOver: boolean;
    score: number;
}

/** 根据薄弱知识点排行生成标签权重：越靠前权重越高 */
export function buildWeakTagWeights(weakTags: { tag: string }[]): Map<string, number> {
    const weights = new Map<string, number>();
    weakTags.forEach((entry, index) => {
        const weight = Math.max(2, 12 - index * 2);
        if (!weights.has(entry.tag) || (weights.get(entry.tag) ?? 0) < weight) {
            weights.set(entry.tag, weight);
        }
    });
    return weights;
}

export interface CandidateScore {
    score: number;
    reason: StudyPlanReason;
}

/** 计算单个候选题的优先级得分与入选原因 */
export function scorePlanCandidate(candidate: PlanCandidateInput, options: PlanSelectionOptions): CandidateScore | null {
    // 已掌握且未到期的题不进计划
    if (candidate.masteryStatus === 'mastered' && !candidate.isDue) return null;

    const weakWeight = candidate.tags.reduce((best, tag) => Math.max(best, options.weakTagWeights.get(tag) ?? 0), 0);
    const lowMasteryScore = candidate.masteryStatus === 'mastered'
        ? 0
        : candidate.masteryProbability === null
            ? 6
            : Math.max(0, (1 - candidate.masteryProbability) * 12);
    const mistakeScore = candidate.wrongCount >= 2
        ? Math.min(20, candidate.wrongCount * 4)
        : candidate.wrongCount === 1 ? 1 : 0;

    const examDays = options.examDateKey ? diffDateKeys(options.examDateKey, options.todayKey) : null;
    const examProximity = examDays !== null && examDays >= 0 && examDays <= EXAM_PROXIMITY_DAYS
        ? 1 + 0.5 * (EXAM_PROXIMITY_DAYS - examDays) / EXAM_PROXIMITY_DAYS
        : 1;
    // 只有命中薄弱知识点的题才享受考试临近加权
    const examFactor = weakWeight > 0 ? examProximity : 1;

    let reason: StudyPlanReason;
    if (candidate.isDue) {
        reason = 'due';
    } else if (weakWeight > 0) {
        reason = 'weak';
    } else if (candidate.wrongCount >= 2) {
        reason = 'mistake';
    } else {
        reason = 'low_mastery';
    }

    const baseScore = (weakWeight + lowMasteryScore + mistakeScore) * examFactor;
    // 到期题优先级最高，并按到期时间从早到晚排列
    const score = candidate.isDue
        ? 100_000 - toTime(candidate.dueAt) / 1_000_000_000
        : baseScore;
    return { score, reason };
}

/**
 * 从候选题中选出当日计划项：
 * 1. 前一日未完成的顺延题最优先，保留原因与耗时；
 * 2. 其余候选按得分排序，到期题、薄弱知识点题、反复做错题、低掌握度题依次优先；
 * 3. 按每日可用时长与单日题数上限填充。
 */
export function selectPlanItems(candidates: PlanCandidateInput[], options: PlanSelectionOptions): SelectedPlanItem[] {
    const maxQuestions = options.maxQuestions ?? MAX_PLAN_QUESTIONS;
    const minutesPerQuestion = Math.max(1, Math.floor(options.minutesPerQuestion) || DEFAULT_MINUTES_PER_QUESTION);
    const dailyMinutes = Math.max(0, Math.floor(options.dailyMinutes) || 0);
    const selected: SelectedPlanItem[] = [];
    const selectedIds = new Set<string>();
    let spent = 0;

    for (const candidate of candidates) {
        if (!candidate.carriedOver || selectedIds.has(candidate.id)) continue;
        if (selected.length >= maxQuestions) break;
        const minutes = Math.max(1, Math.floor(candidate.carriedMinutes ?? minutesPerQuestion));
        selected.push({
            questionId: candidate.id,
            reason: candidate.carriedReason && isStudyPlanReason(candidate.carriedReason) ? candidate.carriedReason : 'low_mastery',
            estimatedMinutes: minutes,
            sortOrder: selected.length,
            carriedOver: true,
            score: 100_000 + (maxQuestions - selected.length),
        });
        selectedIds.add(candidate.id);
        spent += minutes;
    }

    const scored = candidates
        .filter((candidate) => !candidate.carriedOver && !selectedIds.has(candidate.id))
        .map((candidate) => {
            const scoredCandidate = scorePlanCandidate(candidate, options);
            return scoredCandidate ? { candidate, ...scoredCandidate } : null;
        })
        .filter((entry): entry is { candidate: PlanCandidateInput; score: number; reason: StudyPlanReason } => entry !== null);

    scored.sort((a, b) =>
        b.score - a.score
        || toTime(a.candidate.dueAt) - toTime(b.candidate.dueAt)
        || toTime(a.candidate.createdAt) - toTime(b.candidate.createdAt)
        || a.candidate.id.localeCompare(b.candidate.id),
    );

    for (const entry of scored) {
        if (selected.length >= maxQuestions) break;
        // 至少放入一题，避免自定义时长小于单题耗时时生成空计划
        if (selected.length > 0 && spent + minutesPerQuestion > dailyMinutes) continue;
        selected.push({
            questionId: entry.candidate.id,
            reason: entry.reason,
            estimatedMinutes: minutesPerQuestion,
            sortOrder: selected.length,
            carriedOver: false,
            score: entry.score,
        });
        spent += minutesPerQuestion;
    }

    return selected;
}
