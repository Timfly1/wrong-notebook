"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CheckCircle2, Loader2, RefreshCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-time";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFlowerErrorMessage } from "@/lib/flowers/client";
import type { FlowerRedemptionStatus, FlowerRedemptionView } from "@/lib/flowers/shared";

type FilterStatus = "all" | FlowerRedemptionStatus;

const STATUS_VARIANT: Record<FlowerRedemptionStatus, "default" | "secondary" | "destructive" | "outline"> = {
    pending: "outline",
    approved: "secondary",
    rejected: "destructive",
    delivered: "default",
};

export function AdminRedemptionsPanel() {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    const [items, setItems] = useState<FlowerRedemptionView[]>([]);
    const [filter, setFilter] = useState<FilterStatus>("pending");
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setItems(await apiClient.get<FlowerRedemptionView[]>("/api/admin/flowers/redemptions"));
        } catch (error) {
            frontendLogger.error("[AdminFlowers]", "Failed to load redemptions", { error });
            setLoadError(t.flowers.admin.redemptions.loadFailed);
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入兑换审核页时加载兑换申请
        void load();
    }, [load]);

    const statusText = (status: FlowerRedemptionStatus): string => {
        switch (status) {
            case "pending": return t.flowers.student.statusPending;
            case "approved": return t.flowers.student.statusApproved;
            case "rejected": return t.flowers.student.statusRejected;
            case "delivered": return t.flowers.student.statusDelivered;
        }
    };

    const handle = async (item: FlowerRedemptionView, action: "approve" | "reject" | "deliver") => {
        if (busyId) return;
        if (action === "reject" && !(await confirmDialog(t.flowers.admin.redemptions.rejectConfirm, { destructive: true }))) {
            return;
        }
        setBusyId(item.id);
        try {
            await apiClient.patch(`/api/admin/flowers/redemptions/${item.id}`, {
                action,
                note: notes[item.id]?.trim() || null,
            });
            toast.success(t.flowers.admin.redemptions.handled);
            await load();
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.redemptions.handleFailed));
        } finally {
            setBusyId(null);
        }
    };

    const visible = useMemo(
        () => (filter === "all" ? items : items.filter((item) => item.status === filter)),
        [items, filter],
    );

    const filters: FilterStatus[] = ["pending", "approved", "delivered", "rejected", "all"];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                {filters.map((value) => (
                    <Button
                        key={value}
                        size="sm"
                        variant={filter === value ? "default" : "outline"}
                        onClick={() => setFilter(value)}
                    >
                        {value === "all" ? t.flowers.admin.redemptions.filterAll : statusText(value)}
                    </Button>
                ))}
                <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
                    <RefreshCw className="mr-1 h-4 w-4" />
                    {t.flowers.retry}
                </Button>
            </div>

            {loading && items.length === 0 ? (
                <div className="flex justify-center py-10">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
            ) : loadError ? (
                <div className="space-y-3 py-6">
                    <p className="text-sm text-muted-foreground">{loadError}</p>
                    <Button variant="outline" onClick={() => void load()}>
                        <RefreshCw className="mr-2 h-4 w-4" />
                        {t.flowers.retry}
                    </Button>
                </div>
            ) : visible.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t.flowers.admin.redemptions.empty}</p>
            ) : (
                <div className="space-y-3">
                    {visible.map((item) => (
                        <Card key={item.id} className="border shadow-sm">
                            <CardContent className="space-y-3 p-4">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0 space-y-1">
                                        <p className="font-medium break-words">
                                            {item.rewardName}
                                            <span className="ml-2 text-sm font-normal text-muted-foreground">-{item.cost}</span>
                                        </p>
                                        <p className="text-sm text-muted-foreground break-words">
                                            {item.userName || item.userEmail || item.userId}
                                            {item.userName && item.userEmail ? `（${item.userEmail}）` : ""}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatDateTime(item.createdAt, "yyyy-MM-dd HH:mm", timeZone)}
                                            {item.handledAt && ` · ${t.flowers.student.handledAt.replace("{time}", formatDateTime(item.handledAt, "yyyy-MM-dd HH:mm", timeZone))}`}
                                        </p>
                                    </div>
                                    <Badge variant={STATUS_VARIANT[item.status]}>{statusText(item.status)}</Badge>
                                </div>
                                {item.note && <p className="text-xs text-muted-foreground break-words">{t.flowers.student.note.replace("{note}", item.note)}</p>}
                                {(item.status === "pending" || item.status === "approved") && (
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                        <Input
                                            value={notes[item.id] ?? ""}
                                            placeholder={t.flowers.admin.redemptions.notePlaceholder}
                                            maxLength={500}
                                            onChange={(event) => setNotes((prev) => ({ ...prev, [item.id]: event.target.value }))}
                                        />
                                        <div className="flex flex-wrap gap-2">
                                            {item.status === "pending" && (
                                                <Button size="sm" disabled={busyId === item.id} onClick={() => void handle(item, "approve")}>
                                                    <Check className="mr-1 h-4 w-4" />
                                                    {t.flowers.admin.redemptions.approve}
                                                </Button>
                                            )}
                                            {item.status === "approved" && (
                                                <Button size="sm" disabled={busyId === item.id} onClick={() => void handle(item, "deliver")}>
                                                    <CheckCircle2 className="mr-1 h-4 w-4" />
                                                    {t.flowers.admin.redemptions.deliver}
                                                </Button>
                                            )}
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="text-destructive"
                                                disabled={busyId === item.id}
                                                onClick={() => void handle(item, "reject")}
                                            >
                                                <X className="mr-1 h-4 w-4" />
                                                {t.flowers.admin.redemptions.reject}
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}
