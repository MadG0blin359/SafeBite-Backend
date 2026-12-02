-- DropIndex
DROP INDEX "vector_store_embedding_hnsw_idx";

-- AlterTable
ALTER TABLE "vector_store" ALTER COLUMN "contentHash" DROP DEFAULT;

-- CreateTable
CREATE TABLE "brand_logos" (
    "id" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT 'image/png',
    "data" BYTEA NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brand_logos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "brand_logos_brand_key" ON "brand_logos"("brand");

-- CreateIndex
CREATE UNIQUE INDEX "brand_logos_slug_key" ON "brand_logos"("slug");
