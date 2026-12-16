"use client";

import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import {
    DAILY_STUDY_MINUTES_PRESETS,
    MAX_DAILY_STUDY_MINUTES,
    MAX_MINUTES_PER_QUESTION,
    MIN_DAILY_STUDY_MINUTES,
    MIN_MINUTES_PER_QUESTION,
    isValidDateKey,
} from "@/lib/study-plan/core";
import { cn } from "@/lib/utils";
import type { StudyPlanPreferences } from "@/lib/study-plan/types";

interface StudyPlanPreferencesCardProps {
    preferences: StudyPlanPreferences;
    onSaved: (preferences: StudyPlanPreferences) => void;
}

/** 学习计划设置：每日可用时长、每题预估耗时与考试日期 */
export function StudyPlanPreferencesCard({ preferences, onSaved }: StudyPlanPreferencesCardProps) {
    const { t } = useLanguage();
    const [dailyMinutes, setDailyMinutes] = useState(String(preferences.dailyStudyMinutes));
    const [minutesPerQuestion, setMinutesPerQuestion] = useState(String(preferences.studyMinutesPerQuestion));
    const [examDate, setExamDate] = useState(preferences.studyExamDate ?? "");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const dailyNumber = Number(dailyMinutes);
    const perQuestionNumber = Number(minutesPerQuestion);
    const valid = Number.isInteger(dailyNumber) && dailyNumber >= MIN_DAILY_STUDY_MINUTES && dailyNumber <= MAX_DAILY_STUDY_MINUTES
        && Number.isInteger(perQuestionNumber) && perQuestionNumber >= MIN_MINUTES_PER_QUESTION && perQuestionNumber <= MAX_MINUTES_PER_QUESTION
        && (examDate === "" || isValidDateKey(examDate));

    const save = async () => {
        if (!valid) {
            setError(t.plan.invalidPreferences);
            return;
        }
        setSaving(true);
        setError(null);
        setMessage(null);
        try {
            await apiClient.patch('/api/user', {
                dailyStudyMinutes: dailyNumber,
                studyMinutesPerQuestion: perQuestionNumber,
                studyExamDate: examDate === "" ? null : examDate,
            });
            onSaved({
                dailyStudyMinutes: dailyNumber,
                studyMinutesPerQuestion: perQuestionNumber,
                studyExamDate: examDate === "" ? null : examDate,
            });
            setMessage(t.plan.preferencesSaved);
        } catch (err) {
            setError(t.plan.preferencesSaveFailed);
            frontendLogger.error('[StudyPlan]', 'Failed to save plan preferences', { error: err });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">{t.plan.settingsTitle}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                    <Label htmlFor="plan-daily-minutes">{t.plan.dailyMinutesLabel}</Label>
                    <div className="flex flex-wrap items-center gap-2">
                        {DAILY_STUDY_MINUTES_PRESETS.map((preset) => (
                            <Button
                                key={preset}
                                type="button"
                                size="sm"
                                variant={dailyNumber === preset ? "default" : "outline"}
                                className={cn("min-w-12")}
                                onClick={() => { setDailyMinutes(String(preset)); setMessage(null); setError(null); }}
                            >
                                {preset}
                            </Button>
                        ))}
                        <Input
                            id="plan-daily-minutes"
                            type="number"
                            inputMode="numeric"
                            min={MIN_DAILY_STUDY_MINUTES}
                            max={MAX_DAILY_STUDY_MINUTES}
                            value={dailyMinutes}
                            onChange={(event) => { setDailyMinutes(event.target.value); setMessage(null); setError(null); }}
                            className="w-24"
                        />
                    </div>
                    <p className="text-xs text-muted-foreground">{t.plan.dailyMinutesDesc}</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                        <Label htmlFor="plan-minutes-per-question">{t.plan.minutesPerQuestionLabel}</Label>
                        <Input
                            id="plan-minutes-per-question"
                            type="number"
                            inputMode="numeric"
                            min={MIN_MINUTES_PER_QUESTION}
                            max={MAX_MINUTES_PER_QUESTION}
                            value={minutesPerQuestion}
                            onChange={(event) => { setMinutesPerQuestion(event.target.value); setMessage(null); setError(null); }}
                            className="w-28"
                        />
                        <p className="text-xs text-muted-foreground">{t.plan.minutesPerQuestionDesc}</p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="plan-exam-date">{t.plan.examDateLabel}</Label>
                        <div className="flex items-center gap-2">
                            <Input
                                id="plan-exam-date"
                                type="date"
                                value={examDate}
                                onChange={(event) => { setExamDate(event.target.value); setMessage(null); setError(null); }}
                                className="w-44"
                            />
                            {examDate && (
                                <Button type="button" size="sm" variant="ghost" onClick={() => { setExamDate(""); setMessage(null); setError(null); }}>
                                    {t.common.cancel}
                                </Button>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground">{t.plan.examDateDesc}</p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <Button type="button" size="sm" onClick={save} disabled={saving || !valid}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {t.plan.savePreferences}
                    </Button>
                    {error && <span className="text-xs text-destructive" role="alert">{error}</span>}
                    {message && <span className="text-xs text-muted-foreground" role="status">{message}</span>}
                </div>
            </CardContent>
        </Card>
    );
}
