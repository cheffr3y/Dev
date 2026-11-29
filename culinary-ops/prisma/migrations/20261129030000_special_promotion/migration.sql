-- Roadmap 4.5: a saved special remembers the recipe it was promoted to.
ALTER TABLE "SpecialCosting" ADD COLUMN "promotedRecipeId" TEXT;
ALTER TABLE "SpecialCosting" ADD COLUMN "promotedAt" TIMESTAMP(3);
ALTER TABLE "SpecialCosting" ADD CONSTRAINT "SpecialCosting_promotedRecipeId_fkey" FOREIGN KEY ("promotedRecipeId") REFERENCES "Recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;
