import "server-only";

import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
    ALLOWED_REWARD_IMAGE_MIME_TYPES,
    MAX_REWARD_IMAGE_BYTES,
    REWARD_IMAGE_FILENAME_PATTERN,
    REWARD_IMAGE_UPLOAD_URL_PREFIX,
} from "./shared";

const MIME_TO_EXT: Record<(typeof ALLOWED_REWARD_IMAGE_MIME_TYPES)[number], string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
};

const EXT_TO_MIME: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
};

export class RewardImageUploadError extends Error {
    constructor(public readonly code: "INVALID_IMAGE_TYPE" | "IMAGE_TOO_LARGE", message: string) {
        super(message);
        this.name = "RewardImageUploadError";
    }
}

/** 奖品图片落盘目录：默认 <cwd>/data/uploads/flowers（容器内即挂载卷 /app/data），可用 FLOWER_UPLOAD_DIR 覆盖 */
export function resolveFlowerUploadDir(env: NodeJS.ProcessEnv = process.env): string {
    const raw = env.FLOWER_UPLOAD_DIR?.trim();
    return raw ? path.resolve(raw) : path.join(process.cwd(), "data", "uploads", "flowers");
}

/** 按文件头识别真实图片类型，防止伪造扩展名/MIME 上传任意内容 */
export function detectImageMime(buffer: Buffer): (typeof ALLOWED_REWARD_IMAGE_MIME_TYPES)[number] | null {
    if (buffer.length >= 8
        && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
        && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a) {
        return "image/png";
    }
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return "image/jpeg";
    }
    if (buffer.length >= 6) {
        const header = buffer.subarray(0, 6).toString("ascii");
        if (header === "GIF87a" || header === "GIF89a") return "image/gif";
    }
    if (buffer.length >= 12
        && buffer.subarray(0, 4).toString("ascii") === "RIFF"
        && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
        return "image/webp";
    }
    return null;
}

export interface SavedRewardImage {
    url: string;
    filename: string;
    mimeType: string;
    size: number;
}

/**
 * 校验并保存上传的奖品图片。
 * 同时校验声明的 MIME、文件大小与文件头，文件名随机生成并带白名单扩展名。
 */
export async function saveRewardImage(buffer: Buffer, declaredMime: string): Promise<SavedRewardImage> {
    if (buffer.length === 0) {
        throw new RewardImageUploadError("INVALID_IMAGE_TYPE", "Empty image");
    }
    if (buffer.length > MAX_REWARD_IMAGE_BYTES) {
        throw new RewardImageUploadError("IMAGE_TOO_LARGE", "Image too large");
    }
    const normalizedMime = declaredMime.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!(ALLOWED_REWARD_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedMime)) {
        throw new RewardImageUploadError("INVALID_IMAGE_TYPE", "Unsupported image type");
    }
    const detectedMime = detectImageMime(buffer);
    if (!detectedMime) {
        throw new RewardImageUploadError("INVALID_IMAGE_TYPE", "Unsupported image content");
    }

    const ext = MIME_TO_EXT[detectedMime as (typeof ALLOWED_REWARD_IMAGE_MIME_TYPES)[number]];
    const filename = `${randomBytes(16).toString("hex")}.${ext}`;
    const dir = resolveFlowerUploadDir();
    await fs.mkdir(dir, { recursive: true });
    const finalPath = path.join(dir, filename);
    const tmpPath = `${finalPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    try {
        await fs.writeFile(tmpPath, buffer);
        await fs.rename(tmpPath, finalPath);
    } catch (error) {
        await fs.unlink(tmpPath).catch(() => undefined);
        throw error;
    }
    return {
        url: `${REWARD_IMAGE_UPLOAD_URL_PREFIX}${filename}`,
        filename,
        mimeType: detectedMime,
        size: buffer.length,
    };
}

export interface LoadedRewardImage {
    buffer: Buffer;
    mimeType: string;
}

/** 按文件名读取已上传的奖品图片；文件名不合法或不存在时返回 null */
export async function loadRewardImage(filename: string): Promise<LoadedRewardImage | null> {
    if (!REWARD_IMAGE_FILENAME_PATTERN.test(filename)) return null;
    const ext = filename.split(".").pop() ?? "";
    const mimeType = EXT_TO_MIME[ext];
    if (!mimeType) return null;
    try {
        const buffer = await fs.readFile(path.join(resolveFlowerUploadDir(), filename));
        return { buffer, mimeType };
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
        throw error;
    }
}
