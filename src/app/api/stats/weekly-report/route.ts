import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getMasteryThreshold } from "@/lib/mastery";
import { getWeeklyReport } from "@/lib/stats/weekly-report-service";

const logger = createLogger('api:stats:weekly-report');

/** GET /api/stats/weekly-report?weekOffset=0：学习周报（默认近 7 天，offset=1 为上一周） */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const { searchParams } = new URL(req.url);
        const offsetParam = searchParams.get('weekOffset') ?? searchParams.get('offset');
        let offset = 0;
        if (offsetParam !== null) {
            const parsed = Number(offsetParam);
            if (!Number.isInteger(parsed) || parsed < 0 || parsed > 52) {
                return badRequest("Invalid weekOffset parameter");
            }
            offset = parsed;
        }
        const masteryThreshold = await getMasteryThreshold(user.id);
        const report = await getWeeklyReport(user.id, {
            offset,
            timeZone: getAppTimeZone(),
            masteryThreshold,
        });
        return NextResponse.json(report);
    } catch (error) {
        logger.error({ error }, 'Failed to get weekly report');
        return internalError("Failed to get weekly report");
    }
});
