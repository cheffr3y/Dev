-- Roadmap 4.11: remembered ingredient matches for pasted recipes. New table only; no existing data changes.
-- CreateTable
CREATE TABLE "RecipeImportMatch" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "itemId" TEXT,
    "recipeId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecipeImportMatch_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "RecipeImportMatch_itemId_idx" ON "RecipeImportMatch"("itemId");

-- CreateIndex
CREATE INDEX "RecipeImportMatch_recipeId_idx" ON "RecipeImportMatch"("recipeId");

-- AddForeignKey
ALTER TABLE "RecipeImportMatch" ADD CONSTRAINT "RecipeImportMatch_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeImportMatch" ADD CONSTRAINT "RecipeImportMatch_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

