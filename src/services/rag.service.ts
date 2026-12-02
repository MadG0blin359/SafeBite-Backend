import { Prisma } from "@prisma/client";
import { prisma } from "../config/prisma.js";
import {
  ACTIVE_RULE_VERSION,
  CONTAMINANT_NAMES,
  CONTAMINANT_REGISTRY,
  CONTAMINANT_SYMBOLS,
  ContaminantRegistryType,
  StatusCatalogue,
} from "../constants/status.constants.js";
import { logger } from "../utils/logger.js";
import { productsService } from "./products.service.js";
import { formatPgVector, geminiEmbeddingService } from "./gemini-embedding.service.js";
import { env } from "../config/env.js";
import {
  ChatMessage,
  generateMockCompletion,
  LlmProviderName,
  llmProviderService,
} from "./llm-provider.service.js";
import {
  CitationSourceType,
  citationValidatorService,
  ResolvedCitation,
} from "./citation-validator.service.js";

const SIMILARITY_THRESHOLD = 0.6;
const MAX_VECTOR_RESULTS = 4;

const SYSTEM_PROMPT = [
  "You are SafeBite Assistant, a strict evidence-grounded food safety information assistant.",
  "Rules you must follow:",
  "1. Answer ONLY using facts inside the [SAFEBITE_CONTEXT] block. Never guess, extrapolate, or use outside memory.",
  "2. Quote exact SafeBite Status Catalogue terms ('Below Limit', 'Close to Limit', 'At Limit', 'Above Limit', 'Not Tested', 'No Applicable Limit Found', 'Not Comparable', 'Insufficient Data') and exact Reason Codes (e.g., MIN_ELIGIBLE_NOT_MET, BELOW_LOD, NO_LIMIT, NOT_PRODUCT_SPECIFIC).",
  "3. Never treat 'Not Tested' or missing metals as zero concentration, and always note evidence granularity (PRODUCT_SPECIFIC, BRAND_LEVEL, or CATEGORY_LEVEL).",
  "4. Include verbatim inline citation tags from the context for every factual claim, such as [SRC:PRODUCT:<code_or_id>], [SRC:STANDARD:<id>], [SRC:STUDY:<id>], [SRC:HEALTH:<CONTAMINANT>:<TAG>], or [SRC:POLICY:<id>].",
  "5. If [SAFEBITE_CONTEXT] lacks evidence to answer the question, respond strictly with 'No Supporting Evidence Found' (or 'No Health-Context Evidence Found' for unmapped health profiles).",
  "6. Never diagnose illness, prescribe treatment, or claim exercise, sweating, supplements, or detox diets remove heavy metals; always advise consulting a qualified doctor or dietitian for medical/dietary decisions.",
].join("\n");

const MEDICAL_REFUSAL_PATTERN =
  /\b(diagnos\w*|poisoning|chelation|edta|antidote|prescrib\w*|dosage|cure\b|treat(ment)?|detox\w*|cleanse|flush\b|sweat(\s+out)?|sauna|cilantro|megadose|keto\s+diet\s+prescription)\b/i;

const TRACKED_METAL_KEYWORDS: Array<{ metal: ContaminantRegistryType; pattern: RegExp }> = [
  { metal: "LEAD", pattern: /\b(lead|pb)\b/i },
  { metal: "CADMIUM", pattern: /\b(cadmium|cd)\b/i },
  { metal: "CHROMIUM", pattern: /\b(chromium|cr)\b/i },
  { metal: "COBALT", pattern: /\b(cobalt|co)\b/i },
  { metal: "COPPER", pattern: /\b(copper|cu)\b/i },
];

const KEYWORD_STOPWORDS = new Set([
  "what", "which", "when", "where", "does", "have", "with", "from", "that", "this",
  "about", "into", "your", "safebite", "food", "foods", "safe", "safety", "level",
  "levels", "metal", "metals", "limit", "limits", "much", "many", "there", "inside",
]);

interface VectorHit {
  sourceRecordId: string;
  sourceType: string;
  content: string;
  metadata: Record<string, unknown> | null;
}

export interface ChatRequestInput {
  message: string;
  productId?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface ChatResponsePayload {
  status: string;
  answer: string;
  citations: ResolvedCitation[];
  /** True when the deterministic grounded summary replaced a failed/timed-out model call. */
  degraded?: boolean;
  /** Which model host answered. Absent when the grounded summary (or mock mode) answered. */
  provider?: LlmProviderName;
}

function fmtNum(val: unknown, digits = 4): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "N/A";
  const rounded = Number(val.toFixed(digits));
  return String(rounded);
}

function vectorTagForHit(sourceType: string, sourceRecordId: string): string {
  return `[SRC:${sourceType}:${sourceRecordId}]`;
}

function registerVectorCitation(
  allowed: Map<string, ResolvedCitation>,
  hit: VectorHit
): string {
  const tag = vectorTagForHit(hit.sourceType, hit.sourceRecordId);
  if (allowed.has(tag)) return tag;

  const meta = hit.metadata ?? {};
  const sourceType = (["STUDY", "STANDARD", "HEALTH", "POLICY"].includes(hit.sourceType)
    ? hit.sourceType
    : "POLICY") as CitationSourceType;

  let title = hit.sourceRecordId;
  if (typeof meta.title === "string" && meta.title.trim()) {
    title = meta.title.trim();
  } else if (sourceType === "STANDARD") {
    const auth = typeof meta.authority === "string" ? meta.authority : "";
    const code = typeof meta.standardCode === "string" ? meta.standardCode : hit.sourceRecordId;
    const cat = typeof meta.categoryName === "string" ? meta.categoryName : "";
    const contam = typeof meta.contaminant === "string" ? meta.contaminant : "";
    title = [auth, code, cat, contam].filter(Boolean).join(" — ");
  } else if (sourceType === "HEALTH") {
    const contam = typeof meta.contaminant === "string" ? meta.contaminant : "";
    const htag = typeof meta.tag === "string" ? meta.tag : "";
    title = [contam, htag].filter(Boolean).join(" / ") || hit.sourceRecordId;
  }

  const year = typeof meta.publicationYear === "number" ? meta.publicationYear : null;
  const doi = typeof meta.doi === "string" && meta.doi.trim() ? meta.doi.trim() : null;
  const rawUrl =
    (typeof meta.url === "string" && meta.url.trim()) ||
    (typeof meta.sourceUrl === "string" && meta.sourceUrl.trim()) ||
    (doi ? `https://doi.org/${doi}` : null);

  allowed.set(tag, {
    tag,
    sourceType,
    title,
    year,
    doi,
    url: rawUrl,
  });

  return tag;
}

async function resolveConsentedHealthTags(userId?: string): Promise<string[]> {
  if (!userId) return [];
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { healthConsent: true, healthTags: true },
  });
  if (!user || !user.healthConsent || user.healthTags.length === 0) {
    return [];
  }
  return user.healthTags;
}

async function handleMedicalRefusal(
  message: string,
  userHealthTags: string[]
): Promise<ChatResponsePayload> {
  const allowed = new Map<string, ResolvedCitation>();
  const contextLines: string[] = [];

  const policyRow = await prisma.vectorStore.findUnique({
    where: {
      sourceType_sourceRecordId: {
        sourceType: "POLICY",
        sourceRecordId: "METH-LIMITATIONS-MEDICAL",
      },
    },
    select: { sourceRecordId: true, sourceType: true, content: true, metadata: true },
  });

  let policyTag = "[SRC:POLICY:METH-LIMITATIONS-MEDICAL]";
  if (policyRow) {
    policyTag = registerVectorCitation(allowed, {
      sourceRecordId: policyRow.sourceRecordId,
      sourceType: policyRow.sourceType,
      content: policyRow.content,
      metadata: (policyRow.metadata as Record<string, unknown> | null) ?? null,
    });
  } else {
    allowed.set(policyTag, {
      tag: policyTag,
      sourceType: "POLICY",
      title: "SafeBite Medical & Regulatory Boundaries (FR-11-09)",
      year: null,
      doi: null,
      url: null,
    });
  }

  const matchedMetals = TRACKED_METAL_KEYWORDS.filter((m) => m.pattern.test(message)).map(
    (m) => m.metal
  );
  const targetMetals = matchedMetals.slice(0, 2);
  const targetTags = userHealthTags.length > 0 ? [...userHealthTags, "GENERAL_POPULATION"] : ["GENERAL_POPULATION"];

  if (targetMetals.length > 0) {
    const healthRows = await prisma.healthContextEvidence.findMany({
      where: {
        contaminant: { in: targetMetals },
        tag: { in: targetTags },
      },
      take: 2,
    });
    for (const h of healthRows) {
      const hTag = `[SRC:HEALTH:${h.contaminant}:${h.tag}]`;
      allowed.set(hTag, {
        tag: hTag,
        sourceType: "HEALTH",
        title: `${h.contaminant} (${h.tag}) — ${h.sourceCitation}`,
        year: null,
        doi: null,
        url: null,
      });
      contextLines.push(`For context on ${CONTAMINANT_NAMES[h.contaminant as ContaminantRegistryType]} (${h.tag}): ${h.summary} ${hTag}`);
    }
  }

  const rawAnswer = [
    `I cannot diagnose medical conditions, prescribe treatment or chelation, certify clinical food safety, or recommend diets, supplements, sweating, or detox regimens to remove heavy metals from the body ${policyTag}. SafeBite reports published food-concentration comparisons against regulatory limits, not personal exposure or medical guidance ${policyTag}.`,
    ...contextLines,
    `Please consult a qualified doctor or registered dietitian for personal medical or dietary decisions ${policyTag}.`,
  ].join("\n\n");

  const validated = citationValidatorService.validateAndResolve(rawAnswer, allowed);
  return {
    status: "Refused",
    answer: validated.answer,
    citations: validated.citations,
  };
}

async function resolveProductCandidate(
  explicitProductId: string | undefined,
  message: string
): Promise<string | null> {
  if (explicitProductId?.trim()) {
    try {
      return await productsService.resolveProductId(explicitProductId.trim());
    } catch {
      return null;
    }
  }

  // Check for barcode (8-14 digits) inside message
  const barcodeMatch = message.match(/\b(\d{8,14})\b/);
  if (barcodeMatch) {
    try {
      return await productsService.resolveProductId(barcodeMatch[1]);
    } catch {
      // Continue to productCode matching
    }
  }

  // Check for productCode tokens (e.g., S1, JU19, TEA-001, RSK-01, BBF-S4, MILK-006)
  const codeCandidates = Array.from(
    new Set(message.match(/\b[A-Z]{1,5}(?:-[A-Z0-9]{1,5})*\d+[A-Z0-9-]*\b/gi) ?? [])
  ).slice(0, 4);

  if (codeCandidates.length > 0) {
    const found = await prisma.product.findFirst({
      where: {
        OR: codeCandidates.map((code) => ({
          productCode: { equals: code, mode: "insensitive" },
        })),
      },
      select: { id: true },
    });
    if (found) return found.id;
  }

  return null;
}

async function buildProductContextBlock(
  productId: string,
  allowed: Map<string, ResolvedCitation>
): Promise<string | null> {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: {
      category: { select: { name: true } },
      barcodes: { select: { barcode: true }, orderBy: { barcode: "asc" } },
      researchData: {
        include: {
          source: true,
        },
      },
      analysisResults: {
        where: { ruleVersion: ACTIVE_RULE_VERSION },
        orderBy: { calculatedAt: "desc" },
        take: 1,
      },
    },
  });

  if (!product || product.analysisResults.length === 0) {
    return null;
  }

  const analysis = product.analysisResults[0];
  const codeOrId = product.productCode ?? product.id;
  const prodTag = `[SRC:PRODUCT:${codeOrId}]`;

  allowed.set(prodTag, {
    tag: prodTag,
    sourceType: "PRODUCT",
    title: `${product.name} (${codeOrId})`,
    year: null,
    doi: null,
    url: null,
  });

  const allBarcodes = new Set<string>();
  if (product.barcode) allBarcodes.add(product.barcode);
  for (const b of product.barcodes) allBarcodes.add(b.barcode);
  const bcArr = Array.from(allBarcodes);
  const barcodeSummary =
    bcArr.length > 0
      ? `${bcArr.slice(0, 5).join(", ")}${bcArr.length > 5 ? ` (+${bcArr.length - 5} more)` : ""}`
      : "None";

  const breakdown = Array.isArray(analysis.clrBreakdown)
    ? (analysis.clrBreakdown as Array<Record<string, any>>)
    : [];

  const sourceMap = new Map<string, any>();
  for (const rd of product.researchData) {
    if (rd.source) {
      sourceMap.set(String(rd.source.externalSourceId ?? rd.source.id), rd.source);
    }
  }

  const lines: string[] = [
    `${prodTag} Name: ${product.name} | Brand: ${product.brand} | Category: ${product.category.name} | ` +
      `ProductType: ${product.productType} | PrimaryBarcode: ${product.barcode ?? "None"} | Barcodes: ${barcodeSummary} | ` +
      `RuleVersion: ${analysis.ruleVersion} | Grade: ${analysis.grade ?? "Ungraded (null)"} | ` +
      `GradeEligible: ${analysis.gradeEligible} | OverallStatus: ${analysis.statusText} | ` +
      `ReasonCode: ${analysis.reasonCode ?? "None"} | CCI: ${fmtNum(analysis.cci)} | ` +
      `MaxCLR: ${fmtNum(analysis.maxClr)} (Driver: ${analysis.highestContaminant ?? "None"}) | ` +
      `EligibleMetals: ${analysis.eligibleCount} | TestedMetals: ${analysis.testedCount}`,
  ];

  const referencedStandards = new Map<string, Record<string, any>>();
  const referencedStudyIds = new Set<string>();

  for (const c of breakdown) {
    const metal = c.contaminant as ContaminantRegistryType;
    const name = c.contaminantName ?? CONTAMINANT_NAMES[metal] ?? metal;
    const sym = c.contaminantSymbol ?? CONTAMINANT_SYMBOLS[metal] ?? "";
    const statusText = String(c.statusText ?? "");
    const reasonCode = c.reasonCode ? String(c.reasonCode) : "None";
    const evidenceLevel = c.evidenceLevel ? String(c.evidenceLevel) : "None";
    const unit = c.unit ? String(c.unit) : "";

    let measuredDesc = "Not Tested";
    if (typeof c.measuredConcentration === "number") {
      measuredDesc = `${fmtNum(c.measuredConcentration)} ${unit}`.trim();
    } else if (reasonCode === "BELOW_LOD") {
      measuredDesc = `Below Limit of Detection (BELOW_LOD ${unit})`.trim();
    } else if (reasonCode === "RANGE_VALUE") {
      measuredDesc = `Range-only report (RANGE_VALUE ${unit})`.trim();
    } else if (statusText !== StatusCatalogue.ST_05_NOT_TESTED) {
      measuredDesc = `No standalone numeric value (${unit || "unit unspecified"})`;
    }

    const clrPart = typeof c.clr === "number" ? `CLR=${fmtNum(c.clr)}` : "CLR=N/A";
    let refPart = "Limit=None";

    const selRef = c.selectedReference as Record<string, any> | undefined;
    if (selRef) {
      const extId = String(selRef.externalRecordId ?? selRef.id);
      const stdTag = `[SRC:STANDARD:${extId}]`;
      referencedStandards.set(extId, selRef);
      allowed.set(stdTag, {
        tag: stdTag,
        sourceType: "STANDARD",
        title: `${selRef.authority} ${selRef.standardCode} — ${name}`,
        year: null,
        doi: null,
        url: typeof selRef.sourceUrl === "string" ? selRef.sourceUrl : null,
      });
      refPart = `Limit=${fmtNum(selRef.limitValue)} ${selRef.unit} (${selRef.authority} ${selRef.standardCode}) ${stdTag}`;
    }

    const secWrap = c.secondaryReference as Record<string, any> | undefined;
    const secRef = secWrap?.reference as Record<string, any> | undefined;
    if (secRef) {
      const secId = String(secRef.externalRecordId ?? secRef.id);
      const secTag = `[SRC:STANDARD:${secId}]`;
      referencedStandards.set(secId, secRef);
      allowed.set(secTag, {
        tag: secTag,
        sourceType: "STANDARD",
        title: `${secRef.authority} ${secRef.standardCode} — ${name}`,
        year: null,
        doi: null,
        url: typeof secRef.sourceUrl === "string" ? secRef.sourceUrl : null,
      });
      refPart += ` | SecondaryLimit=${fmtNum(secRef.limitValue)} ${secRef.unit} (${secRef.authority} ${secRef.standardCode}, CLR=${fmtNum(secWrap?.clr)}, ${secWrap?.statusText}) ${secTag}`;
    }

    const studyTags: string[] = [];
    const matchingSources = product.researchData
      .filter((rd) => rd.contaminant === metal && rd.source)
      .map((rd) => String(rd.source.externalSourceId ?? rd.source.id));
    for (const sid of new Set(matchingSources)) {
      referencedStudyIds.add(sid);
      const sTag = `[SRC:STUDY:${sid}]`;
      studyTags.push(sTag);
      const src = sourceMap.get(sid);
      if (src) {
        allowed.set(sTag, {
          tag: sTag,
          sourceType: "STUDY",
          title: src.title,
          year: src.publicationYear ?? null,
          doi: src.doi ?? null,
          url: src.url ?? (src.doi ? `https://doi.org/${src.doi}` : null),
        });
      }
    }

    lines.push(
      `  - ${name} (${sym}/${metal}): Measured=${measuredDesc} | Status=${statusText} | Reason=${reasonCode} | ` +
        `Evidence=${evidenceLevel} | ${clrPart} | ${refPart} | Sources: ${studyTags.join(" ") || "None"}`
    );
  }

  for (const [extId, std] of referencedStandards.entries()) {
    lines.push(
      `[SRC:STANDARD:${extId}] Authority=${std.authority} | Code=${std.standardCode} (${std.version}) | ` +
        `Contaminant=${std.contaminant} | MaxLimit=${fmtNum(std.limitValue)} ${std.unit} (${std.basis})`
    );
  }

  for (const sid of referencedStudyIds) {
    const src = sourceMap.get(sid);
    if (!src) continue;
    const cite = src.doi ? `DOI: ${src.doi}` : `URL: ${src.url}`;
    lines.push(
      `[SRC:STUDY:${sid}] "${src.title}" (${src.publicationYear}) | Authors=${src.authors} | ` +
        `Location=${src.location ?? "Pakistan"} | n=${src.sampleSize ?? "N/A"} | Method=${src.methodology ?? "N/A"} | ${cite}`
    );
  }

  return lines.join("\n");
}

async function retrieveVectorContext(query: string): Promise<VectorHit[]> {
  // 1. Primary semantic retrieval via gemini-embedding-2 + pgvector HNSW
  try {
    const vec = await geminiEmbeddingService.embedQuery(query);
    const vecLiteral = formatPgVector(vec);
    const rows = await prisma.$queryRaw<
      Array<{
        sourceRecordId: string;
        sourceType: string;
        content: string;
        metadata: Prisma.JsonValue;
        similarity: number;
      }>
    >`
      SELECT "sourceRecordId", "sourceType", content, metadata,
             1 - (embedding <=> ${vecLiteral}::vector) AS similarity
      FROM vector_store
      WHERE embedding IS NOT NULL
        AND 1 - (embedding <=> ${vecLiteral}::vector) >= ${SIMILARITY_THRESHOLD}
      ORDER BY embedding <=> ${vecLiteral}::vector ASC
      LIMIT ${MAX_VECTOR_RESULTS}
    `;
    return rows.map((r) => ({
      sourceRecordId: r.sourceRecordId,
      sourceType: r.sourceType,
      content: r.content,
      metadata: (r.metadata as Record<string, unknown> | null) ?? null,
    }));
  } catch (error) {
    logger.warn("pgvector semantic retrieval unavailable, falling back to Postgres keyword search:", error);
  }

  // 2. Deterministic Postgres keyword fallback (exact standard codes, study IDs, or offline test mode)
  const keywords = Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9.\-_ ]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !KEYWORD_STOPWORDS.has(w))
    )
  ).slice(0, 5);

  if (keywords.length === 0) return [];

  const fallbackRows = await prisma.vectorStore.findMany({
    where: {
      OR: keywords.flatMap((kw) => [
        { sourceRecordId: { contains: kw, mode: "insensitive" } },
        { content: { contains: kw, mode: "insensitive" } },
      ]),
    },
    select: { sourceRecordId: true, sourceType: true, content: true, metadata: true },
    take: MAX_VECTOR_RESULTS,
  });

  return fallbackRows.map((r) => ({
    sourceRecordId: r.sourceRecordId,
    sourceType: r.sourceType,
    content: r.content,
    metadata: (r.metadata as Record<string, unknown> | null) ?? null,
  }));
}

export const ragService = {
  async chat(input: ChatRequestInput, userId?: string): Promise<ChatResponsePayload> {
    const pipelineStartedAt = Date.now();
    const message = input.message.trim();
    const userHealthTags = await resolveConsentedHealthTags(userId);

    // 1. Pre-retrieval medical/detox guardrail (FR-11-09)
    if (MEDICAL_REFUSAL_PATTERN.test(message)) {
      return handleMedicalRefusal(message, userHealthTags);
    }

    const allowedCitations = new Map<string, ResolvedCitation>();
    const contextBlocks: string[] = [];

    // 2. Deterministic SQL product context (SRS §3.4.10)
    const resolvedProductId = await resolveProductCandidate(input.productId, message);
    if (resolvedProductId) {
      const productBlock = await buildProductContextBlock(resolvedProductId, allowedCitations);
      if (productBlock) {
        contextBlocks.push(productBlock);
      }
    }

    // 3. Semantic pgvector + keyword fallback retrieval
    // Skip redundant 4-chunk semantic expansion when a full product SQL card already anchors the query
    const vectorHits = resolvedProductId
      ? []
      : await retrieveVectorContext(message);
    for (const hit of vectorHits) {
      const tag = registerVectorCitation(allowedCitations, hit);
      contextBlocks.push(`${tag} ${hit.content}`);
    }

    // 4. Consented user health profile evidence (FR-11-07, NFR-S-01)
    if (userHealthTags.length > 0) {
      const matchedMetals = TRACKED_METAL_KEYWORDS.filter((m) => m.pattern.test(message)).map(
        (m) => m.metal
      );
      const metalsScope = matchedMetals.length > 0 ? matchedMetals : [...CONTAMINANT_REGISTRY];
      const healthRows = await prisma.healthContextEvidence.findMany({
        where: {
          tag: { in: userHealthTags },
          contaminant: { in: metalsScope },
        },
        take: 3,
      });
      for (const h of healthRows) {
        const hTag = `[SRC:HEALTH:${h.contaminant}:${h.tag}]`;
        allowedCitations.set(hTag, {
          tag: hTag,
          sourceType: "HEALTH",
          title: `${h.contaminant} (${h.tag}) — ${h.sourceCitation}`,
          year: null,
          doi: null,
          url: null,
        });
        contextBlocks.push(
          `${hTag} Contaminant=${h.contaminant} | Profile=${h.tag} | Strength=${h.evidenceStrength} | ${h.summary} | Source: ${h.sourceCitation}`
        );
      }
    }

    // 5. Relevance gate (FR-11-06): zero evidence -> ST-13 without calling LLM
    if (contextBlocks.length === 0) {
      return {
        status: StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE,
        answer: `${StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE}. No qualifying SafeBite records matched your query.`,
        citations: [],
      };
    }

    // 6. Generate grounded answer via self-hosted Qwen2.5-3B (or mock)
    const contextPayload = `[SAFEBITE_CONTEXT]\n${contextBlocks.join("\n\n")}\n[/SAFEBITE_CONTEXT]`;
    const historyTurns: ChatMessage[] = (input.history ?? []).slice(-6).map((h) => ({
      role: h.role,
      content: h.content,
    }));

    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...historyTurns,
      { role: "user", content: `${contextPayload}\n\nUser Question: ${message}` },
    ];

    let rawAnswer: string;
    let providerName: LlmProviderName | undefined;
    let degraded = false;
    try {
      // One deadline for the whole request: retrieval time is inside the budget, so a slow
      // vector query cannot stack on top of two provider timeouts.
      const result = await llmProviderService.generateChatCompletion(messages, {
        temperature: 0.1,
        maxTokens: 260,
        deadlineAt: pipelineStartedAt + env.CHAT_DEADLINE_MS,
        ragMs: Date.now() - pipelineStartedAt,
      });
      rawAnswer = result.content;
      if (result.provider !== "mock") {
        providerName = result.provider;
      }
    } catch (error) {
      // Degrade to the deterministic context summary (with its [SRC:...] citations) instead of
      // returning 503: the retrieved evidence is already grounded and citable without the model.
      degraded = true;
      logger.warn("LLM unavailable; serving grounded context summary from retrieved evidence:", error);
      rawAnswer = generateMockCompletion(messages);
    }

    // 7. Deterministic citation verification & stripping (FR-11-08, NFR-A-02)
    const validated = citationValidatorService.validateAndResolve(rawAnswer, allowedCitations);
    const status = validated.answer.includes(StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE)
      ? StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE
      : validated.answer.includes(StatusCatalogue.ST_14_NO_HEALTH_CONTEXT_EVIDENCE)
        ? StatusCatalogue.ST_14_NO_HEALTH_CONTEXT_EVIDENCE
        : "OK";

    return {
      status,
      answer: validated.answer,
      citations: validated.citations,
      ...(degraded ? { degraded: true } : {}),
      ...(providerName ? { provider: providerName } : {}),
    };
  },
};
