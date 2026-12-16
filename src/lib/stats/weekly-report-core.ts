import { formatDateTime, getDayRange } from "@/lib/date-time";
import { addDaysToDateKey } from "@/lib/study-plan/core";

/** 周报周期天数（默认近 7 天） */
export const WEEKLY_REPORT_DAYS = 7;

export interface WeekWindow {
    /** 0 表示最近 7 天（含今天），1 表示前一个 7 天 */
    offset: number;
    /** 起始日 yyyy-MM-dd（含） */
    startKey: string;
    /** 结束日 yyyy-MM-dd（含） */
    endKey: string;
    /** 起始时间（含） */
    start: Date;
    /** 结束时间（不含） */
    end: Date;
    /** 周期内每天的日期键（从早到晚） */
    dateKeys: string[];
    /** 上一周期用于对比的日期键 */
    previousStartKey: string;
    previousEndKey: string;
}

/**
 * 计算 7 天周期窗口。以「今天」为终点：
 * offset=0 → 今天往前 6 天到今天的 7 天；offset=1 → 再往前 7 天。
 */
export function getWeekWindow(offset: number, now: Date, timeZone: string, days = WEEKLY_REPORT_DAYS): WeekWindow {
    const safeOffset = Math.max(0, Math.floor(offset) || 0);
    const todayKey = formatDateTime(now, 'yyyy-MM-dd', timeZone);
    const endKey = addDaysToDateKey(todayKey, -safeOffset * days);
    const startKey = addDaysToDateKey(endKey, -(days - 1));
    const start = getDayRange(now, timeZone, -(days - 1) - safeOffset * days).start;
    const end = getDayRange(now, timeZone, 1 - safeOffset * days).start;
    const dateKeys: string[] = [];
    for (let i = 0; i < days; i++) {
        dateKeys.push(addDaysToDateKey(startKey, i));
    }
    return {
        offset: safeOffset,
        startKey,
        endKey,
        start,
        end,
        dateKeys,
        previousStartKey: addDaysToDateKey(startKey, -days),
        previousEndKey: addDaysToDateKey(startKey, -1),
    };
}

export interface PreviousWeekMetrics {
    newErrorCount: number;
    practiceCount: number;
    correctCount: number;
    attemptedCount: number;
    newlyMasteredCount: number;
    newlyMasteredTagCount: number;
}

export interface WeeklySuggestionInput {
    topWeakTags: { tag: string; unmastered: number }[];
    dueCount: number;
    planCompletionRate: number | null;
    planTotalItems: number;
    newlyMasteredCount: number;
    previousNewlyMasteredCount: number;
}

/** 规则生成 3 条下周学习建议（不依赖 AI） */
export function buildWeeklySuggestions(input: WeeklySuggestionInput): string[] {
    const suggestions: string[] = [];
    const top = input.topWeakTags[0];
    if (top) {
        suggestions.push(`优先巩固「${top.tag}」：还有 ${top.unmastered} 道相关错题未掌握，建议每天安排 2-3 道针对练习并整理错因。`);
    } else {
        suggestions.push('本周暂无明显薄弱知识点，可适当挑选中等难度以上的错题进行巩固练习。');
    }

    if (input.dueCount > 0) {
        suggestions.push(`今日有 ${input.dueCount} 道错题到期复习，建议先完成到期复习，再安排薄弱知识点的专项练习。`);
    } else {
        suggestions.push('今日暂无到期错题，可按每日计划复习掌握度较低的错题，保持连续学习节奏。');
    }

    if (input.planTotalItems > 0 && input.planCompletionRate !== null) {
        const rate = Math.round(input.planCompletionRate * 100);
        if (rate >= 80) {
            suggestions.push(`每日计划完成率 ${rate}%，节奏保持得很好；下周可维持当前学习时长并关注正确率变化。`);
        } else {
            suggestions.push(`每日计划完成率 ${rate}%，未完成的计划项会自动顺延；下周可从完成每日最小题量开始，逐步补齐顺延项。`);
        }
    } else if (input.newlyMasteredCount < input.previousNewlyMasteredCount) {
        suggestions.push('本周新掌握题数比上周有所下降，建议在「每日计划」中设定学习时长，用固定计划帮助坚持复习。');
    } else {
        suggestions.push('还没有每日计划记录，建议在「每日计划」中设定每日学习时长，系统会自动安排到期复习与薄弱项练习。');
    }

    return suggestions.slice(0, 3);
}
