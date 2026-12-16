import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { regenerateTodayPlan } from "@/lib/study-plan/service";

const logger = createLogger('api:study-plan:regenerate');

/** POST /api/study-plan/regenerate：重新生成今日学习计划 */
export const POST = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const response = await regenerateTodayPlan(user.id, { timeZone: getAppTimeZone() });
        return NextResponse.json(response);
    } catch (error) {
        logger.error({ error }, 'Failed to regenerate today study plan');
        return internalError("Failed to regenerate today study plan");
    }
});
