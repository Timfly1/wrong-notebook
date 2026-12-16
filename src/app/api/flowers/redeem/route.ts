import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createErrorResponse, internalError, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { FlowerServiceError, redeemReward } from "@/lib/flowers/service";

const logger = createLogger("api:flowers:redeem");

const redeemSchema = z.object({
    rewardId: z.string().trim().min(1).max(200),
});

/** POST /api/flowers/redeem：兑换奖品（事务内校验余额与库存、扣减并生成待审核申请） */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = redeemSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid redeem request", parsed.error.issues);
        }
        const result = await redeemReward(user.id, parsed.data.rewardId);
        return NextResponse.json(result, { status: 201 });
    } catch (error) {
        if (error instanceof FlowerServiceError) {
            return createErrorResponse(error.code, error.status);
        }
        logger.error({ error, userId: user.id }, "Error redeeming flower reward");
        return internalError("Failed to redeem reward", { error, scope: "api:flowers.redeem" });
    }
});
