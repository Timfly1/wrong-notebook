"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFlowerErrorMessage } from "@/lib/flowers/client";
import type { FlowerRulesConfig, FlowerRulesResponse } from "@/lib/flowers/shared";

function toConfig(data: FlowerRulesResponse): FlowerRulesConfig {
    return {
        reviewCorrectEnabled: data.reviewCorrectEnabled,
        reviewCorrectAmount: data.reviewCorrectAmount,
        variantCorrectEnabled: data.variantCorrectEnabled,
        variantCorrectAmount: data.variantCorrectAmount,
        dailyCap: data.dailyCap,
        examTiers: data.examTiers.map((tier) => ({ ...tier })),
        streakTiers: data.streakTiers.map((tier) => ({ ...tier })),
    };
}

function toInt(value: string): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}

export function AdminRulesPanel() {
    const { t } = useLanguage();
    const [config, setConfig] = useState<FlowerRulesConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const data = await apiClient.get<FlowerRulesResponse>("/api/admin/flowers/rules");
            setConfig(toConfig(data));
        } catch (error) {
            frontendLogger.error("[AdminFlowers]", "Failed to load rules", { error });
            setLoadError(t.flowers.admin.rules.loadFailed);
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入规则配置页时加载当前规则
        void load();
    }, [load]);

    const save = async () => {
        if (!config || saving) return;
        setSaving(true);
        try {
            const saved = await apiClient.put<FlowerRulesResponse>("/api/admin/flowers/rules", config);
            setConfig(toConfig(saved));
            toast.success(t.flowers.admin.rules.saved);
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.rules.saveFailed));
        } finally {
            setSaving(false);
        }
    };

    if (loading && !config) {
        return (
            <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
        );
    }
    if (!config) {
        return (
            <div className="space-y-3 py-6">
                <p className="text-sm text-muted-foreground">{loadError || t.flowers.admin.rules.loadFailed}</p>
                <Button variant="outline" onClick={() => void load()}>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    {t.flowers.retry}
                </Button>
            </div>
        );
    }

    const updateConfig = (patch: Partial<FlowerRulesConfig>) => setConfig((prev) => (prev ? { ...prev, ...patch } : prev));
    const updateExamTier = (index: number, patch: Partial<{ minRate: number; amount: number }>) => {
        setConfig((prev) => prev ? {
            ...prev,
            examTiers: prev.examTiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)),
        } : prev);
    };
    const updateStreakTier = (index: number, patch: Partial<{ days: number; amount: number; enabled: boolean }>) => {
        setConfig((prev) => prev ? {
            ...prev,
            streakTiers: prev.streakTiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)),
        } : prev);
    };

    return (
        <div className="space-y-4">
            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t.flowers.admin.rules.reviewCorrect}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap items-end gap-4">
                    <div className="flex items-center gap-2">
                        <Switch
                            checked={config.reviewCorrectEnabled}
                            onCheckedChange={(checked) => updateConfig({ reviewCorrectEnabled: checked })}
                        />
                        <span className="text-sm">{t.common.activate}</span>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="flower-review-amount">{t.flowers.admin.rules.amountPerQuestion}</Label>
                        <Input
                            id="flower-review-amount"
                            type="number"
                            min={0}
                            className="w-36"
                            value={config.reviewCorrectAmount}
                            onChange={(event) => updateConfig({ reviewCorrectAmount: toInt(event.target.value) })}
                        />
                    </div>
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t.flowers.admin.rules.variantCorrect}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap items-end gap-4">
                    <div className="flex items-center gap-2">
                        <Switch
                            checked={config.variantCorrectEnabled}
                            onCheckedChange={(checked) => updateConfig({ variantCorrectEnabled: checked })}
                        />
                        <span className="text-sm">{t.common.activate}</span>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="flower-variant-amount">{t.flowers.admin.rules.amountPerQuestion}</Label>
                        <Input
                            id="flower-variant-amount"
                            type="number"
                            min={0}
                            className="w-36"
                            value={config.variantCorrectAmount}
                            onChange={(event) => updateConfig({ variantCorrectAmount: toInt(event.target.value) })}
                        />
                    </div>
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t.flowers.admin.rules.dailyCap}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                    <Input
                        type="number"
                        min={0}
                        className="w-36"
                        value={config.dailyCap}
                        onChange={(event) => updateConfig({ dailyCap: toInt(event.target.value) })}
                    />
                    <p className="text-xs text-muted-foreground">{t.flowers.admin.rules.dailyCapHint}</p>
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t.flowers.admin.rules.examTiersTitle}</CardTitle>
                    <CardDescription>{t.flowers.admin.rules.examTiersDesc}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {config.examTiers.length === 0 && (
                        <p className="text-sm text-muted-foreground">{t.flowers.admin.rules.examTiersEmpty}</p>
                    )}
                    {config.examTiers.map((tier, index) => (
                        <div key={index} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
                            <div className="space-y-1">
                                <Label>{t.flowers.admin.rules.minRate}</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    max={100}
                                    className="w-32"
                                    value={tier.minRate}
                                    onChange={(event) => updateExamTier(index, { minRate: Math.min(100, toInt(event.target.value)) })}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label>{t.flowers.admin.rules.tierAmount}</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    className="w-32"
                                    value={tier.amount}
                                    onChange={(event) => updateExamTier(index, { amount: toInt(event.target.value) })}
                                />
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive"
                                onClick={() => updateConfig({ examTiers: config.examTiers.filter((_, i) => i !== index) })}
                            >
                                <Trash2 className="mr-1 h-4 w-4" />
                                {t.flowers.admin.rules.deleteTier}
                            </Button>
                        </div>
                    ))}
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => updateConfig({ examTiers: [...config.examTiers, { minRate: 0, amount: 0 }] })}
                    >
                        <Plus className="mr-1 h-4 w-4" />
                        {t.flowers.admin.rules.addTier}
                    </Button>
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t.flowers.admin.rules.streakTiersTitle}</CardTitle>
                    <CardDescription>{t.flowers.admin.rules.streakTiersDesc}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {config.streakTiers.length === 0 && (
                        <p className="text-sm text-muted-foreground">{t.flowers.admin.rules.streakTiersEmpty}</p>
                    )}
                    {config.streakTiers.map((tier, index) => (
                        <div key={index} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
                            <div className="space-y-1">
                                <Label>{t.flowers.admin.rules.streakDays}</Label>
                                <Input
                                    type="number"
                                    min={1}
                                    className="w-28"
                                    value={tier.days}
                                    onChange={(event) => updateStreakTier(index, { days: Math.max(1, toInt(event.target.value)) })}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label>{t.flowers.admin.rules.streakAmount}</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    className="w-28"
                                    value={tier.amount}
                                    onChange={(event) => updateStreakTier(index, { amount: toInt(event.target.value) })}
                                />
                            </div>
                            <div className="flex items-center gap-2 pb-2">
                                <Switch
                                    checked={tier.enabled}
                                    onCheckedChange={(checked) => updateStreakTier(index, { enabled: checked })}
                                />
                                <span className="text-sm">{t.flowers.admin.rules.streakEnabled}</span>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive"
                                onClick={() => updateConfig({ streakTiers: config.streakTiers.filter((_, i) => i !== index) })}
                            >
                                <Trash2 className="mr-1 h-4 w-4" />
                                {t.flowers.admin.rules.deleteTier}
                            </Button>
                        </div>
                    ))}
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => updateConfig({ streakTiers: [...config.streakTiers, { days: 3, amount: 0, enabled: true }] })}
                    >
                        <Plus className="mr-1 h-4 w-4" />
                        {t.flowers.admin.rules.addStreak}
                    </Button>
                </CardContent>
            </Card>

            <div className="flex justify-end">
                <Button onClick={() => void save()} disabled={saving}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {t.flowers.admin.rules.save}
                </Button>
            </div>
        </div>
    );
}
