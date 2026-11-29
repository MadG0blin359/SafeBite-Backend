-- Rename ProductType enum values to concise domain labels (PostgreSQL 10+)
ALTER TYPE "ProductType" RENAME VALUE 'COMMERCIAL_PACKAGED' TO 'PACKAGED';
ALTER TYPE "ProductType" RENAME VALUE 'INFORMAL_WRAPPED' TO 'INFORMAL';
ALTER TYPE "ProductType" RENAME VALUE 'LOOSE_COMMODITY' TO 'LOOSE';
ALTER TYPE "ProductType" RENAME VALUE 'RESEARCH_BENCHMARK' TO 'RESEARCH';

-- Drop redundant isConsumerFacing index and column (derived from productType != 'RESEARCH')
DROP INDEX IF EXISTS "products_isConsumerFacing_idx";
ALTER TABLE "products" DROP COLUMN IF EXISTS "isConsumerFacing";
