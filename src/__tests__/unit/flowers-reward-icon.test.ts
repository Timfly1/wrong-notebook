import { describe, expect, it } from "vitest";
import {
    classifyRewardIcon,
    MAX_REWARD_IMAGE_BYTES,
    REWARD_IMAGE_FILENAME_PATTERN,
    REWARD_IMAGE_UPLOAD_URL_PREFIX,
} from "@/lib/flowers/shared";

describe("小红花：奖品图标展示分类", () => {
    it("站内上传路径、http(s) URL 与 data 图片按图片渲染", () => {
        expect(classifyRewardIcon(`${REWARD_IMAGE_UPLOAD_URL_PREFIX}0123456789abcdef0123456789abcdef.png`)).toBe("image");
        expect(classifyRewardIcon("https://example.com/gift.png")).toBe("image");
        expect(classifyRewardIcon("http://example.com/gift.jpg")).toBe("image");
        expect(classifyRewardIcon("/legacy/uploads/gift.webp")).toBe("image");
        expect(classifyRewardIcon("data:image/png;base64,AAAA")).toBe("image");
        expect(classifyRewardIcon("  https://example.com/a.png  ")).toBe("image");
    });

    it("历史 emoji 与短文字按文本渲染", () => {
        expect(classifyRewardIcon("🎁")).toBe("emoji");
        expect(classifyRewardIcon("冰淇淋")).toBe("emoji");
        expect(classifyRewardIcon("javascript:alert(1)")).toBe("emoji");
    });

    it("空值回退为缺省图标", () => {
        expect(classifyRewardIcon(null)).toBe("empty");
        expect(classifyRewardIcon(undefined)).toBe("empty");
        expect(classifyRewardIcon("   ")).toBe("empty");
    });

    it("上传文件名白名单与大小上限常量", () => {
        expect(REWARD_IMAGE_FILENAME_PATTERN.test("0123456789abcdef0123456789abcdef.png")).toBe(true);
        expect(REWARD_IMAGE_FILENAME_PATTERN.test("0123456789abcdef0123456789abcdef.jpg")).toBe(true);
        expect(REWARD_IMAGE_FILENAME_PATTERN.test("../evil.png")).toBe(false);
        expect(REWARD_IMAGE_FILENAME_PATTERN.test("0123456789abcdef0123456789abcdef.svg")).toBe(false);
        expect(MAX_REWARD_IMAGE_BYTES).toBe(5 * 1024 * 1024);
    });
});
