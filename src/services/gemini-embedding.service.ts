import { env } from "../config/env.js";

const GEMINI_EMBEDDINGS_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/openai/embeddings";

export const EMBEDDING_DIMENSIONS = 1536;
const DEFAULT_QUERY_TIMEOUT_MS = 3000;

interface OpenAIEmbeddingResponse {
  data?: Array<{
    index: number;
    embedding: number[];
  }>;
  error?: {
    message?: string;
    code?: string | number;
  };
}

/**
 * Formats a validated 1,536-dimensional embedding vector into PostgreSQL pgvector literal syntax.
 */
export function formatPgVector(vector: number[]): string {
  assertValidVector(vector);
  return `[${vector.join(",")}]`;
}

function usesAsymmetricTaskPrefix(model: string = env.GEMINI_EMBEDDING_MODEL): boolean {
  return model.startsWith("gemini-embedding-2");
}

/**
 * Applies Google's recommended asymmetric document prefix for `gemini-embedding-2`
 * while keeping stored DB content free of prompt scaffolding.
 */
export function formatDocumentForEmbedding(title: string | null | undefined, content: string): string {
  const cleanText = content.trim();
  if (!usesAsymmetricTaskPrefix()) return cleanText;
  const cleanTitle = title?.trim() || "none";
  return `title: ${cleanTitle} | text: ${cleanText}`;
}

/**
 * Applies Google's recommended asymmetric search query prefix for `gemini-embedding-2`.
 */
export function formatQueryForEmbedding(query: string): string {
  const cleanQuery = query.trim();
  if (!usesAsymmetricTaskPrefix()) return cleanQuery;
  return `task: search result | query: ${cleanQuery}`;
}

function assertValidVector(vector: unknown): asserts vector is number[] {
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS) {
    const actual = Array.isArray(vector) ? vector.length : typeof vector;
    throw new Error(
      `Expected ${EMBEDDING_DIMENSIONS}-dimensional embedding vector, received ${actual}`
    );
  }
  for (let i = 0; i < vector.length; i++) {
    if (typeof vector[i] !== "number" || !Number.isFinite(vector[i])) {
      throw new Error(`Invalid non-finite embedding value at index ${i}`);
    }
  }
}

/**
 * Generates dense embeddings using Google AI Studio's OpenAI-compatible endpoint
 * for `gemini-embedding-2` truncated and auto-normalized to 1,536 MRL dimensions.
 */
class GeminiEmbeddingService {
  async embedBatch(
    texts: string[],
    timeoutMs: number = DEFAULT_QUERY_TIMEOUT_MS
  ): Promise<number[][]> {
    if (texts.length === 0) return [];
    if (!env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }

    const normalized = texts.map((t) => t.trim());
    if (normalized.some((t) => t.length === 0)) {
      throw new Error("Cannot generate embeddings for empty input text.");
    }

    const response = await fetch(GEMINI_EMBEDDINGS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.GEMINI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.GEMINI_EMBEDDING_MODEL,
        input: normalized,
        dimensions: EMBEDDING_DIMENSIONS,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const rawBody = await response.text().catch(() => "");
    if (!response.ok) {
      throw new Error(
        `Gemini embeddings API failed (${response.status} ${response.statusText}): ${rawBody.slice(0, 600)}`
      );
    }

    let payload: OpenAIEmbeddingResponse;
    try {
      payload = JSON.parse(rawBody) as OpenAIEmbeddingResponse;
    } catch {
      throw new Error(
        `Gemini embeddings API returned invalid JSON (${response.status}): ${rawBody.slice(0, 300)}`
      );
    }

    if (!payload.data || payload.data.length !== normalized.length) {
      throw new Error(
        `Gemini embeddings API returned ${payload.data?.length ?? 0} vectors for ${normalized.length} inputs`
      );
    }

    const sorted = [...payload.data].sort((a, b) => a.index - b.index);
    return sorted.map((item) => {
      assertValidVector(item.embedding);
      return item.embedding;
    });
  }

  async embedDocuments(
    docs: Array<{ title?: string | null; text: string }>,
    timeoutMs: number = DEFAULT_QUERY_TIMEOUT_MS
  ): Promise<number[][]> {
    return this.embedBatch(
      docs.map((d) => formatDocumentForEmbedding(d.title, d.text)),
      timeoutMs
    );
  }

  async embedQuery(
    query: string,
    timeoutMs: number = DEFAULT_QUERY_TIMEOUT_MS
  ): Promise<number[]> {
    const [vector] = await this.embedBatch([formatQueryForEmbedding(query)], timeoutMs);
    return vector;
  }

  async embedText(
    text: string,
    timeoutMs: number = DEFAULT_QUERY_TIMEOUT_MS
  ): Promise<number[]> {
    const [vector] = await this.embedBatch([text], timeoutMs);
    return vector;
  }
}

export const geminiEmbeddingService = new GeminiEmbeddingService();
