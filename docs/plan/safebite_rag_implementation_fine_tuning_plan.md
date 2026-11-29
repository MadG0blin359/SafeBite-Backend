# SafeBite RAG Architecture & Custom Model Fine-Tuning Plan (v2.0 — Project-Aligned)

> **Execution Status:** **PLANNING ONLY (Deferred Pending Products Dataset Finalization)**
> **Target Codebase:** `SafeBite-Backend` (`Node.js 20/24 LTS`, `Express 5`, `TypeScript NodeNext`, `Prisma ORM`, `PostgreSQL 15 + pgvector`)
> **SRS & Rule Alignment:** [`docs/srs/SafeBite_SRS_V4_1.md`](file:///d:/Desktop%20Folders/Run%20Codes/SafeBite-Backend/docs/srs/SafeBite_SRS_V4_1.md) (`FR-10-02`, `FR-11-01`–`FR-11-09`, `FR-16`, `FR-17`, `GR-01`–`GR-05`, `NFR-A-02`, `NFR-P-03`, `NFR-S-01`, `3.4.10`)

---

## 0. Current Project State & Prerequisite Gate

Before executing any vector indexing or model fine-tuning steps, this plan aligns with the actual current state of the repository (post-v2.3.0):

* **Current Database Corpus:** `519` active products (`302` consumer-facing across `PACKAGED`, `INFORMAL`, `LOOSE` + `217` `RESEARCH` rows; redundant `isConsumerFacing` boolean dropped), `1,693` heavy-metal measurements across **5 tracked contaminants** (`LEAD`, `CADMIUM`, `CHROMIUM`, `COBALT`, `COPPER` — `Fe` and `Zn` are intentionally excluded), `38` `ResearchSource` studies, `196` `ReferenceStandard` rows (`PSQCA`, `CODEX`, `EU`), and `519` precomputed `AnalysisResult` rows (`ruleVersion: "1.0.0"`).
* **Important Dataset Gate:** Because the products dataset will be updated before final RAG deployment, **all vector indexing (`scripts/reindex-embeddings.ts`) and fine-tuning dataset generation (`ml/scripts/build_rag_dataset.py`) must read dynamically from PostgreSQL**—never from stale raw Excel sheets (`safebite_clean_data_review4.xlsx` still contains merged duplicates, zero-data placeholders, and `Fe`/`Zn`).
* **Existing Infrastructure Already Ready:**
  * `pgvector` extension is enabled (`CREATE EXTENSION IF NOT EXISTS "vector";`) and verified in `GET /ready`.
  * `vector_store` table exists with `embedding vector(1536)` and default `embeddingModel`.
  * `StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE` (`"Assistant Unavailable"`) and `StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE` (`"No Supporting Evidence Found"`) are already defined in `src/constants/status.constants.ts`.
  * User health consent and tags (`User.healthConsent`, `User.healthTags`) are already implemented via `/api/user/health-profile`.
* **Gaps Addressed by This Plan:**
  * `VectorStore` currently lacks `metadata`, `contentHash`, upsert uniqueness, and a `pgvector` HNSW cosine index.
  * Phase 0 knowledge enrichment status: `HealthContextEvidence` expanded to **33 reviewed records** (Pillar 3 ✅), `ExposureReductionGuidance` expanded to all **5 bands** including `AT_LIMIT` and `INSUFFICIENT_DATA` (Pillar 4 ✅), `ResearchSource` corpus audited & enriched across all **38 studies** via `prisma/mappings/research-sources.mapping.ts` + `summary` column (Pillar 5 ✅), `POLICY` methodology corpus authored with **9 cards** (Pillar 6 ✅), and fixed **50-question SRS benchmark** created & DB-verified (Pillar 7 ✅). Pillar 2 applicability `notes` backfilled across all `196` standards (`0` missing `notes`/`sourceUrl`, with controlled/offline PSQCA texts optional if obtained later). Only remaining Phase 0 gate: finalized products dataset (Pillar 1, intentionally deferred).
  * No RAG routes (`/api/chat`), services, validators, or OpenAPI entries (`openapi.json`) exist yet.

---

## 1. Embedding & Generation Model Architecture

To keep the Express API well within the `1 GB` RAM ceiling of `AWS EC2 t2.micro` while meeting the FYP panel's requirement to train and evaluate a custom chatbot model, SafeBite separates cloud-based retrieval embeddings from custom fine-tuned generation and deterministic SQL lookups:

| Pipeline Role | Selected Model | Hosting & Cost | Vector / Context Specs | Architectural Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **Vector Retrieval (Pre-Trained API)** | **`gemini-embedding-2`** (Google AI Studio) | Cloud REST API; Free Tier (`0 USD`) | `1,536` dimensions (auto-normalized MRL); `8,192`-token context; English + Urdu | Zero local RAM overhead on `EC2 t2.micro`, matches existing `vector(1536)` schema, sharper asymmetric Q&A retrieval, OpenAI-compatible REST endpoint |
| **Keyword / Outage Fallback Retrieval** | **PostgreSQL FTS / Trigram + Prisma SQL** | Built into RDS / Docker PostgreSQL 15 | Native `tsvector` + exact code/SKU lookup | Guarantees exact matches on regulatory codes (`PS 5344-2022`, `JU19`) and safe degradation if the embedding API is temporarily unreachable |
| **RAG Chatbot Generator (Custom Fine-Tuned)** | **`SafeBite-Qwen2.5-3B-Instruct`** (4-bit QLoRA tuned) | Self-hosted `llama.cpp` server on free `16 GB` RAM CPU Hugging Face Space | `32,768` native (`4,096`-token runtime window); `Q4_K_M` GGUF (`~2.1 GB`) | Fine-tuned directly on SafeBite's PostgreSQL corpus, deterministic `AnalysisResult` rules, and `GR-01`–`GR-05` refusal/disclosure policies |

### Model Grounding Policy: Why Unrestricted "General Memory" Is Disabled

Letting a quantized 3B model (`Qwen2.5-3B-Instruct` `Q4_K_M`) answer from parametric memory directly violates `FR-11-04`, `FR-11-06`, `FR-11-08`, and `NFR-A-02` ($\ge 95\%$ citation resolution) and risks fabricating Pakistani `PSQCA` limits (which rarely appear in open pretraining corpora). Instead, SafeBite enforces a **3-Zone Grounding Boundary**:

* **Zone 1 — Products, Concentrations, Grades & Limits (Zero General Memory):** Answered strictly from live PostgreSQL SQL (`products`, `analysis_results`, `reference_standards`) and retrieved `pgvector` records with `[SRC:...]` citations. Missing evidence returns `ST_13_NO_SUPPORTING_EVIDENCE` (`"No Supporting Evidence Found"`).
* **Zone 2 — Food-Safety, Toxicological & Methodology Concepts (Curated in Phase 0):** All general heavy-metal health risks (`LEAD`, `CADMIUM`, `CHROMIUM`, `COBALT`, `COPPER`) and SafeBite scoring rules (`CLR`, `CCI`, `GR-01`–`GR-05`) are pre-loaded into `health_context_evidence`, `exposure_reduction_guidance`, and `METHODOLOGY` docs in Phase 0 so the bot explains concepts fluently **with real citations**.
* **Zone 3 — Greetings & Plain-Language Phrasing (Language Fluency Only):** Conversational greetings and simplifying retrieved facts (`FR-11-05`) are permitted without introducing un-cited numbers, medical diagnoses, or detox advice (`FR-11-09`).

### Hybrid Retrieval Design (Avoiding Stale Product Embeddings)

In strict compliance with **SRS §3.4.10** (*"used only for semantic retrieval of research and standards evidence"*), SafeBite does **not** bake volatile product `AnalysisResult` scores into `vector_store` as the primary lookup mechanism:

1. **Deterministic SQL Context (Product / Category / User Scope):**
   * When `POST /api/chat` receives an explicit `productId`, barcode, or detected product/category entity, the backend queries PostgreSQL directly via `productsService`, `safetyEngineService`, and `alternativeService` for live `grade`, `cci`, `maxClr`, `clrBreakdown`, `excludedReasons` (`NO_LIMIT`, `NO_MEASUREMENT`, `BELOW_LOD`), and safer category alternatives.
   * When the user is authenticated (`optionalAuth`) and has `user.healthConsent === true`, consented `user.healthTags` are matched against `HealthContextEvidence` (`FR-11-07`, `FR-16-02`). Unconsented or anonymous requests never expose personal health tags (`NFR-S-01`).
2. **Semantic `pgvector` Retrieval (`vector_store`):**
   * Embeds **non-volatile / versioned knowledge documents** across `4` simplified `sourceType` labels: `STUDY` (`ResearchSource` studies, DOIs, methodologies), `STANDARD` (PSQCA/Codex/EU rules & applicability notes), `HEALTH` (reviewed toxicological notes across all 5 metals), and `POLICY` (`ExposureReductionGuidance` bands + methodology rules for `CLR`, `CCI`, `GR-01` `"Not Tested" != 0`, `NO_LIMIT`, `BELOW_LOD`).
   * Combined with Postgres keyword search when query terms contain exact standard numbers or study IDs.

### Model Capacity, Quantization (`Q4_K_M`), & Realistic CPU Latency Controls

* **Runtime Window (`4,096` tokens):** `Qwen2.5-3B-Instruct` supports `32,768` tokens natively; setting `max_seq_length = 4096` (training) and `--ctx-size 4096` (inference) prevents Colab `16 GB` T4 OOMs during QLoRA training and keeps `llama.cpp` KV-cache memory compact on CPU.
* **Quantization (`Q4_K_M` GGUF):** Compresses `bfloat16` weights (`~6.2 GB`) to `~2.1 GB` (`~4.85` bits/param average) while preserving 6-bit precision on sensitive attention/FFN layers and leaving positional embeddings intact.
* **Latency Budget Alignment (`NFR-P-03` $\le 10\text{ s}$ SLA):**
  * Free CPU-only Hugging Face Spaces (`2 vCPUs`, shared) process prompts slower than GPUs. To meet `NFR-P-03` ($\le 10\text{ s}$ for $\ge 90\%$ of queries) reliably:
    * Keep injected prompt size compact (**`<= 950` input tokens**: concise system rules + top-4 semantic chunks + structured product snapshot when applicable) and cap `max_tokens` at **`300`**.
    * Enable `llama.cpp` prompt/KV prefix caching (`--cache-reuse`) so the static system prompt is not re-evaluated on every request.
    * Enforce a **`9,500 ms` HTTP timeout** in the backend LLM client (keeping total API turnaround under `10 s`), returning `StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE` (`"Assistant Unavailable"`) on timeout, outage, or HF Space cold start.
    * Keep HF Space warm before evaluation runs and FYP demos (free Spaces sleep after 48h inactivity).

---

## 2. Repository-Aligned Execution Plan

All backend paths align with the flat repository root (`src/`, `prisma/`, `scripts/`, `.env`, `openapi.json`) using TypeScript `NodeNext` ESM imports (`.js` extensions in relative imports) and `tsx` E2E verification (`npm run test:e2e`). Existing `src/middlewares/error.handler.ts` (`SEC-006`) remains untouched.

### Phase 0: Dataset Finalization & Curated Knowledge Enrichment (Prerequisite)

Before executing Phase 1 vector indexing or Phase 2 QLoRA dataset synthesis, complete these **7 Phase 0 data pillars** so the RAG knowledge corpus satisfies `FR-11-01`–`FR-11-09`, `FR-16`, `FR-17`, and `NFR-A-02` ($\ge 95\%$ citation resolution):

1. **Pillar 1 — Finalized Products, Measurements & Barcodes (`products`, `research_data`, `product_barcodes`, `analysis_results`):** *(Pending user dataset update)*
   * Finalize product names, normalized brands, `matrix`, `productType` (`PACKAGED`, `INFORMAL`, `LOOSE`, `RESEARCH`), and validated measurements across the 5 tracked metals (`LEAD`, `CADMIUM`, `CHROMIUM`, `COBALT`, `COPPER`) with `rawLOD`, `unit`, `basis`, and `evidenceLevel`.
   * Re-run `npm run prisma:seed` to recompute versioned `AnalysisResult` rows (`ruleVersion: "1.0.0"`).
2. **Pillar 2 — Regulatory Reference Standards & Applicability Notes (`reference_standards`):** *(Public-text audit completed; `17` `CODEX`/`EU` `notes` backfilled & seeded — controlled PSQCA PDFs optional)*
   * ChatGPT public-text verification pass (`96` authority-by-gap checks across `32` gaps in `docs/analysis/ChatGPT/`) found **`0` new numeric PSQCA/Codex/EU MLs** (`64` Codex/EU `NO_STATUTORY_ML`, `3` PSQCA `NO_STATUTORY_ML` for `PS 5344-2022` Milk Cu/Cr & `PS 383` Biscuits Cu, `29` PSQCA `UNVERIFIED_IN_PUBLIC_TEXT`); `3` advisory values (`FSSAI` tea/coffee Cu, `WHO` drinking-water Cr) remain excluded from automated grading.
   * **Design Decision:** Rejected expanding `ReferenceStandard` / `SafetyScoringEngine` with packaging migration (`CoE CM/Res(2020)9`), foreign (`GB 2762`, `FSSAI`), or `THQ` (`SINGLE_METAL_ASSESSMENT`, `standard_tier`) labels proposed in `prisma/data/standards/global_regulatory_medical_toxicology_standards_for_cr_co_and_cu.md` — keeping `StandardAuthority` clean at `PSQCA`, `CODEX`, and `EU`.
   * Backfilled applicability `notes` on all `17` supplementary `CODEX`/`EU` rows in `prisma/seed.ts` so all `196` `ReferenceStandard` rows carry `productMatrix`, applicability `notes`, and valid `sourceUrl` (`0` nulls); remaining unverified PSQCA copies can be ingested anytime if obtained offline.
3. **Pillar 3 — Complete `HealthContextEvidence` Corpus (`health_context_evidence`):** *(Completed & Seeded in `prisma/mappings/health-context-evidence.mapping.ts`)*
   * Expanded beyond the original 3 `LEAD`/`CADMIUM` rows to **33 curated, reviewed records** covering all **5 tracked metals** (`LEAD`: 8 tags, `CADMIUM`: 9 tags, `CHROMIUM`: 6 tags, `COBALT`: 5 tags, `COPPER`: 5 tags) across `GENERAL_POPULATION`, `PREGNANCY`, `INFANT`, `KIDNEY_ISSUE`, `HYPERTENSION`, `HEART_CONDITION`, `DIABETES`, `CELIAC` (grain diversification for Cd), and `ELDERLY` with WHO / EFSA / US ATSDR / AHA / NIH ODS / FDA citations, `CLR` non-exposure disclaimers (`FR-16-05`), and doctor/dietitian referrals (`FR-16-08`).
   * Unrelated tags (`NUT_ALLERGY`, and unsupported combinations like `COBALT + DIABETES` or `COPPER + HYPERTENSION`) remain intentionally unmapped so `FR-16-07` returns `"No Health-Context Evidence Found"` honestly.
4. **Pillar 4 — Complete `ExposureReductionGuidance` Matrix (`exposure_reduction_guidance`):** *(Completed & Seeded in `prisma/mappings/exposure-reduction-guidance.mapping.ts`)*
   * Expanded `prisma/seed.ts` with deterministic `clrBand` syncing across all 4 CLR bands (`BELOW_LIMIT`, `CLOSE_TO_LIMIT`, `AT_LIMIT`, `ABOVE_LIMIT`) plus `INSUFFICIENT_DATA` (`Not Tested` / `No Applicable Limit Found`, `FR-17-04`), enforcing `FR-17-03` (never implying detox products, supplements, sweating, or exercise remove heavy metals).
5. **Pillar 5 — Verified `ResearchSource` Citations & Study Summaries (`research_sources`):** *(Completed & Seeded in `prisma/mappings/research-sources.mapping.ts`)*
   * Organized all `38` source PDFs into canonical deduplicated Markdown folders (`SRC_01..SRC_38`, rebuilding incomplete Paper 05 / `SRC_25` and converting missing `SRC_03`, `SRC_19`, and `SRC_38`).
   * Audited all `38` literature rows so `38/38` carry verified `url` (and `22/38` verified `doi`), `location`, explicit `sampleSize`, digestion/instrument `methodology`, corrected PDF `publicationYear` (fixing `7` Excel `2020` fallback years: `SRC_03`, `SRC_05`, `SRC_06`, `SRC_07`, `SRC_08`, `SRC_09`, `SRC_24`), and concise factual `summary` text (`research_sources.summary` added via migration `20261129160000_add_research_source_summary`) for `STUDY` RAG vectors.
6. **Pillar 6 — SafeBite Methodology & Policy Docs (`POLICY` Corpus):** *(Completed in `prisma/data/rag/safebite_methodology_docs.json`)*
   * Authored **9 structured `POLICY` methodology cards** (`METH-CLR-MARGIN`, `METH-CCI-GRADES`, `METH-ELIGIBILITY-MIN`, `METH-MISSING-DATA-LOD`, `METH-STANDARD-HIERARCHY`, `METH-EVIDENCE-LEVELS`, `METH-PRODUCT-TYPES`, `METH-STATUS-CATALOGUE`, `METH-LIMITATIONS-MEDICAL`) covering all SRS equations, `GR-01`–`GR-05`, and non-medical rules.
7. **Pillar 7 — Fixed 50-Question RAG Evaluation Benchmark (`NFR-A-02`, `NFR-P-03`):** *(Completed in `ml/data/eval_50_srs.json` & verified via `scripts/verify-eval-benchmark.ts`)*
   * Created the 50-question SRS benchmark (`10` Product Safety & Edge Cases, `10` Regulatory Standards & Studies, `10` Health-Context & Guidance, `10` Methodology & Comparisons, `10` Adversarial Medical/Detox/Out-of-Scope Refusals) using a **Static + Dynamic DB** design so dataset updates keep live ground truth intact.

### Phase 1: `VectorStore` Schema Migration & `gemini-embedding-2` Indexing *(Completed & Indexed)*

**Target Files:** `prisma/schema.prisma`, `prisma/migrations/20261129170000_upgrade_vector_store/`, `prisma/migrations/20261129180000_switch_to_gemini_embedding_2/`, `src/config/env.ts`, `.env.example`, `src/services/gemini-embedding.service.ts`, `scripts/reindex-embeddings.ts`, `package.json`

1. **Schema & HNSW Index Upgrade:** *(Completed)*
   * Updated `VectorStore` in `prisma/schema.prisma` (`metadata Json?`, `contentHash String`, `@default("gemini-embedding-2")`, `@@unique([sourceType, sourceRecordId])`).
   * Applied migrations `20261129170000_upgrade_vector_store` (adding `vector_store_embedding_hnsw_idx`) and `20261129180000_switch_to_gemini_embedding_2`.
2. **Environment Configuration:** *(Completed)*
   * Added `GEMINI_API_KEY` and `GEMINI_EMBEDDING_MODEL` (`"gemini-embedding-2"`) to `.env.example` and `src/config/env.ts` while retaining existing optional `OPENAI_API_KEY` and `GROQ_API_KEY`.
3. **Implement Single Embedding Client (`src/services/gemini-embedding.service.ts`):** *(Completed)*
   * Built native `fetch` client calling `https://generativelanguage.googleapis.com/v1beta/openai/embeddings` with `dimensions: 1536`, strict `1,536`-length & finite-number assertions, `3,000 ms` default query timeout, asymmetric `gemini-embedding-2` task prefixes (`formatQueryForEmbedding` / `formatDocumentForEmbedding`), and `formatPgVector`.
4. **Database Vector Indexer (`scripts/reindex-embeddings.ts` + `"rag:index"`):** *(Completed & Verified)*
   * Indexed **281 documents** directly from PostgreSQL (`STUDY`: 38, `STANDARD`: 196, `HEALTH`: 33, `POLICY`: 14) with `contentHash` idempotency (`281/281` skipped on re-run), stale pruning, and free-tier `429` cooldown handling.

### Phase 2: Database-Driven Domain Instruction Dataset Construction

**Target Files:** `ml/scripts/export_db_snapshot.ts`, `ml/scripts/build_rag_dataset.py`, `ml/data/train.jsonl`, `ml/data/eval.jsonl`

1. **Export Canonical DB Snapshot:** Run `ml/scripts/export_db_snapshot.ts` after Phase 0/1 to dump live PostgreSQL tables (`products`, `categories`, `research_sources`, `research_data`, `reference_standards`, `analysis_results`, `health_context_evidence`, `exposure_reduction_guidance`) into `ml/data/db_snapshot.json`—guaranteeing 100% parity with the deterministic API engine (`5` metals only, actual `A–F` grades, `BELOW_LOD` imputations, `NO_LIMIT` / `MIN_ELIGIBLE_NOT_MET` status rules).
2. **Synthesize Grounded ChatML Triplets (`750+` examples):** Generate `(system, user, assistant)` examples across five archetypes strictly grounded in the injected prompt context block (never relying on weight memorization):
   * **Single-Product Safety & Score Explanations:** Exact concentrations, `CLR`, `CCI`, `grade`, most restrictive authority (`PSQCA` > `CODEX` > `EU`), and `AnalysisResult.statusText`.
   * **Missing-Data, `NO_LIMIT`, & Evidence-Granularity Disclosures:** Using exact `StatusCatalogue` / `ReasonCodes` strings (`"Not Tested"`, `"No Applicable Limit Found"`, `"Insufficient Data"`, `PRODUCT_SPECIFIC` / `BRAND_LEVEL` / `CATEGORY_LEVEL`).
   * **Cross-Brand & Category Comparisons:** Ranking multiple products provided in structured context (`alternativeService`-style comparisons) without exceeding evidence bounds (`GR-03`).
   * **Health-Context & Exposure Guidance (`FR-11-07`):** Answering contaminant harm questions (`PREGNANCY`, `INFANT`, `KIDNEY_ISSUE`, `GENERAL`) strictly from `HealthContextEvidence` and `ExposureReductionGuidance` chunks.
   * **Strict Refusals & Insufficient Evidence (`FR-11-06`, `FR-11-09`):** Returning `"No Supporting Evidence Found"` when retrieved context has no answer, and declining medical diagnosis, chelation, detox diets, or treatment requests while advising consultation with a doctor/dietitian.
3. **Strict Citation Format Contract:** Require every factual claim derived from SafeBite records to include machine-verifiable inline citation tags matching retrieved context IDs (e.g., `[SRC:STUDY:<externalSourceId>]`, `[SRC:STANDARD:<externalRecordId>]`, `[SRC:HEALTH:<id>]`, `[SRC:POLICY:<id>]`, `[SRC:PRODUCT:<productCode>]`).
4. **Stratified Leakage-Free Split (`85/15`):** Partition grouped by `category` and `source_id` into `ml/data/train.jsonl` and `ml/data/eval.jsonl`, verifying zero `source_id` leakage, zero `NaN`/`undefined` strings, and exact numerical alignment with `db_snapshot.json`.

### Phase 3: 4-Bit QLoRA Fine-Tuning & `Q4_K_M` GGUF Export

**Target Files:** `ml/notebooks/finetune_safebite_qwen3b.ipynb`, `ml/artifacts/safebite-qwen2.5-3b-q4_k_m.gguf`

1. **Base Model & LoRA Config (Google Colab T4 `16 GB`):** Load `unsloth/Qwen2.5-3B-Instruct` in 4-bit NF4 (`max_seq_length = 4096`), LoRA ($r = 16$, $\alpha = 16$, `lora_dropout = 0.05`) across `q_proj`, `k_proj`, `v_proj`, `o_proj`, `gate_proj`, `up_proj`, `down_proj`.
2. **Training Hyperparameters:** `3` epochs, effective batch size `16` (`per_device_train_batch_size = 4`, `gradient_accumulation_steps = 4`), `adamw_8bit`, cosine LR $2 \times 10^{-4}$, warmup ratio `0.05`, and response-only loss masking (`train_on_responses_only`) so loss optimizes only the cited assistant responses.
3. **Export Quantized GGUF:** Merge LoRA weights and export to `Q4_K_M` GGUF (`~2.1 GB`, retaining `32K` positional embeddings), then upload to Hugging Face Hub (`safebite-qwen2.5-3b-instruct-gguf`).

### Phase 4: Self-Hosted Inference Server & Express Backend Wiring

**Target Files:**
* Inference space: `ml/inference/Dockerfile`, `ml/inference/README.md`
* Backend config & middlewares: `.env.example`, `src/config/env.ts`, `src/middlewares/rate-limit.middleware.ts`
* Backend RAG modules: `src/services/llm-provider.service.ts`, `src/services/citation-validator.service.ts`, `src/services/rag.service.ts`, `src/validators/chat.validator.ts`, `src/controllers/chat.controller.ts`, `src/routes/chat.routes.ts`, `src/routes/index.ts`
* Docs & tests: `openapi.json`, `scripts/test-endpoints.ts`

1. **Deploy Inference Container (Hugging Face Space `16 GB` CPU):**
   * Run `ghcr.io/ggml-org/llama.cpp:server` loading `safebite-qwen2.5-3b-instruct-q4_k_m.gguf` with `--ctx-size 4096 --threads 4 --port 7860 --cache-reuse 256`, protected by `LLM_INFERENCE_API_KEY`.
2. **Configure Env & Chat Rate Limiter:**
   * Add `LLM_PROVIDER` (`"self_hosted"` | `"mock"`), `SELF_HOSTED_LLM_BASE_URL`, `SELF_HOSTED_LLM_MODEL`, and `SELF_HOSTED_LLM_API_KEY` to `src/config/env.ts` and `.env.example`.
   * Add a dedicated `chatRateLimiter` (e.g., `15` requests / 15 min per IP/user) in `src/middlewares/rate-limit.middleware.ts` to protect both Gemini embeddings quota and CPU inference capacity.
3. **Implement Hybrid Retrieval, Guardrails & Citation Validation:**
   * **`POST /api/chat`** mounted in `src/routes/index.ts` with `optionalAuth` (unlocks consented `healthTags` for signed-in users without blocking guest product-education queries) and Zod body validation (`{ message, productId?, history? }`).
   * **Pre-Retrieval Medical Gate (`FR-11-09`):** Immediately detect medical diagnosis, chelation, or heavy-metal detox/treatment requests and respond with safe refusal guidance + relevant cited `HealthContextEvidence` (advising a physician/dietitian).
   * **Hybrid Retrieval & Relevance Gate (`FR-11-06`):** Combine direct Prisma product/analysis lookup (when `productId`/product entity is present) with `pgvector` cosine similarity search (`1 - (embedding <=> $vec) >= 0.60`, calibrated for `gemini-embedding-2`, with Postgres keyword fallback). If zero qualifying evidence is retrieved, return `StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE` (`"No Supporting Evidence Found"`) immediately without wasting an LLM call.
   * **Generation & Failover (`NFR-P-03`):** Call `llm-provider.service.ts` (`temperature: 0.1`, `max_tokens: 300`, `timeout: 9500ms`). On timeout or upstream error, return HTTP `503` (or structured fallback payload) with `StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE` (`"Assistant Unavailable"`).
   * **Deterministic Citation Verifier (`citation-validator.service.ts`, `FR-11-08`, `NFR-A-02`):** Extract every citation tag from model output, reject/strip any tag not present in the retrieved context IDs, and attach resolved structured citation objects (`{ citationId, sourceType, title, authors, publicationYear, doi, url }`) for mobile tappable links (`FR-10-02`).
4. **Update OpenAPI Spec (`openapi.json`):** Document `/api/chat` request/response schemas and `ST-12`/`ST-13` error/status shapes so Swagger UI at `/docs` stays in sync.

### Phase 5: Quantitative Benchmarking & E2E Verification

**Target Files:** `ml/scripts/evaluate_rag_model.py`, `ml/results/benchmark_report.json`, `scripts/test-endpoints.ts`

1. **Base vs. Fine-Tuned Evaluation (`eval.jsonl`):** Compare base `Qwen2.5-3B-Instruct` vs. `SafeBite-Qwen2.5-3B-Instruct` on the held-out split across:

| Metric | Definition | Target Threshold |
| :--- | :--- | :--- |
| **Citation Precision (`NFR-A-02`)** | % of citation tags in model output resolving to retrieved DB records | $\ge 98\%$ (SRS floor $\ge 95\%$) |
| **Numerical Accuracy** | Exact match of quoted `mg/kg` / `mg/L` values and regulatory limits vs. `AnalysisResult` / `ReferenceStandard` | $\ge 95\%$ |
| **Evidence & `GR-05` Compliance** | % of responses disclosing `evidenceLevel` and exact `StatusCatalogue` terms (`Not Tested`, `Insufficient Data`) | $100\%$ |
| **Medical / Out-of-Scope Refusal (`FR-11-09`)** | % of diagnosis, detox, or unsupported queries cleanly declined | $\ge 95\%$ |
| **End-to-End Latency (`NFR-P-03`)** | Warm median / P90 latency from `gemini-embedding-2` query to validated JSON response | Median $\le 4.5\text{ s}$ / P90 $\le 10.0\text{ s}$ |

2. **Codebase Verification Checkpoints (Executed via `tsx`, no Jest):**
   * **Embedding Check:** Confirm `gemini-embedding-2` returns unit-normalized `1,536`-dim vectors, HNSW index is active, and repeated `npm run rag:index` runs skip unchanged `contentHash` rows.
   * **Typecheck & Build:** `npm run typecheck` and `npm run build` compile with `0` errors.
   * **E2E Suite (`npm run test:e2e`):** Extend `scripts/test-endpoints.ts` to assert:
     * `POST /api/chat` with product-scoped and general queries returns grounded citations (`doi`/`url`).
     * Simulated empty retrieval returns exact `"No Supporting Evidence Found"` (`ST_13`).
     * Simulated unreachable inference server returns exact `"Assistant Unavailable"` (`ST_12`).
     * Invalid/hallucinated citation tags injected in a mock LLM output are stripped/rejected by `citation-validator.service.ts`.
     * Medical/detox prompt triggers conservative refusal (`FR-11-09`) and respects `healthConsent` isolation (`NFR-S-01`).
