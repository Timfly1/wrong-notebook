"use client";

import { Gift, ListChecks, Settings2, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLanguage } from "@/contexts/LanguageContext";
import { AdminManualPanel } from "./admin-manual-panel";
import { AdminRedemptionsPanel } from "./admin-redemptions-panel";
import { AdminRewardsPanel } from "./admin-rewards-panel";
import { AdminRulesPanel } from "./admin-rules-panel";

export function AdminFlowersView() {
    const { t } = useLanguage();
    return (
        <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 md:px-8 md:py-8">
            <PageHeader title={t.flowers.admin.title} description={t.flowers.admin.subtitle} backHref="/admin" />
            <Tabs defaultValue="rules" className="w-full">
                <TabsList className="mb-4 grid h-auto w-full grid-cols-2 gap-1 sm:inline-flex sm:h-10 sm:w-auto">
                    <TabsTrigger value="rules" className="gap-1.5">
                        <Settings2 className="h-4 w-4" />
                        {t.flowers.admin.tabsRules}
                    </TabsTrigger>
                    <TabsTrigger value="rewards" className="gap-1.5">
                        <Gift className="h-4 w-4" />
                        {t.flowers.admin.tabsRewards}
                    </TabsTrigger>
                    <TabsTrigger value="redemptions" className="gap-1.5">
                        <ListChecks className="h-4 w-4" />
                        {t.flowers.admin.tabsRedemptions}
                    </TabsTrigger>
                    <TabsTrigger value="manual" className="gap-1.5">
                        <SlidersHorizontal className="h-4 w-4" />
                        {t.flowers.admin.tabsManual}
                    </TabsTrigger>
                </TabsList>
                <TabsContent value="rules"><AdminRulesPanel /></TabsContent>
                <TabsContent value="rewards"><AdminRewardsPanel /></TabsContent>
                <TabsContent value="redemptions"><AdminRedemptionsPanel /></TabsContent>
                <TabsContent value="manual"><AdminManualPanel /></TabsContent>
            </Tabs>
        </main>
    );
}
