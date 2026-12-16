"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarCheck, CalendarX, ChevronRight, Clock, Loader2, RefreshCw } from "lucide-react";
import { PlanHistoryCard } from "@/components/plan/plan-history-card";
import { PlanItemCard } from "@/components/plan/plan-item-card";
import { StudyPlanPreferencesCard } from "@/components/plan/study-plan-preferences-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { Progress } from "@/components/ui/progress";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type {
    StudyPlanHistoryResponse,
    StudyPlanItemView,
    StudyPlanView,
    TodayStudyPlanResponse,
} from "@/lib/study-plan/types";

function applyItemDone(plan: StudyPlanView, itemId: string, done: boolean, doneAt: string | null): StudyPlanView {
    const items = plan.items.map((item) => (item.id === itemId ? { ...item, done, doneAt } : item));
    const doneItems = items.filter((item) => item.done);
    const doneCount = doneItems.length;
    const doneMinutes = doneItems.reduce((sum, item) => sum + item.estimatedMinutes, 0);
    return {
        ...plan,
        items,
        doneCount,
        doneMinutes,
        totalCount: items.length,
    };
}

/** 每日学习计划主视图：今日计划、设置、重新生成与近 7 天历史 */
export function StudyPlanView() {
    const { t } = useLanguage();
    const [data, setData] = useState<TodayStudyPlanResponse | null>(null);
    const [history, setHistory] = useState<StudyPlanHistoryResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [regenerating, setRegenerating] = useState(false);
    const [updatingId, setUpdatingId] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(false);
        try {
            const [today, historyData] = await Promise.all([
                apiClient.get<TodayStudyPlanResponse>('/api/study-plan'),
                apiClient.get<StudyPlanHistoryResponse>('/api/study-plan/history?days=7'),
            ]);
            setData(today);
            setHistory(historyData);
        } catch (error) {
            setLoadError(true);
            frontendLogger.error('[StudyPlan]', 'Failed to load study plan', { error });
        } finally {
            setLoading(false);
        }
    }, []);

    // eslint-disable-next-line react-hooks/set-state-in-effect -- 进入页面时加载今日计划与历史
    useEffect(() => { void load(); }, [load]);

    const refreshHistory = useCallback(async () => {
        try {
            const historyData = await apiClient.get<StudyPlanHistoryResponse>('/api/study-plan/history?days=7');
            setHistory(historyData);
        } catch (error) {
            frontendLogger.error('[StudyPlan]', 'Failed to refresh plan history', { error });
        }
    }, []);

    const regenerate = async () => {
        if (!(await confirmDialog(t.plan.regenerateConfirm))) return;
        setRegenerating(true);
        try {
            const today = await apiClient.post<TodayStudyPlanResponse, Record<string, never>>('/api/study-plan/regenerate', {});
            setData((prev) => (prev ? { ...today, preferences: today.preferences ?? prev.preferences } : today));
            toast.success(t.plan.regenerateDone);
            await refreshHistory();
        } catch (error) {
            frontendLogger.error('[StudyPlan]', 'Failed to regenerate plan', { error });
            toast.error(t.plan.generateFailed);
        } finally {
            setRegenerating(false);
        }
    };

    const toggleDone = async (item: StudyPlanItemView, done: boolean) => {
        setUpdatingId(item.id);
        try {
            const updated = await apiClient.patch<{ id: string; done: boolean; doneAt: string | null }>(
                `/api/study-plan/items/${encodeURIComponent(item.id)}`,
                { done },
            );
            setData((prev) => prev ? { ...prev, plan: applyItemDone(prev.plan, updated.id, updated.done, updated.doneAt) } : prev);
            void refreshHistory();
        } catch (error) {
            frontendLogger.error('[StudyPlan]', 'Failed to update plan item', { error });
            toast.error(t.plan.updateFailed);
        } finally {
            setUpdatingId(null);
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center py-16">
                <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Loader2 className="h-7 w-7 animate-spin" />
                    <p className="text-sm">{t.plan.loading}</p>
                </div>
            </div>
        );
    }

    if (loadError || !data) {
        return (
            <LoadErrorState
                title={t.plan.loadFailed}
                description={t.plan.loadFailedDesc}
                retryLabel={t.plan.retry}
                onRetry={() => void load()}
            />
        );
    }

    const { plan, preferences, todayKey, examDaysLeft } = data;
    const remainingCount = plan.totalCount - plan.doneCount;
    const rate = plan.totalCount > 0 ? Math.round((plan.doneCount / plan.totalCount) * 100) : 0;

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => void regenerate()} disabled={regenerating}>
                    {regenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                    {t.plan.regenerate}
                </Button>
                <Button type="button" size="sm" variant="ghost" asChild>
                    <Link href="/stats?tab=weekly">
                        {t.plan.viewWeeklyReport}
                        <ChevronRight className="ml-1 h-4 w-4" />
                    </Link>
                </Button>
            </div>

            <Card>
                <CardHeader className="space-y-1">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                        <CalendarCheck className="h-5 w-5" />
                        {t.plan.todayPlan}
                        <span className="text-sm font-normal text-muted-foreground">{plan.date}</span>
                        {examDaysLeft !== null && examDaysLeft >= 0 && examDaysLeft <= 30 && (
                            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                {t.plan.examDateLabel} · {examDaysLeft} {t.plan.daysUnit}
                            </span>
                        )}
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <span>{t.plan.summary.replace("{count}", String(plan.totalCount)).replace("{minutes}", String(plan.plannedMinutes))}</span>
                        <span>{t.plan.progress.replace("{done}", String(plan.doneCount)).replace("{total}", String(plan.totalCount))}</span>
                        <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            {t.plan.doneMinutes.replace("{minutes}", String(plan.doneMinutes))}
                        </span>
                    </div>
                    <Progress value={rate} className="h-2" />
                </CardHeader>
                <CardContent>
                    {plan.items.length === 0 ? (
                        <EmptyState icon={CalendarX} title={t.plan.emptyTitle} description={t.plan.emptyDesc} />
                    ) : (
                        <div className="space-y-3">
                            {plan.items.map((item, index) => (
                                <PlanItemCard
                                    key={item.id}
                                    item={item}
                                    index={index}
                                    updating={updatingId === item.id}
                                    onToggleDone={(target, done) => { void toggleDone(target, done); }}
                                />
                            ))}
                            {remainingCount === 0 && (
                                <p className="pt-1 text-center text-sm font-medium text-primary">{t.plan.done}</p>
                            )}
                        </div>
                    )}
                </CardContent>
            </Card>

            <StudyPlanPreferencesCard
                preferences={preferences}
                onSaved={(next) => setData((prev) => prev ? { ...prev, preferences: next } : prev)}
            />

            <PlanHistoryCard plans={history?.plans ?? []} todayKey={todayKey} />
        </div>
    );
}
