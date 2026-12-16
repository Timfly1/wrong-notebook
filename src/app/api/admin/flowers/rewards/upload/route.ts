import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import { createErrorResponse, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { RewardImageUploadError, saveRewardImage } from "@/lib/flowers/uploads";
import { MAX_REWARD_IMAGE_BYTES } from "@/lib/flowers/shared";

const logger = createLogger("api:admin:flowers:rewards:upload");

/** POST /api/admin/flowers/rewards/upload：管理员上传奖品图标（multipart/form-data，字段名 file） */
export const POST = withAdmin(async (req: Request) => {
    try {
        const formData = await req.formData().catch(() => null);
        const file = formData?.get("file");
        if (!(file instanceof File) || file.size === 0) {
            return createErrorResponse("INVALID_REWARD_IMAGE", 400);
        }
        if (file.size > MAX_REWARD_IMAGE_BYTES) {
            return createErrorResponse("REWARD_IMAGE_TOO_LARGE", 413);
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        const saved = await saveRewardImage(buffer, file.type);
        return NextResponse.json({ url: saved.url, mimeType: saved.mimeType, size: saved.size }, { status: 201 });
    } catch (error) {
        if (error instanceof RewardImageUploadError) {
            if (error.code === "IMAGE_TOO_LARGE") {
                return createErrorResponse("REWARD_IMAGE_TOO_LARGE", 413);
            }
            return createErrorResponse("INVALID_REWARD_IMAGE", 400);
        }
        logger.error({ error }, "Error uploading reward image");
        return internalError("Failed to upload reward image", { error, scope: "api:admin.flowers.rewards.upload" });
    }
});
