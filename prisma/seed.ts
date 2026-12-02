import { PrismaClient, ContaminantType, StandardAuthority, ReferenceRole } from "@prisma/client";
import { ensureSafeBiteCategories, seedPsqcaStandards } from "./seed-standards.js";
import { seedProducts } from "./seed-products.js";
import { HEALTH_CONTEXT_EVIDENCE_SEED } from "./mappings/health-context-evidence.mapping.js";
import { EXPOSURE_REDUCTION_GUIDANCE_SEED } from "./mappings/exposure-reduction-guidance.mapping.js";

const prisma = new PrismaClient();

/**
 * Idempotently reconciles a seeded table by natural key: removes duplicate or obsolete rows,
 * updates existing records in place, and creates any newly introduced records.
 */
async function reconcileByKey<TRow extends { id: string }, TRec>(
  existingRows: TRow[],
  desiredRecords: TRec[],
  getRowKey: (row: TRow) => string,
  getRecKey: (rec: TRec) => string,
  ops: {
    deleteMany: (ids: string[]) => Promise<unknown>;
    update: (id: string, rec: TRec) => Promise<unknown>;
    create: (rec: TRec) => Promise<unknown>;
  }
): Promise<void> {
  const existingByKey = new Map<string, string>();
  const duplicateIds: string[] = [];

  for (const row of existingRows) {
    const key = getRowKey(row);
    if (!existingByKey.has(key)) {
      existingByKey.set(key, row.id);
    } else {
      duplicateIds.push(row.id);
    }
  }

  const desiredKeys = new Set(desiredRecords.map(getRecKey));
  const obsoleteIds = existingRows
    .filter((row) => !desiredKeys.has(getRowKey(row)))
    .map((row) => row.id);

  const idsToDelete = [...duplicateIds, ...obsoleteIds];
  if (idsToDelete.length > 0) {
    await ops.deleteMany(idsToDelete);
  }

  for (const rec of desiredRecords) {
    const existingId = existingByKey.get(getRecKey(rec));
    if (existingId) {
      await ops.update(existingId, rec);
    } else {
      await ops.create(rec);
    }
  }
}

async function main() {
  console.log("🌱 Starting SafeBite Database Seeding...");

  // 1. Seed Canonical SafeBite Food Categories
  console.log("1. Seeding SafeBite Food Categories...");
  const categoryMap = await ensureSafeBiteCategories(prisma);

  // 2. Ingest Verified PSQCA Regulatory Standards Matrix from Excel
  console.log("2. Seeding Verified PSQCA Regulatory Standards from Excel...");
  const stdSummary = await seedPsqcaStandards(prisma, categoryMap);
  console.log(
    `   ✅ PSQCA Standards: ${stdSummary.ingestedPsqcaRows} ingested (` +
      `${stdSummary.skippedNonCoreElementRows} non-tracked contaminants skipped, ` +
      `${stdSummary.skippedNonFoodOrGuidelineRows} non-food/guideline rows skipped)`
  );

  // 2b. Seed Codex Fallback & EU Secondary Comparison References (FR-04-03 / Table 8)
  const supplementaryStandards = [
    // Instant Noodles
    {
      externalRecordId: "CXS-193-1995-NOODLES-PB",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.LEAD,
      categoryName: "Instant Noodles",
      productMatrix: "Instant noodles",
      limitValue: 0.2,
      unit: "mg/kg",
      basis: "dry_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 international fallback for cereal-based noodles on a dry-mass basis when no PSQCA Lead limit is defined (FR-04-01).",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    {
      externalRecordId: "CXS-193-1995-NOODLES-CD",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Instant Noodles",
      productMatrix: "Instant noodles",
      limitValue: 0.1,
      unit: "mg/kg",
      basis: "dry_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 international fallback cereal-derived Cadmium limit on a dry-mass basis applied in the absence of a PSQCA limit (FR-04-01).",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    // Packaged Tea & Coffee (Codex CXS 193 & EU 2023/915 Fallbacks)
    {
      externalRecordId: "CXS-193-1995-TEA-PB",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.LEAD,
      categoryName: "Packaged Tea & Coffee",
      productMatrix: "Tea (green, black, dried)",
      limitValue: 5.0,
      unit: "mg/kg",
      basis: "dry_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "International fallback for dried tea leaves on a dry-mass basis when no PSQCA statutory Lead limit exists; not intended for liquid brewed infusions.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    {
      externalRecordId: "EU-2023-915-TEA-CD",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Packaged Tea & Coffee",
      productMatrix: "Dried tea leaves and herbal infusions",
      limitValue: 0.2,
      unit: "mg/kg",
      basis: "dry_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "EU 2023/915 Annex I §3.2 fallback for dried tea leaves and herbal infusions (dry-mass basis), used because neither PSQCA nor Codex defines a tea Cadmium ML.",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    // Snack Foods & Chips (Codex CXS 193 Fallbacks)
    {
      externalRecordId: "CXS-193-1995-SNACKS-PB",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.LEAD,
      categoryName: "Snack Foods & Chips",
      productMatrix: "Root and tuber vegetables, potato snacks",
      limitValue: 0.1,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 root/tuber-derived international fallback for potato and savory snacks (as-sold mass basis) where no PSQCA Lead ML exists.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    {
      externalRecordId: "CXS-193-1995-SNACKS-CD",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Snack Foods & Chips",
      productMatrix: "Root and tuber vegetables, potato snacks",
      limitValue: 0.1,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 root/tuber Cadmium fallback (as-sold mass basis) applied to potato snacks and chips when no PSQCA limit exists.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    // Biscuits & Cookies (Codex Cadmium Fallback)
    {
      externalRecordId: "CXS-193-1995-BISCUITS-CD",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Biscuits & Cookies",
      productMatrix: "Cereal-based baked goods, biscuits",
      limitValue: 0.1,
      unit: "mg/kg",
      basis: "dry_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 international fallback for cereal-based baked goods (dry-mass basis), supplementing PS 383 which specifies Lead and Arsenic only.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    // Chocolates & Confectionery (Codex Lead Fallback)
    {
      externalRecordId: "CXS-193-1995-CHOC-PB",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.LEAD,
      categoryName: "Chocolates & Confectionery",
      productMatrix: "Chocolate and confectionery",
      limitValue: 0.1,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 international fallback Lead maximum limit (as-sold mass basis) for chocolate and cocoa confectionery when PSQCA lacks a numeric limit.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    // Infant Formula & Baby Foods (EU 2023/915 Cadmium International Fallbacks)
    {
      externalRecordId: "EU-2023-915-INFANT-FORMULA-CD",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Infant Formula & Baby Foods",
      productMatrix: "Infant formula, follow-on formula, powdered milk (nan, lactogen, similac, meiji, morinaga)",
      limitValue: 0.02,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "EU 2023/915 Annex I §3.2 fallback for powdered cow's milk infant/follow-on formula (0.02 mg/kg as sold), applied because PS 1688-2008 and Codex lack a formula Cadmium ML.",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    {
      externalRecordId: "EU-2023-915-BABY-CEREAL-CD",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Infant Formula & Baby Foods",
      productMatrix: "Processed cereal-based foods and baby foods (cerelac, horlicks, complan, chocos, bournvita, milo, nido)",
      limitValue: 0.04,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "EU 2023/915 Annex I §3.2 fallback for processed cereal-based baby foods (0.04 mg/kg as sold), distinguished by productMatrix from powdered infant formula (0.02 mg/kg).",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    // Processed Fruit & Sauces (EU 2023/915 Cadmium International Fallback for fruit preserves, tomato ketchup/paste & sauces)
    {
      externalRecordId: "EU-2023-915-PROCESSED-FRUIT-SAUCES-CD",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Processed Fruit & Sauces",
      productMatrix: "Fruit preserves, jams, marmalades, tomato ketchup, tomato paste, and fruit/vegetable sauces",
      limitValue: 0.05,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "EU 2023/915 Annex I §3.2 fruit/fruiting-vegetable derived Cadmium fallback (as-sold mass basis) for preserves, sauces, and tomato ketchup when PSQCA/Codex lack an ML.",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    // Secondary Comparison References (EU 2023/915)
    {
      externalRecordId: "EU-2023-915-MILK-PB",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.LEAD,
      categoryName: "Packaged Liquid Milk",
      productMatrix: "Packaged liquid milk",
      limitValue: 0.02,
      unit: "mg/kg",
      basis: "wet_mass",
      referenceRole: ReferenceRole.SECONDARY_COMPARISON,
      notes:
        "EU 2023/915 Annex I §3.1 strict raw/heat-treated milk Lead benchmark (wet-mass basis); displayed as secondary comparison alongside primary PSQCA/Codex CLR grading (FR-04-02).",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    {
      externalRecordId: "EU-2023-915-CHOC-CD",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Chocolates & Confectionery",
      productMatrix: "Milk chocolate",
      limitValue: 0.1,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.SECONDARY_COMPARISON,
      notes:
        "EU 2023/915 Annex I §3.2 secondary comparison limit for milk chocolate (<30% total dry cocoa solids, as sold), shown alongside PSQCA/Codex primary limits (FR-04-02).",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    // Rice & Basmati Grains (Codex CXS 193 & EU 2023/915 Fallbacks for Lead)
    {
      externalRecordId: "CXS-193-1995-RICE-PB",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.LEAD,
      categoryName: "Rice & Basmati Grains",
      productMatrix: "Cereal grains (including rice)",
      limitValue: 0.2,
      unit: "mg/kg",
      basis: "wet_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 cereal grains (including rice) international fallback Lead limit (0.20 mg/kg wet-mass basis), used because PSQCA lacks a standalone rice Lead ML.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    {
      externalRecordId: "EU-2023-915-RICE-PB",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.LEAD,
      categoryName: "Rice & Basmati Grains",
      productMatrix: "Cereals (including rice)",
      limitValue: 0.2,
      unit: "mg/kg",
      basis: "wet_mass",
      referenceRole: ReferenceRole.SECONDARY_COMPARISON,
      notes:
        "EU 2023/915 Annex I §3.1 secondary comparison Lead limit for cereals including rice (0.20 mg/kg wet-mass basis), displayed alongside Codex CXS 193-1995 (FR-04-02).",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
    // Commercial Bread & Bakery (Codex CXS 193 & EU 2023/915 Grain Ceiling Fallback for Cadmium)
    {
      externalRecordId: "CXS-193-1995-BREAD-CD",
      authority: StandardAuthority.CODEX,
      standardCode: "CXS 193-1995",
      version: "2025",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Commercial Bread & Bakery",
      productMatrix: "Cereal grains, bread, and bakery products",
      limitValue: 0.2,
      unit: "mg/kg",
      basis: "dry_mass",
      referenceRole: ReferenceRole.INTERNATIONAL_FALLBACK,
      notes:
        "Codex CXS 193-1995 cereal grain ceiling (0.20 mg/kg wheat-derived limit on dry-mass basis) applied as international fallback for bread and bakery products when PSQCA lacks a Cadmium ML.",
      sourceUrl: "https://www.fao.org/fao-who-codexalimentarius/codex-texts/standards/en/",
    },
    {
      externalRecordId: "EU-2023-915-BREAD-CD",
      authority: StandardAuthority.EU,
      standardCode: "EU 2023/915",
      version: "2026",
      contaminant: ContaminantType.CADMIUM,
      categoryName: "Commercial Bread & Bakery",
      productMatrix: "Cereals, bread, and bakery products",
      limitValue: 0.2,
      unit: "mg/kg",
      basis: "mass",
      referenceRole: ReferenceRole.SECONDARY_COMPARISON,
      notes:
        "EU 2023/915 Annex I §3.2 secondary comparison Cadmium benchmark (0.20 mg/kg cereal grain ceiling, as-sold mass basis) for bread and bakery products (FR-04-02).",
      sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R0915-20260819",
    },
  ];

  for (const std of supplementaryStandards) {
    const categoryId = categoryMap.get(std.categoryName);
    if (!categoryId) continue;

    const data = {
      externalRecordId: std.externalRecordId,
      authority: std.authority,
      standardCode: std.standardCode,
      version: std.version,
      contaminant: std.contaminant,
      categoryId,
      productMatrix: std.productMatrix,
      limitValue: std.limitValue,
      unit: std.unit,
      basis: std.basis,
      referenceRole: std.referenceRole,
      notes: std.notes,
      sourceUrl: std.sourceUrl,
    };

    await prisma.referenceStandard.upsert({
      where: { externalRecordId: std.externalRecordId },
      update: data,
      create: data,
    });
  }

  // Clean up any legacy unkeyed supplementary standards from pre-migration seeds
  await prisma.referenceStandard.deleteMany({
    where: {
      externalRecordId: null,
    },
  });

  // 3. Ingest Research Sources, Products, Retail Barcodes & Chemical Measurements
  console.log("3. Ingesting Research Sources, Products, Retail Barcodes & Chemical Measurements...");
  const prodSummary = await seedProducts(prisma, categoryMap);
  console.log(
    `   ✅ Products Seeded: ${prodSummary.productsIngested} products, ` +
      `${prodSummary.sourcesIngested} research sources, ` +
      `${prodSummary.barcodesIngested} retail barcodes, ` +
      `${prodSummary.measurementsIngested} heavy metal measurements, ` +
      `${prodSummary.analysesCalculated} safety analyses precomputed.`
  );

  // 5. Sync Curated Health-Context Evidence (FR-16, deterministic & idempotent)
  console.log("5. Syncing Health-Context Evidence Records...");
  await reconcileByKey(
    await prisma.healthContextEvidence.findMany({ orderBy: { createdAt: "asc" } }),
    HEALTH_CONTEXT_EVIDENCE_SEED,
    (row) => `${row.contaminant}:${row.tag}`,
    (rec) => `${rec.contaminant}:${rec.tag}`,
    {
      deleteMany: (ids) => prisma.healthContextEvidence.deleteMany({ where: { id: { in: ids } } }),
      update: (id, data) => prisma.healthContextEvidence.update({ where: { id }, data }),
      create: (data) => prisma.healthContextEvidence.create({ data }),
    }
  );
  console.log(`   ✅ Health-Context Evidence synced: ${HEALTH_CONTEXT_EVIDENCE_SEED.length} reviewed records.`);

  // 6. Sync Exposure-Reduction Guidance (FR-17, deterministic & idempotent)
  console.log("6. Syncing Exposure-Reduction Guidance Records...");
  await reconcileByKey(
    await prisma.exposureReductionGuidance.findMany({ orderBy: { createdAt: "asc" } }),
    EXPOSURE_REDUCTION_GUIDANCE_SEED,
    (row) => row.clrBand,
    (rec) => rec.clrBand,
    {
      deleteMany: (ids) => prisma.exposureReductionGuidance.deleteMany({ where: { id: { in: ids } } }),
      update: (id, data) => prisma.exposureReductionGuidance.update({ where: { id }, data }),
      create: (data) => prisma.exposureReductionGuidance.create({ data }),
    }
  );
  console.log(`   ✅ Exposure-Reduction Guidance synced: ${EXPOSURE_REDUCTION_GUIDANCE_SEED.length} bands.`);

  // 7. Sync Brand Logos & Link Product imageUrl (idempotent)
  console.log("7. Syncing Brand Logos...");
  const { seedBrandLogos } = await import("./seed-brand-logos.js");
  const logoSummary = await seedBrandLogos(prisma);
  console.log(
    `   ✅ Brand Logos synced: ${logoSummary.logosSynced} logos stored, ${logoSummary.productsLinked} products linked.`
  );

  console.log("🎉 SafeBite Database Seeding Completed Successfully!");
}

main()
  .catch((e) => {
    console.error("❌ Seeding Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
