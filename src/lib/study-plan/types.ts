import type { StudyPlanReason } from "@/lib/study-plan/core";
import type { MasteryStatus } from "@/lib/mastery-status";

export interface StudyPlanQuestionSummary {
    id: string;
    shortId: string | null;
    seqNo: number | null;
    questionText: string | null;
    subjectId: string | null;
    subjectName: string | null;
    tags: string[];
    difficultyStars: number | null;
    masteryStatus: MasteryStatus;
}

export interface StudyPlanItemView {
    id: string;
    questionId: string;
    reason: StudyPlanReason;
    estimatedMinutes: number;
    done: boolean;
    doneAt: string | null;
    sortOrder: number;
    carriedOver: boolean;
    question: StudyPlanQuestionSummary;
}

export interface StudyPlanView {
    id: string;
    date: string;
    generatedAt: string;
    items: StudyPlanItemView[];
    totalCount: number;
    doneCount: number;
    plannedMinutes: number;
    doneMinutes: number;
}

export interface StudyPlanPreferences {
    dailyStudyMinutes: number;
    studyMinutesPerQuestion: number;
    studyExamDate: string | null;
}

export interface TodayStudyPlanResponse {
    plan: StudyPlanView;
    preferences: StudyPlanPreferences;
    todayKey: string;
    examDaysLeft: number | null;
}

export interface StudyPlanHistoryResponse {
    days: number;
    startKey: string;
    endKey: string;
    plans: StudyPlanView[];
}

export interface WeeklyReportDay {
    date: string;
    errors: number;
    practices: number;
    active: boolean;
}

export interface WeeklyReportMetrics {
    newErrorCount: number;
    practiceCount: number;
    correctCount: number;
    wrongCount: number;
    correctRate: number | null;
    newlyMasteredCount: number;
    newlyMasteredTagCount: number;
    planTotalItems: number;
    planDoneItems: number;
    /** 0~1，周期内没有计划项时为 null */
    planCompletionRate: number | null;
}

export interface WeeklyReportResponse {
    offset: number;
    startKey: string;
    endKey: string;
    previousStartKey: string;
    previousEndKey: string;
    metrics: WeeklyReportMetrics;
    previous: WeeklyReportMetrics;
    deltas: {
        newErrorCount: number;
        practiceCount: number;
        correctRate: number | null;
        newlyMasteredCount: number;
        newlyMasteredTagCount: number;
    };
    topWeakTags: {
        tag: string;
        subjectName: string;
        unmastered: number;
        total: number;
        recentErrorRate: number;
    }[];
    suggestions: string[];
    checkinDays: number;
    days: WeeklyReportDay[];
    dueToday: number;
}
