"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Gift, Loader2, Pencil, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { RewardIcon } from "@/components/flowers/reward-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFlowerErrorMessage } from "@/lib/flowers/client";
import { ALLOWED_REWARD_IMAGE_MIME_TYPES, classifyRewardIcon, MAX_REWARD_IMAGE_BYTES } from "@/lib/flowers/shared";
import type { FlowerRewardView } from "@/lib/flowers/shared";

interface RewardFormState {
    name: string;
    description: string;
    image: string;
    cost: string;
    stock: string;
    isActive: boolean;
}

const emptyForm: RewardFormState = { name: "", description: "", image: "🎁", cost: "10", stock: "1", isActive: true };

export function AdminRewardsPanel() {
    const { t } = useLanguage();
    const [rewards, setRewards] = useState<FlowerRewardView[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<FlowerRewardView | null>(null);
    const [form, setForm] = useState<RewardFormState>(emptyForm);
    const [saving, setSaving] = useState(false);
    const [uploadingImage, setUploadingImage] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            setRewards(await apiClient.get<FlowerRewardView[]>("/api/admin/flowers/rewards"));
        } catch (error) {
            frontendLogger.error("[AdminFlowers]", "Failed to load rewards", { error });
            setLoadError(t.flowers.admin.rewards.loadFailed);
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入奖品管理页时加载全部奖品
        void load();
    }, [load]);

    const openCreate = () => {
        setEditing(null);
        setForm(emptyForm);
        setDialogOpen(true);
    };

    const openEdit = (reward: FlowerRewardView) => {
        setEditing(reward);
        setForm({
            name: reward.name,
            description: reward.description ?? "",
            image: reward.image ?? "",
            cost: String(reward.cost),
            stock: String(reward.stock),
            isActive: reward.isActive,
        });
        setDialogOpen(true);
    };

    const payloadFromForm = (state: RewardFormState) => ({
        name: state.name.trim(),
        description: state.description.trim() || null,
        image: state.image.trim() || null,
        cost: Number(state.cost),
        stock: Number(state.stock),
        isActive: state.isActive,
    });

    const uploadImage = async (file: File | undefined) => {
        if (!file || uploadingImage) return;
        if (!(ALLOWED_REWARD_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
            toast.error(t.flowers.admin.rewards.invalidImageType);
            return;
        }
        if (file.size > MAX_REWARD_IMAGE_BYTES) {
            toast.error(t.flowers.admin.rewards.imageTooLarge);
            return;
        }
        const body = new FormData();
        body.append("file", file);
        setUploadingImage(true);
        try {
            const { url } = await apiClient.postForm<{ url: string }>("/api/admin/flowers/rewards/upload", body);
            setForm((prev) => ({ ...prev, image: url }));
            toast.success(t.flowers.admin.rewards.uploadSuccess);
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.rewards.uploadFailed));
        } finally {
            setUploadingImage(false);
        }
    };

    const save = async () => {
        if (saving) return;
        const payload = payloadFromForm(form);
        if (!payload.name || !Number.isInteger(payload.cost) || payload.cost <= 0 || !Number.isInteger(payload.stock) || payload.stock < 0) {
            toast.error(t.flowers.admin.rewards.saveFailed);
            return;
        }
        setSaving(true);
        try {
            if (editing) {
                await apiClient.patch(`/api/admin/flowers/rewards/${editing.id}`, payload);
            } else {
                await apiClient.post("/api/admin/flowers/rewards", payload);
            }
            toast.success(t.flowers.admin.rewards.saveSuccess);
            setDialogOpen(false);
            await load();
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.rewards.saveFailed));
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (reward: FlowerRewardView) => {
        try {
            await apiClient.patch(`/api/admin/flowers/rewards/${reward.id}`, {
                name: reward.name,
                description: reward.description,
                image: reward.image,
                cost: reward.cost,
                stock: reward.stock,
                isActive: !reward.isActive,
            });
            await load();
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.rewards.saveFailed));
        }
    };

    const remove = async (reward: FlowerRewardView) => {
        if (!(await confirmDialog(t.flowers.admin.rewards.deleteConfirm.replace("{name}", reward.name), { destructive: true }))) return;
        try {
            await apiClient.delete(`/api/admin/flowers/rewards/${reward.id}`);
            toast.success(t.flowers.admin.rewards.deleteSuccess);
            await load();
        } catch (error) {
            toast.error(getFlowerErrorMessage(t.flowers.errors, error, t.flowers.admin.rewards.deleteFailed));
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex justify-end">
                <Button onClick={openCreate}>
                    <Plus className="mr-2 h-4 w-4" />
                    {t.flowers.admin.rewards.add}
                </Button>
            </div>

            {loading && rewards.length === 0 ? (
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
            ) : rewards.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t.flowers.admin.rewards.empty}</p>
            ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                    {rewards.map((reward) => (
                        <Card key={reward.id} className="border shadow-sm">
                            <CardContent className="space-y-3 p-4">
                                <div className="flex items-start gap-3">
                                    <RewardIcon image={reward.image} />
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-medium break-words">{reward.name}</span>
                                            <Badge variant={reward.isActive ? "default" : "secondary"}>
                                                {reward.isActive ? t.flowers.admin.rewards.onShelf : t.flowers.admin.rewards.offShelf}
                                            </Badge>
                                        </div>
                                        {reward.description && (
                                            <p className="text-xs text-muted-foreground break-words">{reward.description}</p>
                                        )}
                                        <p className="text-xs text-muted-foreground">
                                            {t.flowers.student.cost.replace("{cost}", String(reward.cost))} · {t.flowers.student.stock.replace("{stock}", String(reward.stock))}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <Button variant="outline" size="sm" onClick={() => openEdit(reward)}>
                                        <Pencil className="mr-1 h-3.5 w-3.5" />
                                        {t.flowers.admin.rewards.edit}
                                    </Button>
                                    <Button variant="outline" size="sm" onClick={() => void toggleActive(reward)}>
                                        {reward.isActive ? t.flowers.admin.rewards.offShelfAction : t.flowers.admin.rewards.onShelfAction}
                                    </Button>
                                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => void remove(reward)}>
                                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                                        {t.flowers.admin.rewards.delete}
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            )}

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Gift className="h-5 w-5" />
                            {editing ? t.flowers.admin.rewards.edit : t.flowers.admin.rewards.add}
                        </DialogTitle>
                        <DialogDescription>{t.flowers.admin.rewards.imageHint}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        <div className="space-y-1">
                            <Label htmlFor="reward-name">{t.flowers.admin.rewards.name}</Label>
                            <Input
                                id="reward-name"
                                value={form.name}
                                placeholder={t.flowers.admin.rewards.namePlaceholder}
                                maxLength={100}
                                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                            />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="reward-description">{t.flowers.admin.rewards.description}</Label>
                            <Textarea
                                id="reward-description"
                                value={form.description}
                                placeholder={t.flowers.admin.rewards.descriptionPlaceholder}
                                maxLength={500}
                                rows={2}
                                onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="reward-image">{t.flowers.admin.rewards.image}</Label>
                            <div className="flex items-center gap-3">
                                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/40">
                                    <RewardIcon image={form.image || null} imgClassName="h-14 w-14" textClassName="text-3xl" />
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <input
                                        ref={fileInputRef}
                                        id="reward-image"
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp,image/gif"
                                        className="hidden"
                                        onChange={(event) => {
                                            const file = event.target.files?.[0];
                                            event.target.value = "";
                                            void uploadImage(file);
                                        }}
                                    />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={uploadingImage || saving}
                                        onClick={() => fileInputRef.current?.click()}
                                    >
                                        {uploadingImage ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />}
                                        {uploadingImage
                                            ? t.flowers.admin.rewards.uploading
                                            : classifyRewardIcon(form.image) === "image"
                                                ? t.flowers.admin.rewards.replaceImage
                                                : t.flowers.admin.rewards.uploadImage}
                                    </Button>
                                    {form.image && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={uploadingImage || saving}
                                            onClick={() => setForm((prev) => ({ ...prev, image: "" }))}
                                        >
                                            <X className="mr-1 h-3.5 w-3.5" />
                                            {t.flowers.admin.rewards.removeImage}
                                        </Button>
                                    )}
                                </div>
                            </div>
                            <p className="text-xs text-muted-foreground">{t.flowers.admin.rewards.imageHint}</p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                                <Label htmlFor="reward-cost">{t.flowers.admin.rewards.cost}</Label>
                                <Input
                                    id="reward-cost"
                                    type="number"
                                    min={1}
                                    value={form.cost}
                                    onChange={(event) => setForm((prev) => ({ ...prev, cost: event.target.value }))}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="reward-stock">{t.flowers.admin.rewards.stock}</Label>
                                <Input
                                    id="reward-stock"
                                    type="number"
                                    min={0}
                                    value={form.stock}
                                    onChange={(event) => setForm((prev) => ({ ...prev, stock: event.target.value }))}
                                />
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <Switch
                                checked={form.isActive}
                                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, isActive: checked }))}
                            />
                            <span className="text-sm">{t.flowers.admin.rewards.active}</span>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
                                {t.common.cancel}
                            </Button>
                            <Button onClick={() => void save()} disabled={saving}>
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {t.flowers.admin.rewards.save}
                            </Button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
