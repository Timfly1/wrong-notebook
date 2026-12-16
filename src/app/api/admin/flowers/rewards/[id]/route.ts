import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createErrorResponse, internalError, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { FlowerServiceError, deleteReward, updateReward } from "@/lib/flowers/service";
import { rewardSchema } from "@/lib/flowers/schemas";

const logger = createLogger("api:admin:flowers:rewards:id");

type RouteContext = { params: Promise<{ id: string }> };

export const PATCH = withAdmin<RouteContext>(async (req: Request, { params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    try {
        const parsed = rewardSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid reward data", parsed.error.issues);
        }
        return NextResponse.json(await updateReward(id, parsed.data));
    } catch (error) {
        if (error instanceof FlowerServiceError) {
            return createErrorResponse(error.code, error.status);
        }
        logger.error({ error, rewardId: id }, "Error updating reward");
        return internalError("Failed to update reward", { error, scope: "api:admin.flowers.rewards" });
    }
});

export const DELETE = withAdmin<RouteContext>(async (_req: Request, { params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    try {
        await deleteReward(id);
        return NextResponse.json({ success: true });
    } catch (error) {
        if (error instanceof FlowerServiceError) {
            return createErrorResponse(error.code, error.status);
        }
        logger.error({ error, rewardId: id }, "Error deleting reward");
        return internalError("Failed to delete reward", { error, scope: "api:admin.flowers.rewards" });
    }
});
