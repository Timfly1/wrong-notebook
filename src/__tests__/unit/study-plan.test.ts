import { describe, expect, it } from 'vitest';
import {
    addDaysToDateKey,
    buildWeakTagWeights,
    diffDateKeys,
    isValidDateKey,
    scorePlanCandidate,
    selectPlanItems,
} from '@/lib/study-plan/core';
import type { PlanCandidateInput, PlanSelectionOptions } from '@/lib/study-plan/core';
import { buildWeeklySuggestions, getWeekWindow } from '@/lib/stats/weekly-report-core';

const TODAY = '2026-12-16';

function candidate(id: string, overrides: Partial<PlanCandidateInput> = {}): PlanCandidateInput {
    return {
        id,
        tags: [],
        masteryProbability: 0.2,
        masteryStatus: 'reviewing',
        wrongCount: 0,
        isDue: false,
        dueAt: null,
        createdAt: new Date('2026-12-01T00:00:00Z'),
        ...overrides,
    };
}

function options(overrides: Partial<PlanSelectionOptions> = {}): PlanSelectionOptions {
    return {
        dailyMinutes: 15,
        minutesPerQuestion: 3,
        maxQuestions: 30,
        weakTagWeights: new Map(),
        examDateKey: null,
        todayKey: TODAY,
        ...overrides,
    };
}

describe('学习计划日期工具', () => {
    it('校验日期键与计算日期差', () => {
        expect(isValidDateKey('2026-12-16')).toBe(true);
        expect(isValidDateKey('2026-02-30')).toBe(false);
        expect(isValidDateKey('2026/12/16')).toBe(false);
        expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01');
        expect(addDaysToDateKey('2026-12-16', -6)).toBe('2026-12-10');
        expect(diffDateKeys('2026-12-20', '2026-12-16')).toBe(4);
    });
});

describe('学习计划评分与选题', () => {
    it('到期复习优先级最高，已掌握且未到期的题不进计划', () => {
        const due = candidate('due', { isDue: true, dueAt: new Date('2026-12-10T00:00:00Z'), masteryStatus: 'mastered', masteryProbability: 0.95 });
        const weak = candidate('weak', {
            tags: ['函数'],
            masteryProbability: 0.1,
            wrongCount: 5,
        });
        const mastered = candidate('mastered', { masteryStatus: 'mastered', masteryProbability: 1, wrongCount: 3 });
        const opts = options({
            dailyMinutes: 6,
            weakTagWeights: buildWeakTagWeights([{ tag: '函数' }]),
        });
        const selected = selectPlanItems([weak, mastered, due], opts);
        expect(selected.map((item) => item.questionId)).toEqual(['due', 'weak']);
        expect(selected[0]).toMatchObject({ reason: 'due', carriedOver: false });
        expect(selected[1]).toMatchObject({ reason: 'weak' });
    });

    it('优先薄弱知识点 Top、反复做错与掌握度低的题', () => {
        const opts = options({
            dailyMinutes: 9,
            weakTagWeights: buildWeakTagWeights([{ tag: '方程' }, { tag: '几何' }]),
        });
        const topWeak = candidate('top-weak', { tags: ['方程'], masteryProbability: 0.6, wrongCount: 0 });
        const secondWeak = candidate('second-weak', { tags: ['几何'], masteryProbability: 0.6, wrongCount: 0 });
        const repeated = candidate('repeated', { tags: [], masteryProbability: 0.6, wrongCount: 4 });
        const lowMastery = candidate('low-mastery', { tags: [], masteryProbability: 0.05, wrongCount: 0 });
        const selected = selectPlanItems([lowMastery, secondWeak, repeated, topWeak], opts);
        expect(selected.map((item) => item.questionId)).toEqual(['repeated', 'top-weak', 'second-weak']);
        expect(selected[0].reason).toBe('mistake');
        expect(selected[1].reason).toBe('weak');
        expect(selected[2].reason).toBe('weak');
    });

    it('考试日期临近时提高相关薄弱知识点的权重', () => {
        const weak = candidate('weak', { tags: ['方程'], masteryProbability: 0.5, wrongCount: 0 });
        const plain = candidate('plain', { tags: [], masteryProbability: 0.5, wrongCount: 0 });
        const withExam = scorePlanCandidate(weak, options({
            examDateKey: addDaysToDateKey(TODAY, 5),
            weakTagWeights: buildWeakTagWeights([{ tag: '方程' }]),
        }));
        const withoutExam = scorePlanCandidate(weak, options({
            examDateKey: null,
            weakTagWeights: buildWeakTagWeights([{ tag: '方程' }]),
        }));
        expect(withExam!.score).toBeGreaterThan(withoutExam!.score);
        // 未命中薄弱知识点的题不享受考试加权
        const plainWithExam = scorePlanCandidate(plain, options({ examDateKey: addDaysToDateKey(TODAY, 5) }));
        const plainWithoutExam = scorePlanCandidate(plain, options({ examDateKey: null }));
        expect(plainWithExam!.score).toBeCloseTo(plainWithoutExam!.score);
    });

    it('按每日时长与题数上限填充，时长不足时至少保留一题', () => {
        const many = Array.from({ length: 40 }, (_, index) => candidate(`q-${index}`, { masteryProbability: 0.1 }));
        const selected = selectPlanItems(many, options({ dailyMinutes: 12, minutesPerQuestion: 3, maxQuestions: 30 }));
        expect(selected).toHaveLength(4);
        expect(selected.every((item) => item.estimatedMinutes === 3)).toBe(true);

        const capped = selectPlanItems(many, options({ dailyMinutes: 300, minutesPerQuestion: 3, maxQuestions: 30 }));
        expect(capped).toHaveLength(30);

        const short = selectPlanItems([candidate('only')], options({ dailyMinutes: 1, minutesPerQuestion: 3 }));
        expect(short).toHaveLength(1);
    });

    it('未完成的顺延题排在最前并保留原因与耗时', () => {
        const days = Array.from({ length: 10 }, (_, index) => candidate(`new-${index}`, { isDue: true, dueAt: new Date('2026-12-10T00:00:00Z') }));
        const carried = candidate('carried', {
            carriedOver: true,
            carriedReason: 'weak',
            carriedMinutes: 5,
            masteryStatus: 'mastered',
            masteryProbability: 1,
        });
        const selected = selectPlanItems([...days, carried], options({ dailyMinutes: 12 }));
        expect(selected[0]).toMatchObject({ questionId: 'carried', reason: 'weak', estimatedMinutes: 5, carriedOver: true });
        expect(selected.map((item) => item.questionId)).toContain('new-0');
        // 顺延占用 5 分钟，仅剩 7 分钟，可放 2 道 3 分钟的新题
        expect(selected).toHaveLength(3);
    });

    it('没有候选时返回空计划', () => {
        expect(selectPlanItems([], options())).toEqual([]);
        const mastered = candidate('m', { masteryStatus: 'mastered', masteryProbability: 0.99 });
        expect(selectPlanItems([mastered], options())).toEqual([]);
    });
});

describe('周报核心逻辑', () => {
    it('默认近 7 天，offset=1 为上一周', () => {
        const now = new Date('2026-12-16T04:00:00Z'); // 北京时间 2026-12-16 12:00
        const current = getWeekWindow(0, now, 'Asia/Shanghai');
        expect(current.startKey).toBe('2026-12-10');
        expect(current.endKey).toBe('2026-12-16');
        expect(current.dateKeys).toHaveLength(7);
        const previous = getWeekWindow(1, now, 'Asia/Shanghai');
        expect(previous.startKey).toBe('2026-12-03');
        expect(previous.endKey).toBe('2026-12-09');
        expect(current.previousStartKey).toBe('2026-12-03');
        expect(current.previousEndKey).toBe('2026-12-09');
        expect(previous.start.getTime()).toBeLessThan(previous.end.getTime());
    });

    it('规则生成 3 条建议并包含薄弱知识点与计划完成率', () => {
        const suggestions = buildWeeklySuggestions({
            topWeakTags: [{ tag: '一元一次方程', unmastered: 4 }],
            dueCount: 3,
            planCompletionRate: 0.5,
            planTotalItems: 10,
            newlyMasteredCount: 2,
            previousNewlyMasteredCount: 1,
        });
        expect(suggestions).toHaveLength(3);
        expect(suggestions[0]).toContain('一元一次方程');
        expect(suggestions[1]).toContain('3');
        expect(suggestions[2]).toContain('50%');

        const empty = buildWeeklySuggestions({
            topWeakTags: [],
            dueCount: 0,
            planCompletionRate: null,
            planTotalItems: 0,
            newlyMasteredCount: 0,
            previousNewlyMasteredCount: 0,
        });
        expect(empty).toHaveLength(3);
    });
});
