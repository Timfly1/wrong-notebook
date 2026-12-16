import { z } from "zod";
import {
    MAX_REWARD_COST,
    MAX_REWARD_DESCRIPTION_LENGTH,
    MAX_REWARD_IMAGE_LENGTH,
    MAX_REWARD_NAME_LENGTH,
    MAX_REWARD_STOCK,
} from "@/lib/flowers/shared";

export const rewardSchema = z.object({
    name: z.string().trim().min(1).max(MAX_REWARD_NAME_LENGTH),
    description: z.string().max(MAX_REWARD_DESCRIPTION_LENGTH).nullable().optional(),
    image: z.string().max(MAX_REWARD_IMAGE_LENGTH).nullable().optional(),
    cost: z.number().int().min(1).max(MAX_REWARD_COST),
    stock: z.number().int().min(0).max(MAX_REWARD_STOCK),
    isActive: z.boolean().optional(),
});
