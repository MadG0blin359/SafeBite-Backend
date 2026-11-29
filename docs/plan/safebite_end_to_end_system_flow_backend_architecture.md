# SafeBite End-to-End System Flow & Backend Architecture

> **Architectural Reference Notice:** This document serves as a **reference blueprint** for Google Antigravity to guide backend implementation and system integration. Exact file paths, route URLs, service class names, and internal data structures **can differ** as needed during development, provided the core architectural invariants (deterministic regulatory scoring, `4,096`-token context budgeting, and citation verification) are preserved.

---

## 1. End-to-End System Architecture

SafeBite follows a decoupled client–server and hybrid AI architecture in which the **Node.js + Express + TypeScript** backend orchestrates input validation, cascading relational lookups, deterministic regulatory scoring, vector retrieval via **PostgreSQL 15 + `pgvector`**, sliding-window conversation memory, and citation-verified inference against the fine-tuned **`SafeBite-Qwen2.5-3B-Instruct`** generator.

```text
+-----------------------------------------------------------------------------------+
|                        CLIENT LAYER (React Native + Expo)                         |
|  - Barcode Scanner (EAN-13 / UPC-A)    - AI Food Safety Chatbot UI                |
|  - Manual / Semantic Search            - 7-Day TTL Offline Cache (AsyncStorage)   |
|  - Scan History, Watchlist & i18n      - Research Evidence & Citation Viewer      |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS (REST / JSON)
                                          v
+-----------------------------------------------------------------------------------+
|                   EDGE & APPLICATION LAYER (AWS EC2 t2.micro)                     |
|  [ Nginx Reverse Proxy ] -> SSL/TLS Termination, Rate Limiting, Security Headers  |
|             |                                                                     |
|             v                                                                     |
|  [ PM2 Process Manager ] -> Node.js + Express + TypeScript Backend                |
|    |-- 1. Request Validation & GS1 Barcode Checksum Normalizer                    |
|    |-- 2. Cascading Product & Evidence Resolver (Product -> Brand -> Category)    |
|    |-- 3. Deterministic Safety Scoring Engine (Weighted Pb, Cd, Cr, Co, Cu -> A-F)|
|    |-- 4. Safer Alternative Ranker & Attribution Assembler                        |
|    |-- 5. Multi-Turn Chat Memory Manager (Sliding Window + Pronoun Resolution)    |
|    |-- 6. RAG Orchestrator & LLM Provider Abstraction Layer                       |
|    +-- 7. Stage 6 Deterministic Citation Validator & Template Fallback            |
+------------------+-----------------------------------+----------------------------+
                   | Prisma ORM / SQL                  | HTTPS (OpenAI-Compatible)
                   v                                   +-------------+--------------+
+--------------------------------------------------+                 |
|     DATA & VECTOR LAYER (AWS RDS PostgreSQL)     |                 v
|  - Product Catalog (Brands, SKUs, Barcodes)      |   +----------------------------+
|  - Research Records (262+ / 549 Products,        |   | Google AI Studio API       |
|    2,361 Metal Measurements, 38 Studies)         |   | (gemini-embedding-001)     |
|  - Regulatory Matrix (PSQCA, EU 2023/915, Codex) |   | 1,536-dim Query Vectors    |
|  - pgvector HNSW Index (vector(1536), <=>)       |   +----------------------------+
|  - User Profiles, Watchlists & Chat Turns        |                 |
+--------------------------------------------------+                 v
                                                       +----------------------------+
                                                       | Hugging Face Space (16 GB) |
                                                       | llama-server (llama.cpp)   |
                                                       | SafeBite-Qwen2.5-3B-Instruct|
                                                       | Q4_K_M GGUF (~2.1 GB)      |
                                                       | --ctx-size 4096            |
                                                       | --cache-reuse 256          |
                                                       +----------------------------+
```

---

## 2. Backend Processing Flows

### Flow A: Offline Data Seeding & Vector Indexing (Pre-Runtime)

Before serving mobile traffic, the backend seeding pipeline populates PostgreSQL and builds the vector search index:

1. **Relational Ingestion:** Prisma migrations initialize tables for `products`, `barcodes`, `measurements`, `regulatory_standards`, `sources`, `users`, and `chat_messages`. Seed scripts ingest the cleaned datasets (`Product_Barcode_Master`, `Detailed_Matched_Barcodes`, `Products_Wide`, and `sources`).
2. **Document Serialization:** Each product profile and peer-reviewed study abstract is serialized into a structured text chunk containing brand aliases, category, sampling location, heavy-metal concentrations, and regulatory notes.
3. **Batch Vectorization:** The seeding script sends each serialized chunk to Google AI Studio's `gemini-embedding-001` endpoint (`1,536` dimensions) and writes the resulting vectors into PostgreSQL `pgvector` columns.
4. **HNSW Index Construction:** PostgreSQL builds an HNSW index using `vector_cosine_ops` so runtime queries execute fast approximate nearest-neighbor search via the cosine distance operator (`<=>`).

---

### Flow B: Barcode Scan & Product Safety Analysis (Reference Route: `GET /api/products/barcode/:code`)

When a consumer scans a packaged product in the mobile app, the backend executes six deterministic steps:

1. **Barcode Normalization & GS1 Validation:**
   * Strips whitespace and non-numeric characters, restoring stripped leading zeros for 11-digit UPC-A strings (e.g., `72830440042` $\rightarrow$ `072830440042`).
   * Validates the GS1 Modulo-10 check digit before querying the database.
2. **Cascading Evidence Resolution:**
   * **Tier 1 (`product_level`):** Queries `barcodes` $\rightarrow$ `products` for an exact SKU match.
   * **Tier 2 (`brand_level`):** If the exact flavor or pack-size barcode is unmapped, uses the GS1 company prefix or brand identifier to retrieve brand-level test records.
   * **Tier 3 (`category_level`):** If no brand test exists, falls back to category-wide contamination baselines (e.g., *Juices*, *Sauces*, *Chocolates*).
3. **Unverified Barcode Semantic Fallback:**
   * If a barcode returns zero matches in `barcodes`, any user-supplied product text or OCR label is routed to **Flow C (Semantic Product Search)** instead of returning a hard failure.
4. **Deterministic Safety Scoring Engine:**
   * Retrieves the applicable threshold for each measured heavy metal ($\text{Pb}, \text{Cd}, \text{Cr}, \text{Co}, \text{Cu}$) across **PSQCA**, **EU Regulation 2023/915**, and **Codex Alimentarius (`CXS 193-1995`)**, selecting the **most restrictive legal limit** for that food category.
   * Computes hazard ratios ($R_i = C_{\text{measured}, i} / C_{\text{limit}, i}$) and applies SafeBite's fixed risk weights:
     $$\text{Weighted Risk Index} = 0.30\,R_{\text{Pb}} + 0.30\,R_{\text{Cd}} + 0.15\,R_{\text{Cr}} + 0.15\,R_{\text{Co}} + 0.10\,R_{\text{Cu}}$$
   * Marks unmeasured elements explicitly as `"Not Tested"` (renormalizing weights across tested metals without fabricating values) and maps the final score to a standardized **`A` through `F` safety grade**.
5. **Safer Alternative Recommendation Query:**
   * Queries products within the identical food category whose deterministic safety scores outperform the scanned item, returning top lower-contamination alternatives.
6. **Evidence Attribution & Caching Payload:**
   * Joins the `sources` table to attach full academic metadata (paper title, authors, publication year, journal, DOI/URL, sampling city/region, sample size $n$, and analytical methodology such as ICP-OES or AAS).
   * Returns the complete JSON response to the mobile app, where it is cached in local `AsyncStorage` with a **7-day TTL** for offline access.

---

### Flow C: Manual & Semantic Product Search (Reference Route: `GET /api/products/search?q=...`)

For manual text searches or non-barcoded commodities (such as open-market bulk items, loose honey, barrel pickles, and regional sweets):

1. **Hybrid Query Execution:** Runs a normalized SQL trigram/substring lookup alongside a `gemini-embedding-001` vector similarity query (`ORDER BY embedding <=> $1 LIMIT 10`).
2. **Result Fusion & Scoring:** Merges exact lexical hits with top semantic neighbors, passes each candidate through the **Deterministic Safety Scoring Engine**, and labels every item with its exact evidence granularity (`product_level`, `brand_level`, or `category_level`).

---

### Flow D: Multi-Turn RAG Food Safety Chatbot (Reference Route: `POST /api/chat`)

When a user sends a message in the chatbot interface, the backend executes a seven-step pipeline within a strict **`4,096`-token** request budget:

1. **Session Retrieval & Sliding-Window Memory Pruning:**
   * Loads prior conversation turns for `session_id` from PostgreSQL.
   * Retains only clean `user` and `assistant` message pairs (stripping historical top-5 RAG context blocks) and slices from newest to oldest to keep the **last 4 to 5 turns** within a **`1,500–1,886`-token** history budget.
2. **Follow-Up Entity Resolution:**
   * Inspects the current user message for anaphoric references (e.g., *"What about its cadmium level?"* or *"Compare that with Shezan"*).
   * If a follow-up pronoun is detected, rewrites the retrieval string by prepending the active product or brand entity from the preceding turn so vector search retrieves the exact target records.
3. **Stage 1 — Query Embedding:**
   * Sends the standalone resolved query to Google AI Studio's `gemini-embedding-001` API to obtain a `1,536`-dimensional query vector.
4. **Stage 2 & Stage 3 — HNSW Vector Search & Top-5 Context Retrieval:**
   * Executes a `pgvector` cosine similarity search (`<=>`) across indexed studies and product profiles to fetch the **top 5** matching records, including exact `mg/kg` or `mg/L` values, regulatory limits, evidence levels, and `source_id` identifiers.
5. **Stage 4 — Token-Budgeted Prompt Assembly:**
   * Constructs the OpenAI-compatible `messages` payload within the `4,096`-token ceiling ($\text{Prompt Tokens} + \text{Completion Tokens} \le 4,096$):
     * **Static System Prompt (`~250` tokens):** Kept byte-identical across all turns so `llama-server` preserves prefix KV-cache hits.
     * **Sliding-Window Chat History (`~1,500–1,886` tokens):** Recent conversational turns.
     * **Current Top-5 RAG Context + User Query (`~1,460` tokens):** Injected exclusively into the final `user` turn.
     * **Completion Buffer (`~500` tokens):** Reserved via `max_tokens: 500`.
6. **Stage 5 — Fine-Tuned Model Inference (`llama-server`):**
   * Dispatches the payload through SafeBite's LLM provider abstraction layer to the Hugging Face Space running `SafeBite-Qwen2.5-3B-Instruct` (`Q4_K_M` GGUF) on `llama-server` (`--ctx-size 4096 --cache-reuse 256`) with `temperature: 0.1` and a 15-second timeout.
   * `llama-server` shifts intact $\ge 256$-token KV-cache blocks in memory rather than recomputing the entire prompt prefill and returns cache telemetry (`timings.cache_n`) alongside the generated response.
7. **Stage 6 — Deterministic Citation Validation & Persistence:**
   * Extracts all `[Source ID: X]` tags from the generated reply and verifies that every cited ID exists in the top-5 retrieved context set for that turn.
   * **Fallback Trigger:** If the model cites a non-existent `source_id`, omits required evidence disclaimers, or times out, the backend discards the LLM output and returns a deterministic, template-formatted summary generated directly from the retrieved database rows.
   * Persists the clean user message and validated assistant response to PostgreSQL and returns the JSON payload (including clickable source metadata) to the mobile client.

---

### Flow E: User Authentication, Scan History & Watchlist (Reference Routes: `POST/GET /api/user/...`)

1. **Authentication & Authorization:** Validates JWT bearer tokens and enforces schema validation on all protected user endpoints.
2. **State Persistence:** Synchronizes user scan logs, bookmarked products, and watchlist items in PostgreSQL so updates to regulatory thresholds or newly added lab studies automatically reflect in saved items.

---

## 3. Reference Backend Module Responsibility Matrix

*Note: Module names below represent logical responsibilities and may be organized differently in the final codebase.*

| Logical Module | Primary Responsibility | Inputs | Outputs |
| :--- | :--- | :--- | :--- |
| **`BarcodeController` / `Validator`** | GS1 check-digit validation, UPC-A zero-padding, request parsing | Raw scanned barcode string | Normalized 12/13-digit GTIN |
| **`ProductLookupService`** | Cascading SQL lookup (`product` $\rightarrow$ `brand` $\rightarrow$ `category`) | Normalized GTIN or product ID | Matched product + metal measurements |
| **`SafetyScoringEngine`** | Compares $\text{Pb}, \text{Cd}, \text{Cr}, \text{Co}, \text{Cu}$ against PSQCA/EU/Codex limits | Metal concentrations + food category | Weighted risk score, `A–F` grade, `"Not Tested"` flags |
| **`EmbeddingService`** | Interfaces with Google AI Studio `gemini-embedding-001` | Standalone query or seed text | `1,536`-dim `float32` vector |
| **`VectorSearchRepository`** | Executes `pgvector` HNSW cosine similarity queries (`<=>`) | `1,536`-dim vector + `LIMIT 5` | Top-5 ranked study/product records |
| **`ChatMemoryService`** | Manages sliding-window turn pruning and pronoun resolution | `session_id` + raw user message | Pruned history ($\le 1,886$ tokens) + standalone query |
| **`LLMProviderFactory`** | Calls self-hosted `llama-server` `/v1/chat/completions` endpoint | System prompt + history + top-5 context | Raw model completion + `timings.cache_n` |
| **`CitationValidator`** | Audits `[Source ID]` tags against retrieved context; runs fallback | Raw completion + retrieved `source_id` set | Verified cited answer or deterministic fallback text |

---

## 4. Implementation Guidance for Google Antigravity

When using this document inside Google Antigravity to scaffold or refactor the backend:

1. **Adapt Freely to Existing Codebase Conventions:** Match existing folder layouts, ORM model names, middleware conventions, and REST route prefixes already present in the repository.
2. **Keep Regulatory Scoring Deterministic:** Never delegate regulatory threshold comparisons or `A–F` grade calculations to the LLM; always compute them deterministically in code.
3. **Preserve KV-Cache Stability:** Keep the chatbot's `system` prompt static (free of dynamic timestamps or request IDs) and strip historical RAG context blocks before saving chat turns so `--cache-reuse 256` and the `4,096`-token sliding window function reliably.