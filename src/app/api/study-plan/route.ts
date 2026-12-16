import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getOrCreateTodayPlan } from "@/lib/study-plan/service";

const logger = createLogger('api:study-plan');

/** GET /api/study-plan：获取今日学习计划，当天首次访问时自动生成，已有计划不重复生成 */
export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const response = await getOrCreateTodayPlan(user.id, { timeZone: getAppTimeZone() });
        return NextResponse.json(response);
    } catch (error) {
        logger.error({ error }, 'Failed to get today study plan');
        return internalError("Failed to get today study plan");
    }
});
