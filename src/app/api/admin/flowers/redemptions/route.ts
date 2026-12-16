import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { listAdminRedemptions } from "@/lib/flowers/service";
import { FLOWER_REDEMPTION_STATUSES } from "@/lib/flowers/shared";

const logger = createLogger("api:admin:flowers:redemptions");

export const GET = withAdmin(async (req: Request) => {
    try {
        const status = new URL(req.url).searchParams.get("status");
        const filter = status && FLOWER_REDEMPTION_STATUSES.includes(status as (typeof FLOWER_REDEMPTION_STATUSES)[number])
            ? status
            : undefined;
        return NextResponse.json(await listAdminRedemptions(filter));
    } catch (error) {
        logger.error({ error }, "Error listing redemptions");
        return internalError("Failed to list redemptions", { error, scope: "api:admin.flowers.redemptions" });
    }
});
