"use client";

import { StudentFlowersView } from "@/components/flowers/student-flowers-view";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";

export default function FlowersPage() {
    const { t } = useLanguage();
    usePageTitle(t.flowers.student.title);
    return <StudentFlowersView />;
}
