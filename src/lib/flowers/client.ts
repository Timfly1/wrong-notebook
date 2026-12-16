"use client";

import { ApiError } from "@/lib/api-client";
import type { Translations } from "@/lib/translations";

/** 把接口返回的错误码转换为界面文案（未知错误回退到调用方提供的提示） */
export function getFlowerErrorMessage(
    errors: Translations["flowers"]["errors"],
    error: unknown,
    fallback: string,
): string {
    if (error instanceof ApiError && error.data && typeof error.data === "object" && "message" in error.data) {
        const message = (error.data as { message?: unknown }).message;
        if (typeof message === "string" && message in errors) {
            return errors[message as keyof typeof errors];
        }
    }
    return fallback;
}
