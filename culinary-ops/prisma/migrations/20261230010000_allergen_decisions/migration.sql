-- Who added or dismissed a suggested allergen, and dismissed recipe checks. New tables only.
-- CreateTable
CREATE TABLE "AllergenDismissal" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "allergen" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "vendorId" TEXT,
    "sku" TEXT,
    "userId" TEXT NOT NULL,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AllergenDismissal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AllergenTagChange" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "allergen" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AllergenTagChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeCheckDismissal" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "check" TEXT NOT NULL,
    "recipeName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecipeCheckDismissal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AllergenDismissal_itemId_idx" ON "AllergenDismissal"("itemId");

-- CreateIndex
CREATE INDEX "AllergenTagChange_itemId_idx" ON "AllergenTagChange"("itemId");

-- CreateIndex
CREATE INDEX "RecipeCheckDismissal_recipeId_idx" ON "RecipeCheckDismissal"("recipeId");

-- AddForeignKey
ALTER TABLE "AllergenDismissal" ADD CONSTRAINT "AllergenDismissal_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AllergenTagChange" ADD CONSTRAINT "AllergenTagChange_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeCheckDismissal" ADD CONSTRAINT "RecipeCheckDismissal_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
