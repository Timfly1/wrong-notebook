"use client";

import { useCallback, useEffect, useState } from "react";
import { Coins, Loader2, RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-time";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFlowerErrorMessage } from "@/lib/flowers/client";
import type { AdminFlowerStudent, FlowerTransactionView } from "@/lib/flowers/shared";
import { cn } from "@/lib/utils";

export function AdminManualPanel() {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    const [students, setStudents] = useState<AdminFlowerStudent[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [transactions, setTransactions] = useState<FlowerTransactionView[]>([]);
    const [txLoading, setTxLoading] = useState(false);
    const [adjustType, setAdjustType] = useState<"grant" | "deduct">("grant");
    const [amount, setAmount] = useState("");
    const [reason, setReason] = useState("");
    const [saving, setSaving] = useState(false);

    const loadStudents = useCallback(async (): Promise<AdminFlowerStudent[]> => {
        setLoading(true);
        setLoadError(null);
        try {
            const list = await apiClient.get<AdminFlowerStudent[]>("/api/admin/flowers/students");
            setStudents(list);
            setSelectedId((prev) => {
                if (prev && list.some((item) => item.id === prev)) return prev;
                return list[0]?.id ?? null;
            });
            return list;
        } catch (error) {
            frontendLogger.error("[AdminFlowers]", "Failed to load student balances", { error });
            setLoadError(t.flowers.admin.manual.loadFailed);
            return [];
        } finally {
            setLoading(false);
        }
    }, [t]);

    const loadTransactions = useCallback(async (userId: string | null) => {
        if (!userId) {
            setTransactions([]);
            return;
        }
        setTxLoading(true);
        try {
            setTransactions(await apiClient.get<FlowerTransactionView[]>(`/api/admin/flowers/transactions?userId=${encodeURIComponent(userId)}`));
        } catch (error) {
            frontendLogger.error("[AdminFlowers]", "Failed to load student transactions", { error });
            setTransactions([]);
        } finally {
            setTxLoading(false);
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入学生流水页时加载学生余额列表
        void loadStudents();
    }, [loadStudents]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：切换学生时加载该学生的流水
        void loadTransactions(selectedId);
    }, [selectedId, loadTransactions]);

    const selected = students.find((item) => item.id === selectedId) ?? null;

    const submit = async () => {
        if (!selectedId || saving) return;
        const parsedAmount = Number(amount);
        if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
            toast.error(t.flowers.admin.manual.invalidAmount);
            return;
        }
        if (!reason.trim()) {
            toast.error(t.flowers.errors.REASON_REQUIRED);
            return;
        }
        setSaving(true);
        try {
            await apiClient.post("/api/admin/flowers/transactions", {
                userId: selectedId,
                delta: adjustType === "grant" ? parsedAmount : -parsedAmount,
                reason: reason.trim(),
            });
            toast.success(t.flowers.admin.manual.success);
            setAmount("");
            setReason("");
            await loadStudents();
            await loadTransactions(selectedId);
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.manual.failed));
        } finally {
            setSaving(false);
        }
    };

    if (loading && students.length === 0) {
        return (
            <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
        );
    }
    if (loadError && students.length === 0) {
        return (
            <div className="space-y-3 py-6">
                <p className="text-sm text-muted-foreground">{loadError}</p>
                <Button variant="outline" onClick={() => void loadStudents()}>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    {t.flowers.retry}
                </Button>
            </div>
        );
    }
    if (students.length === 0) {
        return <p className="text-sm text-muted-foreground">{t.flowers.admin.manual.noStudents}</p>;
    }

    return (
        <div className="grid gap-4 lg:grid-cols-2">
            <Card className="border-0 shadow-sm lg:col-span-2">
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Coins className="h-5 w-5 text-amber-500" />
                        {t.flowers.admin.manual.studentsTitle}
                    </CardTitle>
                    <CardDescription>{t.flowers.admin.manual.selectHint}</CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {students.map((student) => (
                            <button
                                key={student.id}
                                type="button"
                                onClick={() => setSelectedId(student.id)}
                                className={cn(
                                    "rounded-lg border p-3 text-left transition-colors hover:bg-muted/50",
                                    student.id === selectedId && "border-primary bg-primary/5",
                                )}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="min-w-0 truncate font-medium">{student.name || student.email}</span>
                                    {!student.isActive && <Badge variant="secondary">{t.common.inactive}</Badge>}
                                </div>
                                <p className="truncate text-xs text-muted-foreground">{student.email}</p>
                                <div className="mt-2 flex items-center justify-between text-sm">
                                    <span>
                                        {t.flowers.admin.manual.balance} <span className="font-semibold text-rose-600 dark:text-rose-400">{student.balance}</span>
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {t.flowers.admin.manual.todayEarned} +{student.todayEarned}
                                    </span>
                                </div>
                            </button>
                        ))}
                    </div>
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">{t.flowers.admin.manual.adjustTitle}</CardTitle>
                    <CardDescription>{t.flowers.admin.manual.adjustDesc}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="space-y-1">
                        <Label>{t.flowers.admin.manual.student}</Label>
                        <div className="rounded-md border px-3 py-2 text-sm">
                            {selected ? `${selected.name || selected.email}（${selected.email}）` : t.flowers.admin.manual.selectStudent}
                        </div>
                    </div>
                    <div className="space-y-1">
                        <Label>{t.flowers.admin.manual.type}</Label>
                        <div className="flex gap-2">
                            <Button
                                type="button"
                                size="sm"
                                variant={adjustType === "grant" ? "default" : "outline"}
                                onClick={() => setAdjustType("grant")}
                            >
                                {t.flowers.admin.manual.grant}
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={adjustType === "deduct" ? "default" : "outline"}
                                onClick={() => setAdjustType("deduct")}
                            >
                                {t.flowers.admin.manual.deduct}
                            </Button>
                        </div>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="manual-amount">{t.flowers.admin.manual.amount}</Label>
                        <Input
                            id="manual-amount"
                            type="number"
                            min={1}
                            value={amount}
                            onChange={(event) => setAmount(event.target.value)}
                        />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="manual-reason">{t.flowers.admin.manual.reason}</Label>
                        <Input
                            id="manual-reason"
                            value={reason}
                            maxLength={200}
                            placeholder={t.flowers.admin.manual.reasonPlaceholder}
                            onChange={(event) => setReason(event.target.value)}
                        />
                    </div>
                    <Button className="w-full" onClick={() => void submit()} disabled={saving || !selectedId}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {adjustType === "grant" ? t.flowers.admin.manual.submitGrant : t.flowers.admin.manual.submitDeduct}
                    </Button>
                </CardContent>
            </Card>

            <Card className="border-0 shadow-sm">
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Search className="h-4 w-4" />
                        {t.flowers.admin.manual.transactionsTitle}
                    </CardTitle>
                    {selected && <CardDescription>{selected.name || selected.email}</CardDescription>}
                </CardHeader>
                <CardContent>
                    {txLoading ? (
                        <div className="flex justify-center py-6">
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                    ) : transactions.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t.flowers.admin.manual.transactionsEmpty}</p>
                    ) : (
                        <ul className="max-h-96 divide-y overflow-y-auto">
                            {transactions.map((item) => (
                                <li key={item.id} className="flex items-center gap-3 py-2 text-sm">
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
        </div>
    );
}
