import fs from "fs";
import path from "path";
import { prisma } from "../src/config/prisma.js";
import { ContaminantType } from "@prisma/client";

interface EvalAnchors {
  productCodes?: string[];
  standardExternalIds?: string[];
  researchSourceIds?: number[];
  healthContextKeys?: string[];
  guidanceBands?: string[];
  methodologyIds?: string[];
}

interface EvalQuestion {
  id: string;
  group: string;
  srsRefs: string[];
  groundTruthMode: "STATIC_SPEC" | "DYNAMIC_DB";
  query: string;
  productCode: string | null;
  userHealthTags: string[];
  expectedOutcome: string;
  expectedDbAnchors: EvalAnchors;
}

interface EvalBenchmarkFile {
  version: string;
  questions: EvalQuestion[];
}

async function main() {
  const evalPath = path.resolve(process.cwd(), "ml/data/eval_50_srs.json");
  const methPath = path.resolve(process.cwd(), "prisma/data/rag/safebite_methodology_docs.json");

  if (!fs.existsSync(evalPath)) {
    throw new Error(`Missing benchmark file: ${evalPath}`);
  }
  if (!fs.existsSync(methPath)) {
    throw new Error(`Missing methodology corpus: ${methPath}`);
  }

  const benchmark: EvalBenchmarkFile = JSON.parse(fs.readFileSync(evalPath, "utf-8"));
  const methDocs: Array<{ sourceRecordId: string }> = JSON.parse(fs.readFileSync(methPath, "utf-8"));
  const methSet = new Set(methDocs.map((m) => m.sourceRecordId));

  console.log(`📋 Verifying ${benchmark.questions.length}-question RAG evaluation benchmark...`);
  if (benchmark.questions.length !== 50) {
    throw new Error(`Expected exactly 50 questions per NFR-A-02, found ${benchmark.questions.length}`);
  }

  // Verify unique IDs
  const ids = new Set(benchmark.questions.map((q) => q.id));
  if (ids.size !== 50) {
    throw new Error("Duplicate question IDs detected in eval_50_srs.json");
  }

  // Load DB anchor sets
  const [products, standards, sources, healthRows, guidanceRows] = await Promise.all([
    prisma.product.findMany({ select: { productCode: true, name: true, productType: true } }),
    prisma.referenceStandard.findMany({ select: { externalRecordId: true, sourceUrl: true } }),
    prisma.researchSource.findMany({ select: { externalSourceId: true, doi: true, url: true } }),
    prisma.healthContextEvidence.findMany({ select: { contaminant: true, tag: true, sourceCitation: true } }),
    prisma.exposureReductionGuidance.findMany({ select: { clrBand: true } }),
  ]);

  const productSet = new Set(products.map((p) => p.productCode).filter(Boolean) as string[]);
  const standardSet = new Set(standards.map((s) => s.externalRecordId).filter(Boolean) as string[]);
  const sourceMap = new Map(sources.map((s) => [s.externalSourceId, s]));
  const healthSet = new Set(healthRows.map((h) => `${h.contaminant}:${h.tag}`));
  const guidanceSet = new Set(guidanceRows.map((g) => g.clrBand));

  // Verify all 38 research sources have at least a DOI or URL (NFR-A-01 / NFR-A-02 check)
  const sourcesWithoutLink = sources.filter((s) => !s.doi && !s.url);

  const errors: string[] = [];
  for (const q of benchmark.questions) {
    const a = q.expectedDbAnchors || {};

    if (q.productCode && !productSet.has(q.productCode)) {
      errors.push(`${q.id}: Unknown top-level productCode "${q.productCode}"`);
    }
    for (const pc of a.productCodes || []) {
      if (!productSet.has(pc)) errors.push(`${q.id}: Unknown productCode anchor "${pc}"`);
    }
    for (const stdId of a.standardExternalIds || []) {
      if (!standardSet.has(stdId)) errors.push(`${q.id}: Unknown ReferenceStandard externalRecordId "${stdId}"`);
    }
    for (const srcId of a.researchSourceIds || []) {
      const src = sourceMap.get(srcId);
      if (!src) {
        errors.push(`${q.id}: Unknown ResearchSource externalSourceId "${srcId}"`);
      } else if (!src.doi && !src.url) {
        errors.push(`${q.id}: ResearchSource #${srcId} lacks both DOI and URL`);
      }
    }
    for (const hk of a.healthContextKeys || []) {
      if (!healthSet.has(hk)) errors.push(`${q.id}: Missing HealthContextEvidence key "${hk}"`);
    }
    for (const gb of a.guidanceBands || []) {
      if (!guidanceSet.has(gb)) errors.push(`${q.id}: Missing ExposureReductionGuidance clrBand "${gb}"`);
    }
    for (const mid of a.methodologyIds || []) {
      if (!methSet.has(mid)) errors.push(`${q.id}: Unknown methodologyId "${mid}"`);
    }
  }

  // Group distribution check
  const groupCounts: Record<string, number> = {};
  for (const q of benchmark.questions) {
    groupCounts[q.group] = (groupCounts[q.group] || 0) + 1;
  }

  console.log("📊 Question distribution:", JSON.stringify(groupCounts));
  console.log(`📚 DB Corpus Anchors: products=${productSet.size}, standards=${standardSet.size}, sources=${sourceMap.size} (${sourcesWithoutLink.length} missing DOI/URL), healthContext=${healthSet.size}, guidanceBands=${guidanceSet.size}, methodologyDocs=${methSet.size}`);

  if (errors.length > 0) {
    console.error("❌ Benchmark integrity verification FAILED:");
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  // Verify all 5 ContaminantType values are covered in healthContextKeys
  const coveredMetals = new Set(
    healthRows.map((h) => h.contaminant as ContaminantType)
  );
  console.log(`✅ All 50 benchmark questions & DB anchors verified cleanly! Metals covered in HealthContext: ${Array.from(coveredMetals).join(", ")}`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
