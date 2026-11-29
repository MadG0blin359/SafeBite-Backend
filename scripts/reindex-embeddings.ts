import fs from "fs";
import path from "path";
import { createHash, randomUUID } from "crypto";
import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.js";
import {
  formatDocumentForEmbedding,
  formatPgVector,
  geminiEmbeddingService,
} from "../src/services/gemini-embedding.service.js";

type KnowledgeSourceType = "STUDY" | "STANDARD" | "HEALTH" | "POLICY";

interface KnowledgeDocument {
  sourceType: KnowledgeSourceType;
  sourceRecordId: string;
  content: string;
  metadata: Record<string, unknown>;
}

interface MethodologyDoc {
  sourceRecordId: string;
  sourceType: "POLICY";
  title: string;
  ruleVersion: string;
  srsRefs: string[];
  content: string;
  sourceUrl?: string;
}

const METHODOLOGY_DOCS_PATH = path.resolve(
  process.cwd(),
  "prisma/data/rag/safebite_methodology_docs.json"
);
const BATCH_SIZE = 20;
const BATCH_TIMEOUT_MS = 15000;

function computeContentHash(model: string, content: string): string {
  return createHash("sha256").update(`${model}::${content}`).digest("hex");
}

function docKey(sourceType: string, sourceRecordId: string): string {
  return `${sourceType}::${sourceRecordId}`;
}

async function loadCorpusDocuments(): Promise<KnowledgeDocument[]> {
  const [sources, standards, healthRecords, guidanceBands] = await Promise.all([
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
  ]);

  const methodologyDocs: MethodologyDoc[] = JSON.parse(
    fs.readFileSync(METHODOLOGY_DOCS_PATH, "utf-8")
  );

  const docs: KnowledgeDocument[] = [];

  // 1. Peer-reviewed research studies (STUDY)
  for (const s of sources) {
    const extId = String(s.externalSourceId ?? s.id);
    const citation = s.doi ? `DOI: ${s.doi}` : s.url ? `URL: ${s.url}` : "URL: none";
    const content = [
      `[STUDY #${extId}] "${s.title}" (${s.publicationYear}) by ${s.authors}.`,
      `Journal: ${s.journal || "Peer-reviewed study"}.`,
      `Location: ${s.location || "Pakistan"}. Sample size: ${s.sampleSize ?? "Not specified"}.`,
      `Analytical method: ${s.methodology || "Not specified"}.`,
      s.summary ? `Summary: ${s.summary}` : "",
      `Citation: ${citation}.`,
    ]
      .filter(Boolean)
      .join(" ");

    docs.push({
      sourceType: "STUDY",
      sourceRecordId: extId,
      content,
      metadata: {
        externalSourceId: s.externalSourceId,
        title: s.title,
        authors: s.authors,
        publicationYear: s.publicationYear,
        journal: s.journal,
        location: s.location,
        sampleSize: s.sampleSize,
        methodology: s.methodology,
        doi: s.doi,
        url: s.url,
      },
    });
  }

  // 2. Regulatory reference standards (STANDARD)
  for (const std of standards) {
    const recordId = std.externalRecordId ?? std.id;
    const matrix = std.productMatrix || std.category.name;
    const content = [
      `[STANDARD ${recordId}] Authority: ${std.authority} (${std.referenceRole}).`,
      `Code: ${std.standardCode} (${std.version}).`,
      `Food Category: ${std.category.name}. Matrix: ${matrix}.`,
      `Contaminant: ${std.contaminant}.`,
      `Maximum Limit: ${std.limitValue} ${std.unit} (${std.basis}).`,
      std.notes ? `Applicability Notes: ${std.notes}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    docs.push({
      sourceType: "STANDARD",
      sourceRecordId: recordId,
      content,
      metadata: {
        externalRecordId: std.externalRecordId,
        authority: std.authority,
        standardCode: std.standardCode,
        version: std.version,
        referenceRole: std.referenceRole,
        contaminant: std.contaminant,
        categoryId: std.category.id,
        categoryName: std.category.name,
        productMatrix: std.productMatrix,
        limitValue: std.limitValue,
        unit: std.unit,
        basis: std.basis,
        sourceUrl: std.sourceUrl,
      },
    });
  }

  // 3. Health-context evidence records (HEALTH)
  for (const h of healthRecords) {
    const recordId = `${h.contaminant}:${h.tag}`;
    const content = `[HEALTH ${h.contaminant} | Profile: ${h.tag} | Evidence: ${h.evidenceStrength}] ${h.summary} Source: ${h.sourceCitation} (Reviewed by ${h.reviewer}).`;

    docs.push({
      sourceType: "HEALTH",
      sourceRecordId: recordId,
      content,
      metadata: {
        recordId: h.id,
        contaminant: h.contaminant,
        tag: h.tag,
        evidenceStrength: h.evidenceStrength,
        sourceCitation: h.sourceCitation,
        reviewer: h.reviewer,
        reviewDate: h.reviewDate.toISOString().slice(0, 10),
      },
    });
  }

  // 4. Exposure-reduction guidance bands + SafeBite methodology rules (POLICY)
  for (const g of guidanceBands) {
    const recordId = `GUIDANCE:${g.clrBand}`;
    const content = `[POLICY EXPOSURE_GUIDANCE | Band: ${g.clrBand}] ${g.guidanceText} Source: ${g.sourceCitation} (Reviewed by ${g.reviewer}).`;

    docs.push({
      sourceType: "POLICY",
      sourceRecordId: recordId,
      content,
      metadata: {
        kind: "EXPOSURE_REDUCTION_GUIDANCE",
        recordId: g.id,
        clrBand: g.clrBand,
        sourceCitation: g.sourceCitation,
        reviewer: g.reviewer,
        reviewDate: g.reviewDate.toISOString().slice(0, 10),
      },
    });
  }

  for (const doc of methodologyDocs) {
    const content = `[POLICY ${doc.sourceRecordId}] ${doc.title} (Rule v${doc.ruleVersion}; SRS ${doc.srsRefs.join(", ")}): ${doc.content}`;
    docs.push({
      sourceType: "POLICY",
      sourceRecordId: doc.sourceRecordId,
      content,
      metadata: {
        kind: "METHODOLOGY",
        sourceRecordId: doc.sourceRecordId,
        title: doc.title,
        ruleVersion: doc.ruleVersion,
        srsRefs: doc.srsRefs,
        url: doc.sourceUrl ?? null,
      },
    });
  }

  return docs;
}

function parseRateLimitDelayMs(errMsg: string, attempt: number): number {
  const retryMatch = errMsg.match(/retry(?:Delay["':\s]+| in )(\d+(?:\.\d+)?)\s*s/i);
  if (retryMatch) {
    return Math.ceil(parseFloat(retryMatch[1]) * 1000) + 1500;
  }
  return errMsg.includes("429") ? 62000 : attempt * 2000;
}

function isTransientEmbeddingError(errMsg: string): boolean {
  if (/failed \((?:400|401|403|404)\b/i.test(errMsg)) return false;
  if (errMsg.includes("not configured") || errMsg.includes("empty input")) return false;
  return true;
}

async function embedBatchWithRetry(texts: string[]): Promise<number[][]> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      return await geminiEmbeddingService.embedBatch(texts, BATCH_TIMEOUT_MS);
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (!isTransientEmbeddingError(msg) || attempt >= 5) {
        throw error;
      }
      const delayMs = parseRateLimitDelayMs(msg, attempt);
      console.warn(
        `   ⚠️  Embedding batch attempt ${attempt} hit transient error (${msg.includes("429") ? "rate limit" : "timeout/network"}); retrying in ${Math.round(delayMs / 1000)}s...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function main() {
  const isDryRun = process.argv.includes("--dry-run");
  const docs = await loadCorpusDocuments();
  const model = env.GEMINI_EMBEDDING_MODEL;

  const byType = docs.reduce<Record<string, number>>((acc, doc) => {
    acc[doc.sourceType] = (acc[doc.sourceType] ?? 0) + 1;
    return acc;
  }, {});

  console.log(`📚 Loaded ${docs.length} knowledge documents:`, byType);

  if (isDryRun) {
    console.log("🧪 Dry run complete — no embeddings generated or DB writes executed.");
    return;
  }

  // Inspect existing vector_store rows to skip unchanged records & prune stale entries
  const existingRows = await prisma.$queryRaw<
    Array<{ id: string; sourceType: string; sourceRecordId: string; contentHash: string; hasEmbedding: boolean }>
  >`
    SELECT id, "sourceType", "sourceRecordId", "contentHash", (embedding IS NOT NULL) AS "hasEmbedding"
    FROM vector_store
  `;

  const activeKeys = new Set(docs.map((d) => docKey(d.sourceType, d.sourceRecordId)));
  const staleIds = existingRows
    .filter((r) => !activeKeys.has(docKey(r.sourceType, r.sourceRecordId)))
    .map((r) => r.id);

  let pruned = 0;
  if (staleIds.length > 0) {
    const res = await prisma.$executeRaw`
      DELETE FROM vector_store WHERE id = ANY(${staleIds}::text[])
    `;
    pruned = Number(res);
  }

  const existingHashMap = new Map(
    existingRows.map((r) => [
      docKey(r.sourceType, r.sourceRecordId),
      r.hasEmbedding ? r.contentHash : null,
    ])
  );

  const pending: Array<{ doc: KnowledgeDocument; embeddingInput: string; contentHash: string }> = [];
  let skipped = 0;

  for (const doc of docs) {
    const embeddingInput = formatDocumentForEmbedding(
      `${doc.sourceType} ${doc.sourceRecordId}`,
      doc.content
    );
    const hash = computeContentHash(model, embeddingInput);
    if (existingHashMap.get(docKey(doc.sourceType, doc.sourceRecordId)) === hash) {
      skipped++;
    } else {
      pending.push({ doc, embeddingInput, contentHash: hash });
    }
  }

  console.log(
    `🔄 Vector sync plan (${model}): toIndex=${pending.length}, unchangedSkipped=${skipped}, stalePruned=${pruned}`
  );

  let indexed = 0;
  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const slice = pending.slice(i, i + BATCH_SIZE);
    const vectors = await embedBatchWithRetry(slice.map((item) => item.embeddingInput));

    for (let j = 0; j < slice.length; j++) {
      const { doc, contentHash } = slice[j];
      const pgVector = formatPgVector(vectors[j]);
      const metadataJson = JSON.stringify(doc.metadata);
      const id = randomUUID();

      await prisma.$executeRaw`
        INSERT INTO vector_store (
          id, "sourceRecordId", "sourceType", content, metadata, "contentHash", embedding, "embeddingModel", "createdAt", "updatedAt"
        ) VALUES (
          ${id}, ${doc.sourceRecordId}, ${doc.sourceType}, ${doc.content}, ${metadataJson}::jsonb, ${contentHash}, ${pgVector}::vector(1536), ${model}, NOW(), NOW()
        )
        ON CONFLICT ("sourceType", "sourceRecordId") DO UPDATE SET
          content = EXCLUDED.content,
          metadata = EXCLUDED.metadata,
          "contentHash" = EXCLUDED."contentHash",
          embedding = EXCLUDED.embedding,
          "embeddingModel" = EXCLUDED."embeddingModel",
          "updatedAt" = NOW()
      `;
      indexed++;
    }

    console.log(`   ✅ Indexed ${indexed}/${pending.length} vectors...`);
  }

  console.log(
    `🎉 RAG Vector Indexing complete: total=${docs.length}, indexed=${indexed}, skipped=${skipped}, pruned=${pruned}`
  );
}

main()
  .catch((error) => {
    console.error("❌ Failed to reindex RAG embeddings:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
