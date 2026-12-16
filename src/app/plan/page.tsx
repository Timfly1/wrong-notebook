"use client";

import { CalendarCheck } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { StudyPlanView } from "@/components/plan/study-plan-view";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";

/** 每日学习计划页面 */
export default function PlanPage() {
    const { t } = useLanguage();
    usePageTitle(t.plan.title);

    return (
        <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 md:px-8 md:py-8">
            <PageHeader
                title={(
                    <span className="flex items-center gap-2">
                        <CalendarCheck className="h-6 w-6" />
                        {t.plan.title}
                    </span>
                )}
                description={t.plan.subtitle}
            />
            <StudyPlanView />
        </main>
    );
}
