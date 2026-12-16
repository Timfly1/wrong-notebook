"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, Gift, History, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-time";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFlowerErrorMessage } from "@/lib/flowers/client";
import type { FlowerRedemptionStatus, FlowerRewardView, StudentFlowerSummary } from "@/lib/flowers/shared";

const STATUS_VARIANT: Record<FlowerRedemptionStatus, "default" | "secondary" | "destructive" | "outline"> = {
    pending: "outline",
    approved: "secondary",
    rejected: "destructive",
    delivered: "default",
};

function statusLabel(t: ReturnType<typeof useLanguage>["t"], status: FlowerRedemptionStatus): string {
    switch (status) {
        case "pending": return t.flowers.student.statusPending;
        case "approved": return t.flowers.student.statusApproved;
        case "rejected": return t.flowers.student.statusRejected;
        case "delivered": return t.flowers.student.statusDelivered;
    }
}

function RewardIcon({ image }: { image: string | null }) {
    if (image && /^(https?:|data:image\/|\/)/.test(image)) {
        return (
            <img src={image} alt="" className="h-11 w-11 rounded-lg object-cover" />
        );
    }
    return <span className="text-3xl leading-none">{image || "🎁"}</span>;
}

export function StudentFlowersView() {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    const [summary, setSummary] = useState<StudentFlowerSummary | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [redeemingId, setRedeemingId] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const data = await apiClient.get<StudentFlowerSummary>("/api/flowers");
            setSummary(data);
        } catch (error) {
            frontendLogger.error("[StudentFlowers]", "Failed to load flower summary", { error });
            setLoadError(t.flowers.student.loadFailed);
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：首次挂载加载当前用户的小红花概览
        void load();
    }, [load]);

    const handleRedeem = async (reward: FlowerRewardView) => {
        if (!summary || redeemingId) return;
        if (reward.stock <= 0) {
            toast.warning(t.flowers.student.noStock);
            return;
        }
        if (summary.balance < reward.cost) {
            toast.warning(t.flowers.student.insufficientWithNeed.replace("{need}", String(reward.cost - summary.balance)));
            return;
        }
        const confirmed = await confirmDialog(
            t.flowers.student.redeemConfirm.replace("{name}", reward.name).replace("{cost}", String(reward.cost)),
        );
        if (!confirmed) return;
        setRedeemingId(reward.id);
        try {
            await apiClient.post("/api/flowers/redeem", { rewardId: reward.id });
            toast.success(t.flowers.student.redeemSuccess);
            await load();
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.student.redeemFailed));
        } finally {
            setRedeemingId(null);
        }
    };

    if (loading && !summary) {
        return (
            <main className="mx-auto max-w-4xl px-4 py-6 md:px-8 md:py-8">
                <div className="flex items-center justify-center min-h-[40vh]">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
            </main>
        );
    }

    if (!summary) {
        return (
            <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 md:px-8 md:py-8">
                <p className="text-muted-foreground">{loadError || t.flowers.student.loadFailed}</p>
                <Button onClick={() => void load()}>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    {t.flowers.retry}
                </Button>
            </main>
        );
    }

    const todayPercent = summary.dailyCap > 0 ? Math.min(100, Math.round((summary.todayEarned / summary.dailyCap) * 100)) : null;

    return (
        <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 md:px-8 md:py-8">
            <PageHeader title={t.flowers.student.title} description={t.flowers.student.subtitle} />

            <section className="grid gap-4 sm:grid-cols-2">
                <Card className="border-0 bg-gradient-to-br from-rose-500 to-orange-400 text-white shadow-sm">
                    <CardContent className="flex items-center gap-4 p-5">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20">
                            <Award className="h-7 w-7" />
                        </div>
                        <div>
                            <p className="text-sm text-white/85">{t.flowers.student.balance}</p>
                            <p className="text-3xl font-bold leading-tight">
                                {summary.balance}
                                <span className="ml-1 text-base font-normal text-white/85">{t.flowers.student.unit}</span>
                            </p>
                        </div>
                    </CardContent>
                </Card>
                <Card className="border-0 shadow-sm">
                    <CardContent className="space-y-3 p-5">
                        <p className="text-sm text-muted-foreground">{t.flowers.student.todayEarned}</p>
                        <p className="text-lg font-semibold">
                            {summary.dailyCap > 0
                                ? t.flowers.student.todayCap
                                    .replace("{earned}", String(summary.todayEarned))
                                    .replace("{cap}", String(summary.dailyCap))
                                : t.flowers.student.todayUnlimited.replace("{earned}", String(summary.todayEarned))}
                        </p>
                        {todayPercent !== null && (
                            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${todayPercent}%` }} />
                            </div>
                        )}
                    </CardContent>
                </Card>
            </section>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <Gift className="h-5 w-5 text-rose-500" />
                        {t.flowers.student.rewardsTitle}
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    {summary.rewards.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t.flowers.student.rewardsEmpty}</p>
                    ) : (
                        <div className="grid gap-3 sm:grid-cols-2">
                            {summary.rewards.map((reward) => {
                                const canRedeem = summary.balance >= reward.cost && reward.stock > 0;
                                return (
                                    <div key={reward.id} className="flex flex-col gap-3 rounded-xl border p-4">
                                        <div className="flex items-start gap-3">
                                            <RewardIcon image={reward.image} />
                                            <div className="min-w-0 flex-1 space-y-1">
                                                <p className="font-medium break-words">{reward.name}</p>
                                                {reward.description && (
                                                    <p className="text-xs text-muted-foreground break-words">{reward.description}</p>
                                                )}
                                                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                                                    <span className="font-medium text-rose-600 dark:text-rose-400">
                                                        {t.flowers.student.cost.replace("{cost}", String(reward.cost))}
                                                    </span>
                                                    <span>{t.flowers.student.stock.replace("{stock}", String(reward.stock))}</span>
                                                </div>
                                            </div>
                                        </div>
                                        <Button
                                            size="sm"
                                            className="w-full sm:w-auto sm:self-end"
                                            disabled={redeemingId !== null || reward.stock <= 0}
                                            variant={canRedeem ? "default" : "outline"}
                                            onClick={() => void handleRedeem(reward)}
                                        >
                                            {redeemingId === reward.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                            {reward.stock <= 0 ? t.flowers.student.noStock : t.flowers.student.redeem}
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <History className="h-5 w-5 text-blue-500" />
                        {t.flowers.student.transactionsTitle}
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    {summary.transactions.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t.flowers.student.transactionsEmpty}</p>
                    ) : (
                        <ul className="divide-y">
                            {summary.transactions.map((item) => (
                                <li key={item.id} className="flex items-center gap-3 py-2.5 text-sm">
                                    <div className="min-w-0 flex-1">
                                        <p className="break-words">{item.reason}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatDateTime(item.createdAt, "yyyy-MM-dd HH:mm", timeZone)}
                                        </p>
                                    </div>
                                    <span className={item.delta > 0 ? "font-semibold text-rose-600 dark:text-rose-400" : "font-semibold text-muted-foreground"}>
                                        {item.delta > 0 ? `+${item.delta}` : item.delta}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-lg">{t.flowers.student.redemptionsTitle}</CardTitle>
                    <CardDescription>{summary.redemptions.length > 0 ? `${summary.redemptions.length}` : ""}</CardDescription>
                </CardHeader>
                <CardContent>
                    {summary.redemptions.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t.flowers.student.redemptionsEmpty}</p>
                    ) : (
                        <ul className="divide-y">
                            {summary.redemptions.map((item) => (
                                <li key={item.id} className="space-y-1 py-2.5 text-sm">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="min-w-0 flex-1 font-medium break-words">{item.rewardName}</span>
                                        <span className="text-muted-foreground">-{item.cost}</span>
                                        <Badge variant={STATUS_VARIANT[item.status]}>{statusLabel(t, item.status)}</Badge>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {formatDateTime(item.createdAt, "yyyy-MM-dd HH:mm", timeZone)}
                                        {item.handledAt && ` · ${t.flowers.student.handledAt.replace("{time}", formatDateTime(item.handledAt, "yyyy-MM-dd HH:mm", timeZone))}`}
                                    </p>
                                    {item.note && <p className="text-xs text-muted-foreground break-words">{t.flowers.student.note.replace("{note}", item.note)}</p>}
                                </li>
                            ))}
                        </ul>
                    )}
                </CardContent>
            </Card>
        </main>
    );
}
