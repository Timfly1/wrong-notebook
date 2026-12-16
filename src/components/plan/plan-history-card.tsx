"use client";

import { CalendarClock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";
import type { StudyPlanView } from "@/lib/study-plan/types";

interface PlanHistoryCardProps {
    plans: StudyPlanView[];
    todayKey: string;
}

/** 历史计划列表：展示近 7 天每天的计划完成情况 */
export function PlanHistoryCard({ plans, todayKey }: PlanHistoryCardProps) {
    const { t } = useLanguage();
    const sorted = [...plans].sort((a, b) => b.date.localeCompare(a.date));

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                    <CalendarClock className="h-4 w-4" />
                    {t.plan.historyTitle}
                </CardTitle>
            </CardHeader>
            <CardContent>
                {sorted.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t.plan.historyEmpty}</p>
                ) : (
                    <div className="space-y-2">
                        {sorted.map((plan) => {
                            const rate = plan.totalCount > 0 ? Math.round((plan.doneCount / plan.totalCount) * 100) : 0;
                            return (
                                <div key={plan.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                                    <span className="font-medium">{plan.date}</span>
                                    {plan.date === todayKey && (
                                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{t.plan.todayPlan}</span>
                                    )}
                                    <span className="text-muted-foreground">
                                        {t.plan.historyProgress.replace("{done}", String(plan.doneCount)).replace("{total}", String(plan.totalCount))}
                                    </span>
                                    <span className="ml-auto text-xs text-muted-foreground">{plan.plannedMinutes} min</span>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted sm:w-24">
                                        <div className={cn("h-full rounded-full bg-primary transition-all")} style={{ width: `${rate}%` }} />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
