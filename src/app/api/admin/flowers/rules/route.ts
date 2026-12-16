import { NextResponse } from "next/server";
import { z } from "zod";
import { withAdmin } from "@/lib/api-handler";
import { internalError, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getFlowerRules, updateFlowerRules } from "@/lib/flowers/service";
import { MAX_DAILY_CAP, MAX_FLOWER_AMOUNT } from "@/lib/flowers/shared";

const logger = createLogger("api:admin:flowers:rules");

const examTierSchema = z.object({
    minRate: z.number().int().min(0).max(100),
    amount: z.number().int().min(0).max(MAX_FLOWER_AMOUNT),
});

const streakTierSchema = z.object({
    days: z.number().int().min(1).max(3650),
    amount: z.number().int().min(0).max(MAX_FLOWER_AMOUNT),
    enabled: z.boolean(),
});

const rulesSchema = z.object({
    reviewCorrectEnabled: z.boolean(),
    reviewCorrectAmount: z.number().int().min(0).max(MAX_FLOWER_AMOUNT),
    variantCorrectEnabled: z.boolean(),
    variantCorrectAmount: z.number().int().min(0).max(MAX_FLOWER_AMOUNT),
    dailyCap: z.number().int().min(0).max(MAX_DAILY_CAP),
    examTiers: z.array(examTierSchema).max(20),
    streakTiers: z.array(streakTierSchema).max(20),
}).superRefine((data, ctx) => {
    const rates = new Set<number>();
    data.examTiers.forEach((tier, index) => {
        if (rates.has(tier.minRate)) {
            ctx.addIssue({ code: "custom", message: "Duplicate exam tier threshold", path: ["examTiers", index, "minRate"] });
        }
        rates.add(tier.minRate);
    });
    const days = new Set<number>();
    data.streakTiers.forEach((tier, index) => {
        if (days.has(tier.days)) {
            ctx.addIssue({ code: "custom", message: "Duplicate streak tier days", path: ["streakTiers", index, "days"] });
        }
        days.add(tier.days);
    });
});

export const GET = withAdmin(async () => {
    try {
        return NextResponse.json(await getFlowerRules());
    } catch (error) {
        logger.error({ error }, "Error fetching flower rules");
        return internalError("Failed to fetch flower rules", { error, scope: "api:admin.flowers.rules" });
    }
});

export const PUT = withAdmin(async (req: Request) => {
    try {
        const parsed = rulesSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid flower rules", parsed.error.issues);
        }
        const saved = await updateFlowerRules(parsed.data);
        return NextResponse.json(saved);
    } catch (error) {
        logger.error({ error }, "Error updating flower rules");
        return internalError("Failed to update flower rules", { error, scope: "api:admin.flowers.rules" });
    }
});
