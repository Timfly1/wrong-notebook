import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError, notFound } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { setStudyPlanItemDone } from "@/lib/study-plan/service";

const logger = createLogger('api:study-plan:items:id');

const itemUpdateSchema = z.object({
    done: z.boolean(),
});

type RouteContext = { params: Promise<{ id: string }> };

/** PATCH /api/study-plan/items/[id]：勾选/取消完成计划项 */
export const PATCH = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const parsed = itemUpdateSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("Invalid request body");
        const updated = await setStudyPlanItemDone(user.id, id, parsed.data.done);
        if (!updated) return notFound("Plan item not found");
        return NextResponse.json(updated);
    } catch (error) {
        logger.error({ error }, 'Failed to update study plan item');
        return internalError("Failed to update study plan item");
    }
});
