import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { listAdminFlowerStudents } from "@/lib/flowers/service";

const logger = createLogger("api:admin:flowers:students");

export const GET = withAdmin(async () => {
    try {
        return NextResponse.json(await listAdminFlowerStudents());
    } catch (error) {
        logger.error({ error }, "Error listing student flower balances");
        return internalError("Failed to list student balances", { error, scope: "api:admin.flowers.students" });
    }
});
