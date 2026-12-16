"use client";

import Link from "next/link";
import { CheckCircle2, ExternalLink, Loader2, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";
import type { StudyPlanItemView } from "@/lib/study-plan/types";

interface PlanItemCardProps {
    item: StudyPlanItemView;
    index: number;
    updating: boolean;
    onToggleDone: (item: StudyPlanItemView, done: boolean) => void;
}

const REASON_CLASS: Record<string, string> = {
    due: "bg-red-500/10 text-red-600 border-red-500/30 dark:text-red-400",
    weak: "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400",
    mistake: "bg-orange-500/10 text-orange-700 border-orange-500/30 dark:text-orange-400",
    low_mastery: "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-400",
};

/** 单条学习计划项：题目摘要、入选原因、完成勾选与练习入口 */
export function PlanItemCard({ item, index, updating, onToggleDone }: PlanItemCardProps) {
    const { t } = useLanguage();
    const { question } = item;
    const difficulty = question.difficultyStars;

    return (
        <div
            className={cn(
                "flex gap-3 rounded-xl border bg-card p-3 transition-colors sm:p-4",
                item.done && "border-primary/30 bg-primary/5",
            )}
        >
            <div className="flex flex-col items-center gap-2 pt-0.5">
                <span className="text-xs font-medium text-muted-foreground">{index + 1}</span>
                <Checkbox
                    checked={item.done}
                    disabled={updating}
                    aria-label={item.done ? t.plan.markUndone : t.plan.markDone}
                    onCheckedChange={(checked) => onToggleDone(item, checked === true)}
                />
                {updating && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className={cn("border", REASON_CLASS[item.reason])}>
                        {t.plan.reasons[item.reason]}
                    </Badge>
                    {item.carriedOver && (
                        <Badge variant="secondary">{t.plan.carriedOver}</Badge>
                    )}
                    {question.subjectName && <Badge variant="secondary">{question.subjectName}</Badge>}
                    {question.masteryStatus === 'mastered' && (
                        <Badge variant="secondary" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" />{t.filter.mastered}
                        </Badge>
                    )}
                    <span className="text-xs text-muted-foreground">{item.estimatedMinutes} {t.plan.minutesUnit}</span>
                </div>
                <p className={cn("text-sm font-medium leading-relaxed", item.done && "text-muted-foreground line-through")}>
                    {question.questionText || t.plan.subjectUnknown}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {question.tags.length > 0 && (
                        <span>{t.plan.knowledgePointLabel}{t.common.colon}{question.tags.slice(0, 4).join(t.common.listSeparator)}</span>
                    )}
                    {typeof difficulty === "number" && difficulty > 0 && (
                        <span className="inline-flex items-center gap-0.5" title={`${t.plan.difficultyLabel} ${difficulty}`}>
                            {t.plan.difficultyLabel}
                            {Array.from({ length: Math.min(5, difficulty) }).map((_, i) => (
                                <Star key={i} className="h-3 w-3 fill-current" />
                            ))}
                        </span>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" asChild>
                        <Link href={`/practice?id=${encodeURIComponent(item.questionId)}`}>
                            <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                            {t.plan.goPractice}
                        </Link>
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={updating}
                        onClick={() => onToggleDone(item, !item.done)}
                    >
                        {item.done ? t.plan.markUndone : t.plan.markDone}
                    </Button>
                </div>
            </div>
        </div>
    );
}
