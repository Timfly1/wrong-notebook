-- AlterTable
ALTER TABLE "User" ADD COLUMN "dailyStudyMinutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "User" ADD COLUMN "studyMinutesPerQuestion" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "User" ADD COLUMN "studyExamDate" TEXT;

-- CreateTable
CREATE TABLE "StudyPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StudyPlanItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "planId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "estimatedMinutes" INTEGER NOT NULL DEFAULT 3,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" DATETIME,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "carriedOver" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StudyPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "StudyPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StudyPlanItem_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ErrorItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "StudyPlan_userId_date_key" ON "StudyPlan"("userId", "date");
CREATE INDEX "StudyPlan_date_idx" ON "StudyPlan"("date");
CREATE UNIQUE INDEX "StudyPlanItem_planId_questionId_key" ON "StudyPlanItem"("planId", "questionId");
CREATE INDEX "StudyPlanItem_planId_sortOrder_idx" ON "StudyPlanItem"("planId", "sortOrder");
CREATE INDEX "StudyPlanItem_questionId_idx" ON "StudyPlanItem"("questionId");
