import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

interface BrandLogoManifestEntry {
  brand: string;
  slug: string;
  file: string;
  sizeBytes: number;
}

const LOGOS_DIR = path.resolve(process.cwd(), "prisma/data/brand-logos");
const MANIFEST_PATH = path.join(LOGOS_DIR, "manifest.json");

export async function seedBrandLogos(prisma: PrismaClient): Promise<{
  logosSynced: number;
  productsLinked: number;
}> {
  const manifest = JSON.parse(
    fs.readFileSync(MANIFEST_PATH, "utf-8")
  ) as BrandLogoManifestEntry[];

  const validSlugs = new Set<string>();
  let productsLinked = 0;

  for (const entry of manifest) {
    const filePath = path.join(LOGOS_DIR, entry.file);
    const buffer = fs.readFileSync(filePath);
    validSlugs.add(entry.slug);

    await prisma.brandLogo.upsert({
      where: { brand: entry.brand },
      update: {
        slug: entry.slug,
        mimeType: "image/png",
        data: buffer,
        sizeBytes: buffer.length,
      },
      create: {
        brand: entry.brand,
        slug: entry.slug,
        mimeType: "image/png",
        data: buffer,
        sizeBytes: buffer.length,
      },
    });

    const updated = await prisma.product.updateMany({
      where: { brand: entry.brand },
      data: { imageUrl: `/api/brands/${entry.slug}/logo` },
    });
    productsLinked += updated.count;
  }

  await prisma.brandLogo.deleteMany({
    where: { slug: { notIn: Array.from(validSlugs) } },
  });

  return { logosSynced: manifest.length, productsLinked };
}
