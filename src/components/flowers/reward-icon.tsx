"use client";

import { classifyRewardIcon, DEFAULT_REWARD_PLACEHOLDER_ICON } from "@/lib/flowers/shared";

interface RewardIconProps {
    image: string | null;
    imgClassName?: string;
    textClassName?: string;
}

/** 统一渲染奖品图标：上传图片 / http(s) 图片 URL / 历史 emoji 或短文字 / 缺省图标 */
export function RewardIcon({
    image,
    imgClassName = "h-10 w-10",
    textClassName = "text-2xl",
}: RewardIconProps) {
    const kind = classifyRewardIcon(image);
    if (kind === "image" && image) {
        return (
            <img src={image.trim()} alt="" className={`${imgClassName} rounded-lg bg-muted object-cover`} />
        );
    }
    const text = kind === "emoji" && image ? image.trim() : DEFAULT_REWARD_PLACEHOLDER_ICON;
    return <span className={`${textClassName} leading-none`}>{text}</span>;
}
