import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import { createErrorResponse, internalError, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { FlowerServiceError, createReward, listAllRewards } from "@/lib/flowers/service";
import { rewardSchema } from "@/lib/flowers/schemas";

const logger = createLogger("api:admin:flowers:rewards");

export const GET = withAdmin(async () => {
    try {
        return NextResponse.json(await listAllRewards());
    } catch (error) {
        logger.error({ error }, "Error listing rewards");
        return internalError("Failed to list rewards", { error, scope: "api:admin.flowers.rewards" });
    }
});

export const POST = withAdmin(async (req: Request) => {
    try {
        const parsed = rewardSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid reward data", parsed.error.issues);
        }
        const created = await createReward(parsed.data);
        return NextResponse.json(created, { status: 201 });
    } catch (error) {
        if (error instanceof FlowerServiceError) {
            return createErrorResponse(error.code, error.status);
        }
        logger.error({ error }, "Error creating reward");
        return internalError("Failed to create reward", { error, scope: "api:admin.flowers.rewards" });
    }
});
