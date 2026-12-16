import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getStudentFlowerSummary } from "@/lib/flowers/service";

const logger = createLogger("api:flowers");

/** GET /api/flowers：当前用户（含管理员视角切换后的学生）的小红花概览 */
export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const summary = await getStudentFlowerSummary(user.id);
        return NextResponse.json(summary);
    } catch (error) {
        logger.error({ error, userId: user.id }, "Error fetching flower summary");
        return internalError("Failed to fetch flower summary", { error, scope: "api:flowers" });
    }
});
