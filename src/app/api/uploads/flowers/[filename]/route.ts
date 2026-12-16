import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { loadRewardImage } from "@/lib/flowers/uploads";

const logger = createLogger("api:uploads:flowers:file");

type RouteContext = { params: Promise<{ filename: string }> };

/** GET /api/uploads/flowers/:filename：返回管理员上传的奖品图标（需登录） */
export const GET = withUser<RouteContext>(async (_req: Request, { params }: RouteContext & AuthenticatedContext) => {
    const { filename } = await params;
    try {
        const loaded = await loadRewardImage(filename);
        if (!loaded) return notFound("Image not found");
        return new NextResponse(new Uint8Array(loaded.buffer), {
            headers: {
                "Content-Type": loaded.mimeType,
                "Content-Length": String(loaded.buffer.byteLength),
                "Cache-Control": "private, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (error) {
        logger.error({ error, filename }, "Error loading reward image");
        return internalError("Failed to load reward image");
    }
});
