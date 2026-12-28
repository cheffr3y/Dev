-- By-products such as whey from ricotta. New tables only; no existing data changes.
-- CreateTable
CREATE TABLE "RecipeByproduct" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "holdLifeDays" INTEGER,
    "storage" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecipeByproduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeByproductUse" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "byproductId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "RecipeByproductUse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RecipeByproduct_recipeId_name_key" ON "RecipeByproduct"("recipeId", "name");

-- CreateIndex
CREATE INDEX "RecipeByproductUse_byproductId_idx" ON "RecipeByproductUse"("byproductId");

-- CreateIndex
CREATE UNIQUE INDEX "RecipeByproductUse_recipeId_byproductId_key" ON "RecipeByproductUse"("recipeId", "byproductId");

-- AddForeignKey
ALTER TABLE "RecipeByproduct" ADD CONSTRAINT "RecipeByproduct_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeByproductUse" ADD CONSTRAINT "RecipeByproductUse_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeByproductUse" ADD CONSTRAINT "RecipeByproductUse_byproductId_fkey" FOREIGN KEY ("byproductId") REFERENCES "RecipeByproduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
