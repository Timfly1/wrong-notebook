// @vitest-environment node
/**
 * 奖品图标上传接口：仅管理员可上传，校验格式、文件头与大小；
 * 上传文件落盘到配置目录，鉴权路由按白名单文件名读取。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getServerSession: vi.fn(),
    userFindUnique: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.userFindUnique } } }));

import { POST as UPLOAD } from "@/app/api/admin/flowers/rewards/upload/route";
import { GET as SERVE } from "@/app/api/uploads/flowers/[filename]/route";
import { MAX_REWARD_IMAGE_BYTES, REWARD_IMAGE_UPLOAD_URL_PREFIX } from "@/lib/flowers/shared";

const adminSession = { user: { id: "a1", email: "admin@localhost", role: "admin" }, expires: "2099-01-01" };
const userSession = { user: { id: "u1", email: "user@localhost", role: "user" }, expires: "2099-01-01" };

const PNG_BYTES = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
);

const root = mkdtempSync(join(tmpdir(), "wrong-notebook-flower-upload-test-"));
let uploadDir: string;

function as(session: typeof adminSession | typeof userSession | null) {
    mocks.getServerSession.mockResolvedValue(session);
    mocks.userFindUnique.mockResolvedValue(session
        ? { id: session.user.id, email: session.user.email, role: session.user.role }
        : null);
}

function uploadRequest(file?: File) {
    const form = new FormData();
    if (file) form.append("file", file);
    return UPLOAD(new Request("http://localhost/api/admin/flowers/rewards/upload", { method: "POST", body: form }));
}

beforeEach(() => {
    vi.clearAllMocks();
    uploadDir = mkdtempSync(join(root, "uploads-"));
    vi.stubEnv("FLOWER_UPLOAD_DIR", uploadDir);
    vi.stubEnv("CONFIG_DIR", join(root, "config"));
    as(adminSession);
});

afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
});

describe("POST /api/admin/flowers/rewards/upload", () => {
    it("未登录 401，普通用户 403", async () => {
        as(null);
        expect((await uploadRequest(new File([PNG_BYTES], "gift.png", { type: "image/png" }))).status).toBe(401);
        as(userSession);
        expect((await uploadRequest(new File([PNG_BYTES], "gift.png", { type: "image/png" }))).status).toBe(403);
    });

    it("管理员上传 png 成功并落盘，可经鉴权路由读取", async () => {
        const response = await uploadRequest(new File([PNG_BYTES], "gift.png", { type: "image/png" }));
        expect(response.status).toBe(201);
        const body = await response.json() as { url: string; mimeType: string; size: number };
        expect(body.mimeType).toBe("image/png");
        expect(body.size).toBe(PNG_BYTES.length);
        expect(body.url.startsWith(REWARD_IMAGE_UPLOAD_URL_PREFIX)).toBe(true);
        const filename = body.url.slice(REWARD_IMAGE_UPLOAD_URL_PREFIX.length);
        expect(existsSync(join(uploadDir, filename))).toBe(true);
        expect(readFileSync(join(uploadDir, filename)).equals(PNG_BYTES)).toBe(true);

        as(userSession);
        const served = await SERVE(new Request(`http://localhost${body.url}`), { params: Promise.resolve({ filename }) });
        expect(served.status).toBe(200);
        expect(served.headers.get("Content-Type")).toBe("image/png");
        expect(served.headers.get("X-Content-Type-Options")).toBe("nosniff");
        expect(Buffer.from(await served.arrayBuffer()).equals(PNG_BYTES)).toBe(true);
    });

    it("拒绝缺失文件、非白名单类型、伪造文件头与超大文件", async () => {
        expect((await uploadRequest()).status).toBe(400);
        expect((await uploadRequest(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }))).status).toBe(400);
        expect((await uploadRequest(new File(["not png"], "fake.png", { type: "image/png" }))).status).toBe(400);
        const big = Buffer.alloc(MAX_REWARD_IMAGE_BYTES + 1);
        PNG_BYTES.copy(big);
        expect((await uploadRequest(new File([big], "big.png", { type: "image/png" }))).status).toBe(413);
    });

    it("读取路由只接受白名单文件名并需要登录", async () => {
        const missing = await SERVE(new Request("http://localhost/api/uploads/flowers/x.png"), {
            params: Promise.resolve({ filename: "../dev.db" }),
        });
        expect(missing.status).toBe(404);
        as(null);
        const unauth = await SERVE(new Request("http://localhost/api/uploads/flowers/x.png"), {
            params: Promise.resolve({ filename: "0123456789abcdef0123456789abcdef.png" }),
        });
        expect(unauth.status).toBe(401);
    });
});
