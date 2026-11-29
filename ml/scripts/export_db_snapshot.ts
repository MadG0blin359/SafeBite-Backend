import fs from "fs";
import path from "path";
import { prisma } from "../../src/config/prisma.js";
import { ACTIVE_RULE_VERSION } from "../../src/constants/status.constants.js";

const METHODOLOGY_PATH = path.resolve(
  process.cwd(),
  "prisma/data/rag/safebite_methodology_docs.json"
);
const OUTPUT_PATH = path.resolve(process.cwd(), "ml/data/db_snapshot.json");

function assertFiniteJson(value: unknown, pathLabel = "root"): void {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`Non-finite numeric value encountered at ${pathLabel}`);
  }
  if (Array.isArray(value)) {
    value.forEach((v, idx) => assertFiniteJson(v, `${pathLabel}[${idx}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      assertFiniteJson(v, `${pathLabel}.${k}`);
    }
  }
}

async function main() {
  const [
    categories,
    researchSources,
    referenceStandards,
    healthContextEvidence,
    exposureReductionGuidance,
    products,
  ] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: "asc" } }),
    prisma.researchSource.findMany({ orderBy: { externalSourceId: "asc" } }),
    prisma.referenceStandard.findMany({
      include: { category: { select: { id: true, name: true } } },
      orderBy: [{ authority: "asc" }, { standardCode: "asc" }, { contaminant: "asc" }],
    }),
    prisma.healthContextEvidence.findMany({
      orderBy: [{ contaminant: "asc" }, { tag: "asc" }],
    }),
    prisma.exposureReductionGuidance.findMany({
      orderBy: { clrBand: "asc" },
    }),
    prisma.product.findMany({
      orderBy: { productCode: "asc" },
      include: {
        category: { select: { id: true, name: true } },
        barcodes: { select: { barcode: true, format: true }, orderBy: { barcode: "asc" } },
        researchData: {
          include: {
            source: {
              select: {
                id: true,
                externalSourceId: true,
                title: true,
                authors: true,
                publicationYear: true,
                doi: true,
                url: true,
              },
            },
          },
          orderBy: [{ contaminant: "asc" }, { createdAt: "asc" }],
        },
        analysisResults: {
          where: { ruleVersion: ACTIVE_RULE_VERSION },
          orderBy: { calculatedAt: "desc" },
          take: 1,
        },
      },
    }),
  ]);

  const methodologyDocs = JSON.parse(fs.readFileSync(METHODOLOGY_PATH, "utf-8"));

  const standardById = new Map(
    referenceStandards.map((s) => [s.id, s.externalRecordId ?? s.id])
  );

  const formattedProducts = products.map((p) => {
    const analysis = p.analysisResults[0];
    if (!analysis) {
      throw new Error(
        `Missing active AnalysisResult (${ACTIVE_RULE_VERSION}) for product ${p.productCode ?? p.id}`
      );
    }

    const allBarcodes = new Set<string>();
    if (p.barcode) allBarcodes.add(p.barcode);
    p.barcodes.forEach((b) => allBarcodes.add(b.barcode));

    // Map contaminant -> sorted unique externalSourceIds from product measurements
    const sourceIdsByContaminant = new Map<string, number[]>();
    for (const rd of p.researchData) {
      if (rd.source.externalSourceId == null) continue;
      const list = sourceIdsByContaminant.get(rd.contaminant) ?? [];
      if (!list.includes(rd.source.externalSourceId)) {
        list.push(rd.source.externalSourceId);
      }
      sourceIdsByContaminant.set(rd.contaminant, list);
    }

    const rawBreakdown = Array.isArray(analysis.clrBreakdown)
      ? (analysis.clrBreakdown as Array<Record<string, any>>)
      : [];

    const clrBreakdown = rawBreakdown.map((item) => {
      const selRef = item.selectedReference as Record<string, any> | null;
      const secWrapper = item.secondaryReference as Record<string, any> | null;
      const secRef = (secWrapper?.reference as Record<string, any> | null) ?? null;

      return {
        ...item,
        selectedReferenceExternalId: selRef?.id ? (standardById.get(selRef.id) ?? selRef.id) : null,
        secondaryReferenceExternalId: secRef?.id ? (standardById.get(secRef.id) ?? secRef.id) : null,
        sourceExternalIds: sourceIdsByContaminant.get(String(item.contaminant)) ?? [],
      };
    });

    const sourceExternalIds = Array.from(
      new Set(
        p.researchData
          .map((rd) => rd.source.externalSourceId)
          .filter((id): id is number => id !== null)
      )
    ).sort((a, b) => a - b);

    return {
      id: p.id,
      productCode: p.productCode ?? p.id,
      name: p.name,
      brand: p.brand,
      categoryId: p.category.id,
      categoryName: p.category.name,
      productType: p.productType,
      matrix: p.matrix,
      packageSize: p.packageSize,
      primaryBarcode: p.barcode,
      barcodes: Array.from(allBarcodes),
      sourceExternalIds,
      measurements: p.researchData.map((rd) => ({
        contaminant: rd.contaminant,
        concentration: rd.concentration,
        rawLOD: rd.rawLOD,
        unit: rd.unit,
        basis: rd.basis,
        evidenceLevel: rd.evidenceLevel,
        measurementStatus: rd.measurementStatus,
        sd: rd.sd,
        qualifier: rd.qualifier,
        externalSourceId: rd.source.externalSourceId,
      })),
      analysis: {
        ruleVersion: analysis.ruleVersion,
        grade: analysis.grade,
        gradeEligible: analysis.gradeEligible,
        statusText: analysis.statusText,
        reasonCode: analysis.reasonCode,
        cci: analysis.cci,
        maxClr: analysis.maxClr,
        highestContaminant: analysis.highestContaminant,
        eligibleCount: analysis.eligibleCount,
        testedCount: analysis.testedCount,
        excludedReasons: analysis.excludedReasons,
        clrBreakdown,
      },
    };
  });

  const snapshot = {
    exportedAt: new Date().toISOString(),
    ruleVersion: ACTIVE_RULE_VERSION,
    counts: {
      categories: categories.length,
      researchSources: researchSources.length,
      referenceStandards: referenceStandards.length,
      healthContextEvidence: healthContextEvidence.length,
      exposureReductionGuidance: exposureReductionGuidance.length,
      methodologyDocs: methodologyDocs.length,
      products: formattedProducts.length,
    },
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
    })),
    researchSources: researchSources.map((s) => ({
      id: s.id,
      externalSourceId: s.externalSourceId,
      title: s.title,
      authors: s.authors,
      publicationYear: s.publicationYear,
      journal: s.journal,
      location: s.location,
      sampleSize: s.sampleSize,
      methodology: s.methodology,
      summary: s.summary,
      doi: s.doi,
      url: s.url,
    })),
    referenceStandards: referenceStandards.map((std) => ({
      id: std.id,
      externalRecordId: std.externalRecordId ?? std.id,
      authority: std.authority,
      standardCode: std.standardCode,
      version: std.version,
      contaminant: std.contaminant,
      categoryId: std.category.id,
      categoryName: std.category.name,
      productMatrix: std.productMatrix,
      limitValue: std.limitValue,
      unit: std.unit,
      basis: std.basis,
      referenceRole: std.referenceRole,
      notes: std.notes,
      sourceUrl: std.sourceUrl,
    })),
    healthContextEvidence: healthContextEvidence.map((h) => ({
      id: h.id,
      key: `${h.contaminant}:${h.tag}`,
      contaminant: h.contaminant,
      tag: h.tag,
      summary: h.summary,
      evidenceStrength: h.evidenceStrength,
      sourceCitation: h.sourceCitation,
      reviewer: h.reviewer,
      reviewDate: h.reviewDate.toISOString().slice(0, 10),
    })),
    exposureReductionGuidance: exposureReductionGuidance.map((g) => ({
      id: g.id,
      clrBand: g.clrBand,
      guidanceText: g.guidanceText,
      sourceCitation: g.sourceCitation,
      reviewer: g.reviewer,
      reviewDate: g.reviewDate.toISOString().slice(0, 10),
    })),
    methodologyDocs,
    products: formattedProducts,
  };

  assertFiniteJson(snapshot);

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(snapshot, null, 2), "utf-8");

  const sizeKb = Math.round(fs.statSync(OUTPUT_PATH).size / 1024);
  console.log(`✅ Exported live PostgreSQL snapshot to ${OUTPUT_PATH} (${sizeKb} KB)`);
  console.log("📊 Counts:", snapshot.counts);
}

main()
  .catch((error) => {
    console.error("❌ Failed to export DB snapshot:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
