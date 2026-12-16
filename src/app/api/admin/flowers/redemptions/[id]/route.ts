import { NextResponse } from "next/server";
import { z } from "zod";
import { withAdmin } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createErrorResponse, internalError, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { FlowerServiceError, handleRedemption } from "@/lib/flowers/service";

const logger = createLogger("api:admin:flowers:redemptions:id");

const actionSchema = z.object({
    action: z.enum(["approve", "reject", "deliver"]),
    note: z.string().max(500).nullable().optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export const PATCH = withAdmin<RouteContext>(async (req: Request, { params, session }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    try {
        const parsed = actionSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid redemption action", parsed.error.issues);
        }
        const updated = await handleRedemption(session.user.id, id, parsed.data.action, parsed.data.note);
        return NextResponse.json(updated);
    } catch (error) {
        if (error instanceof FlowerServiceError) {
            return createErrorResponse(error.code, error.status);
        }
        logger.error({ error, redemptionId: id }, "Error handling redemption");
        return internalError("Failed to handle redemption", { error, scope: "api:admin.flowers.redemptions" });
    }
});
