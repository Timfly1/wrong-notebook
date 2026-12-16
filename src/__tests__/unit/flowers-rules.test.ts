import { describe, expect, it } from "vitest";
import { computeExamScoreRate, DEFAULT_FLOWER_RULES, selectExamTier } from "@/lib/flowers/shared";

describe("小红花：试卷得分率档位", () => {
    const tiers = DEFAULT_FLOWER_RULES.examTiers;

    it("按得分率匹配最高符合档位", () => {
        expect(selectExamTier(100, tiers)).toBe(10);
        expect(selectExamTier(95, tiers)).toBe(10);
        expect(selectExamTier(90, tiers)).toBe(10);
        expect(selectExamTier(89.9, tiers)).toBe(5);
        expect(selectExamTier(80, tiers)).toBe(5);
        expect(selectExamTier(79.9, tiers)).toBe(3);
        expect(selectExamTier(60, tiers)).toBe(3);
        expect(selectExamTier(59.9, tiers)).toBe(0);
    });

    it("支持管理员自定义档位且取门槛最高的一档", () => {
        const custom = [
            { minRate: 60, amount: 3 },
            { minRate: 90, amount: 11 },
            { minRate: 95, amount: 20 },
        ];
        expect(selectExamTier(91, custom)).toBe(11);
        expect(selectExamTier(96, custom)).toBe(20);
        expect(selectExamTier(50, custom)).toBe(0);
        expect(selectExamTier(100, [])).toBe(0);
    });

    it("计算试卷得分率：有分用得分，判定正确无得分按满分，未作答按 0 分", () => {
        expect(computeExamScoreRate([
            { maxScore: 50, latestAttempt: { score: 45, result: "correct" } },
            { maxScore: 50, latestAttempt: { score: 45, result: "correct" } },
        ])).toBe(90);
        expect(computeExamScoreRate([
            { maxScore: 10, latestAttempt: { score: null, result: "correct" } },
            { maxScore: 10, latestAttempt: { score: null, result: "wrong" } },
        ])).toBe(50);
        expect(computeExamScoreRate([
            { maxScore: 10, latestAttempt: { score: 5, result: "wrong" } },
            { maxScore: 10, latestAttempt: null },
        ])).toBe(25);
    });

    it("未设分值的题目不计入分子分母；全部未设分值返回 null", () => {
        expect(computeExamScoreRate([
            { maxScore: null, latestAttempt: { score: 10, result: "correct" } },
            { maxScore: undefined, latestAttempt: { score: null, result: "correct" } },
        ])).toBeNull();
        expect(computeExamScoreRate([
            { maxScore: 100, latestAttempt: { score: 100, result: "correct" } },
            { maxScore: 0, latestAttempt: { score: null, result: "correct" } },
        ])).toBe(100);
    });
});
