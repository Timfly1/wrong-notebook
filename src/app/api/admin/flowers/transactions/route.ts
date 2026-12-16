import { NextResponse } from "next/server";
import { z } from "zod";
import { withAdmin } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createErrorResponse, internalError, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { FlowerServiceError, listUserFlowerTransactions, manualAdjustFlowers } from "@/lib/flowers/service";
import { MAX_FLOWER_REASON_LENGTH, MAX_MANUAL_ADJUST } from "@/lib/flowers/shared";

const logger = createLogger("api:admin:flowers:transactions");

const adjustSchema = z.object({
    userId: z.string().trim().min(1).max(200),
    delta: z.number().int().min(-MAX_MANUAL_ADJUST).max(MAX_MANUAL_ADJUST).refine((value) => value !== 0, { message: "delta must not be 0" }),
    reason: z.string().trim().min(1).max(MAX_FLOWER_REASON_LENGTH),
});

export const GET = withAdmin(async (req: Request) => {
    try {
        const userId = new URL(req.url).searchParams.get("userId")?.trim();
        if (!userId) {
            return validationError("userId is required");
        }
        return NextResponse.json(await listUserFlowerTransactions(userId));
    } catch (error) {
        logger.error({ error }, "Error listing flower transactions");
        return internalError("Failed to list transactions", { error, scope: "api:admin.flowers.transactions" });
    }
});

export const POST = withAdmin(async (req: Request, { session }: AuthenticatedContext) => {
    try {
        const parsed = adjustSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid manual adjustment", parsed.error.issues);
        }
        const result = await manualAdjustFlowers(session.user.id, parsed.data.userId, parsed.data.delta, parsed.data.reason);
        return NextResponse.json(result, { status: 201 });
    } catch (error) {
        if (error instanceof FlowerServiceError) {
            return createErrorResponse(error.code, error.status);
        }
        logger.error({ error }, "Error adjusting flowers manually");
        return internalError("Failed to adjust flowers", { error, scope: "api:admin.flowers.transactions" });
    }
});
