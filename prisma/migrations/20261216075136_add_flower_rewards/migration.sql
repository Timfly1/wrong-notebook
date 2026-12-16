-- CreateTable
CREATE TABLE "FlowerRule" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "reviewCorrectEnabled" BOOLEAN NOT NULL DEFAULT true,
    "reviewCorrectAmount" INTEGER NOT NULL DEFAULT 1,
    "variantCorrectEnabled" BOOLEAN NOT NULL DEFAULT true,
    "variantCorrectAmount" INTEGER NOT NULL DEFAULT 2,
    "dailyCap" INTEGER NOT NULL DEFAULT 20,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FlowerExamTier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "minRate" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FlowerStreakTier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "days" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FlowerTransaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "refType" TEXT,
    "refId" TEXT,
    "dedupeKey" TEXT,
    "operatorId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FlowerTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FlowerReward" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "image" TEXT,
    "cost" INTEGER NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FlowerRedemption" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "rewardId" TEXT,
    "rewardName" TEXT NOT NULL,
    "cost" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "handledBy" TEXT,
    "handledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FlowerRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FlowerRedemption_rewardId_fkey" FOREIGN KEY ("rewardId") REFERENCES "FlowerReward" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "FlowerExamTier_minRate_key" ON "FlowerExamTier"("minRate");

-- CreateIndex
CREATE UNIQUE INDEX "FlowerStreakTier_days_key" ON "FlowerStreakTier"("days");

-- CreateIndex
CREATE UNIQUE INDEX "FlowerTransaction_dedupeKey_key" ON "FlowerTransaction"("dedupeKey");

-- CreateIndex
CREATE INDEX "FlowerTransaction_userId_createdAt_idx" ON "FlowerTransaction"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "FlowerTransaction_refType_refId_idx" ON "FlowerTransaction"("refType", "refId");

-- CreateIndex
CREATE INDEX "FlowerTransaction_userId_type_createdAt_idx" ON "FlowerTransaction"("userId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "FlowerReward_isActive_idx" ON "FlowerReward"("isActive");

-- CreateIndex
CREATE INDEX "FlowerRedemption_userId_createdAt_idx" ON "FlowerRedemption"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "FlowerRedemption_status_createdAt_idx" ON "FlowerRedemption"("status", "createdAt");

-- 默认规则与档位初始化（已存在数据升级后即生效，管理员可在后台修改）
INSERT OR IGNORE INTO "FlowerRule" ("id", "reviewCorrectEnabled", "reviewCorrectAmount", "variantCorrectEnabled", "variantCorrectAmount", "dailyCap", "updatedAt")
VALUES ('default', true, 1, true, 2, 20, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "FlowerExamTier" ("id", "minRate", "amount", "createdAt", "updatedAt") VALUES
    ('flower_exam_tier_90', 90, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('flower_exam_tier_80', 80, 5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('flower_exam_tier_60', 60, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO "FlowerStreakTier" ("id", "days", "amount", "enabled", "createdAt", "updatedAt") VALUES
    ('flower_streak_tier_3', 3, 2, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('flower_streak_tier_7', 7, 5, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
