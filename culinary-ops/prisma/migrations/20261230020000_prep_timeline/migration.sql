-- Confirmed prep times, prep done per event, and a service clock time. New tables and nullable columns only.
-- AlterTable
ALTER TABLE "CustomMenu" ADD COLUMN     "serviceClock" TEXT;

-- AlterTable
ALTER TABLE "Banquet" ADD COLUMN     "serviceClock" TEXT;

-- AlterTable
ALTER TABLE "Festival" ADD COLUMN     "serviceClock" TEXT;

-- CreateTable
CREATE TABLE "RecipeTimeStep" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,

    CONSTRAINT "RecipeTimeStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventPrepDone" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "userName" TEXT,

    CONSTRAINT "EventPrepDone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecipeTimeStep_recipeId_sortOrder_idx" ON "RecipeTimeStep"("recipeId", "sortOrder");

-- CreateIndex
CREATE INDEX "EventPrepDone_recipeId_idx" ON "EventPrepDone"("recipeId");

-- CreateIndex
CREATE UNIQUE INDEX "EventPrepDone_eventKey_recipeId_key" ON "EventPrepDone"("eventKey", "recipeId");

-- AddForeignKey
ALTER TABLE "RecipeTimeStep" ADD CONSTRAINT "RecipeTimeStep_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventPrepDone" ADD CONSTRAINT "EventPrepDone_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
