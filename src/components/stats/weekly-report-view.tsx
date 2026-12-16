"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Loader2, Printer, Target, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { Progress } from "@/components/ui/progress";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { cn } from "@/lib/utils";
import type { WeeklyReportResponse } from "@/lib/study-plan/types";

function deltaText(value: number | null, t: { more: string; less: string; unchanged: string }, percent = false): string | null {
    if (value === null) return null;
    const rounded = percent ? Math.round(value * 1000) / 10 : value;
    if (rounded === 0) return t.unchanged;
    const amount = percent ? `${Math.abs(rounded)}%` : String(Math.abs(rounded));
    return rounded > 0 ? `${t.more} +${amount}` : `${t.less} -${amount}`;
}

interface MetricCardProps {
    label: string;
    value: string;
    hint?: string | null;
    delta?: string | null;
}

function MetricCard({ label, value, hint, delta }: MetricCardProps) {
    return (
        <div className="rounded-xl border bg-card p-3 print:break-inside-avoid print:shadow-none">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
            {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
            {delta && <p className="mt-1 text-xs font-medium text-primary">{delta}</p>}
        </div>
    );
}

/** 学习周报视图：近 7 天汇总、Top3 薄弱点、下周建议、学习热力与打印 */
export function WeeklyReportView() {
    const { t } = useLanguage();
    const [offset, setOffset] = useState(0);
    const [report, setReport] = useState<WeeklyReportResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    const load = useCallback(async (targetOffset: number) => {
        setLoading(true);
        setError(false);
        try {
            const data = await apiClient.get<WeeklyReportResponse>(`/api/stats/weekly-report?weekOffset=${targetOffset}`);
            setReport(data);
        } catch (err) {
            setError(true);
            frontendLogger.error('[WeeklyReport]', 'Failed to load weekly report', { error: err });
        } finally {
            setLoading(false);
        }
    }, []);

    // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换周期时请求周报数据
    useEffect(() => { void load(offset); }, [load, offset]);

    if (loading) {
        return (
            <div className="flex justify-center py-16">
                <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Loader2 className="h-7 w-7 animate-spin" />
                    <p className="text-sm">{t.weeklyReport.loading}</p>
                </div>
            </div>
        );
    }

    if (error || !report) {
        return (
            <LoadErrorState
                title={t.weeklyReport.loadFailed}
                description={t.plan.loadFailedDesc}
                retryLabel={t.weeklyReport.retry}
                onRetry={() => void load(offset)}
            />
        );
    }

    const { metrics, deltas, topWeakTags, suggestions, days } = report;
    const correctRateText = metrics.correctRate === null ? t.weeklyReport.noData : `${Math.round(metrics.correctRate * 100)}%`;
    const planRateText = metrics.planCompletionRate === null ? t.weeklyReport.noData : `${Math.round(metrics.planCompletionRate * 100)}%`;
    const maxDaily = Math.max(1, ...days.map((day) => day.errors + day.practices));

    return (
        <div className="space-y-4 print:space-y-3 print:text-black">
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setOffset((value) => value + 1)}>
                        <ChevronLeft className="mr-1 h-4 w-4" />
                        {t.weeklyReport.prevWeek}
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setOffset((value) => Math.max(0, value - 1))} disabled={offset === 0}>
                        {t.weeklyReport.nextWeek}
                        <ChevronRight className="ml-1 h-4 w-4" />
                    </Button>
                    {offset > 0 && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setOffset(0)}>{t.weeklyReport.currentWeek}</Button>
                    )}
                </div>
                <Button type="button" size="sm" onClick={() => window.print()}>
                    <Printer className="mr-2 h-4 w-4" />
                    {t.weeklyReport.print}
                </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3">
                <div>
                    <p className="text-xs text-muted-foreground">{t.weeklyReport.period}</p>
                    <p className="text-base font-semibold">{report.startKey} ~ {report.endKey}</p>
                </div>
                <Badge variant="secondary">{t.weeklyReport.dueToday}: {report.dueToday}</Badge>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <MetricCard
                    label={t.weeklyReport.newErrors}
                    value={String(metrics.newErrorCount)}
                    hint={t.weeklyReport.itemsUnit}
                    delta={deltaText(deltas.newErrorCount, t.weeklyReport)}
                />
                <MetricCard
                    label={t.weeklyReport.practiceCount}
                    value={String(metrics.practiceCount)}
                    delta={deltaText(deltas.practiceCount, t.weeklyReport)}
                />
                <MetricCard
                    label={t.weeklyReport.correctRate}
                    value={correctRateText}
                    hint={`${metrics.correctCount}/${metrics.correctCount + metrics.wrongCount}`}
                    delta={deltaText(deltas.correctRate, t.weeklyReport, true)}
                />
                <MetricCard
                    label={t.weeklyReport.newlyMastered}
                    value={String(metrics.newlyMasteredCount)}
                    delta={deltaText(deltas.newlyMasteredCount, t.weeklyReport)}
                />
                <MetricCard
                    label={t.weeklyReport.newlyMasteredTags}
                    value={String(metrics.newlyMasteredTagCount)}
                    delta={deltaText(deltas.newlyMasteredTagCount, t.weeklyReport)}
                />
                <MetricCard
                    label={t.weeklyReport.checkinDays}
                    value={`${report.checkinDays}/${days.length}`}
                    hint={t.weeklyReport.daysUnit}
                />
                <MetricCard
                    label={t.weeklyReport.planCompletion}
                    value={planRateText}
                    hint={t.weeklyReport.planDone.replace("{done}", String(metrics.planDoneItems)).replace("{total}", String(metrics.planTotalItems))}
                />
            </div>

            <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
                <Card className="print:break-inside-avoid print:shadow-none">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Award className="h-4 w-4" />
                            {t.weeklyReport.topWeakTags}
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        {topWeakTags.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t.weeklyReport.noWeakTags}</p>
                        ) : topWeakTags.map((entry, index) => (
                            <div key={`${entry.tag}-${index}`} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
                                <div className="min-w-0">
                                    <p className="truncate font-medium">{index + 1}. {entry.tag}</p>
                                    <p className="text-xs text-muted-foreground">{entry.subjectName}</p>
                                </div>
                                <span className="shrink-0 text-xs text-muted-foreground">
                                    {t.weeklyReport.unmasteredCount.replace("{count}", String(entry.unmastered))}
                                </span>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="print:break-inside-avoid print:shadow-none">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Target className="h-4 w-4" />
                            {t.weeklyReport.suggestions}
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <ol className="space-y-2 text-sm">
                            {suggestions.map((suggestion, index) => (
                                <li key={index} className="flex gap-2">
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{index + 1}</span>
                                    <span className="leading-relaxed">{suggestion}</span>
                                </li>
                            ))}
                        </ol>
                    </CardContent>
                </Card>
            </div>

            <Card className="print:break-inside-avoid print:shadow-none">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                        <CalendarDays className="h-4 w-4" />
                        {t.weeklyReport.heatmapTitle}
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="grid grid-cols-7 gap-2">
                        {days.map((day) => {
                            const total = day.errors + day.practices;
                            const level = total === 0 ? 0 : Math.min(4, Math.ceil((total / maxDaily) * 4));
                            return (
                                <div key={day.date} className="flex flex-col items-center gap-1 text-center">
                                    <div
                                        className={cn(
                                            "flex h-12 w-full items-center justify-center rounded-lg border text-xs font-semibold",
                                            level === 0 && "bg-muted text-muted-foreground",
                                            level === 1 && "bg-primary/15 text-foreground",
                                            level === 2 && "bg-primary/30 text-foreground",
                                            level === 3 && "bg-primary/55 text-foreground",
                                            level === 4 && "bg-primary/80 text-primary-foreground",
                                        )}
                                    >
                                        {total}
                                    </div>
                                    <span className="text-[10px] text-muted-foreground">{day.date.slice(5)}</span>
                                </div>
                            );
                        })}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
                        <span>{t.weeklyReport.errorsLabel}: {days.reduce((sum, day) => sum + day.errors, 0)}</span>
                        <span>{t.weeklyReport.practicesLabel}: {days.reduce((sum, day) => sum + day.practices, 0)}</span>
                    </div>
                    {metrics.planTotalItems > 0 && (
                        <div className="mt-3 space-y-1 print:hidden">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <ClipboardList className="h-3.5 w-3.5" />
                                {t.weeklyReport.planDone.replace("{done}", String(metrics.planDoneItems)).replace("{total}", String(metrics.planTotalItems))}
                                <TrendingUp className="ml-auto h-3.5 w-3.5" />
                            </div>
                            <Progress value={(metrics.planCompletionRate ?? 0) * 100} className="h-1.5" />
                        </div>
                    )}
                </CardContent>
            </Card>

            <p className="hidden text-center text-xs text-muted-foreground print:block">{t.weeklyReport.printFooter}</p>
        </div>
    );
}
