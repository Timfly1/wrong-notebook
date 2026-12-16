import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getStudyPlanHistory } from "@/lib/study-plan/service";

const logger = createLogger('api:study-plan:history');

/** GET /api/study-plan/history?days=7：查询近 N 天（默认 7 天，最多 30 天）的计划历史 */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const { searchParams } = new URL(req.url);
        const daysParam = searchParams.get('days');
        let days = 7;
        if (daysParam !== null) {
            const parsed = Number(daysParam);
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
                return badRequest("Invalid days parameter");
            }
            days = parsed;
        }
        const response = await getStudyPlanHistory(user.id, { days, timeZone: getAppTimeZone() });
        return NextResponse.json(response);
    } catch (error) {
        logger.error({ error }, 'Failed to get study plan history');
        return internalError("Failed to get study plan history");
    }
});
