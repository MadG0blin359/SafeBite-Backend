import { env } from "../config/env.js";
import { StatusCatalogue } from "../constants/status.constants.js";
import { AppError } from "../utils/app-error.js";
import { logger } from "../utils/logger.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmGenerationOptions {
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  forceProvider?: "self_hosted" | "mock";
  forceBaseUrl?: string;
}

interface OpenAIChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  timings?: {
    prompt_n?: number;
    prompt_ms?: number;
    predicted_n?: number;
    predicted_ms?: number;
    prompt_per_second?: number;
    predicted_per_second?: number;
  };
  error?: {
    message?: string;
  };
}

/**
 * Generates deterministic grounded output using strictly the tags and lines present in the
 * retrieved `[SAFEBITE_CONTEXT]` block. Used for offline operation (`LLM_PROVIDER=mock`) and
 * as the degraded answer when the self-hosted model fails or exceeds `LLM_TIMEOUT_MS`.
 */
export function generateMockCompletion(messages: ChatMessage[]): string {
  const userTurn = messages.filter((m) => m.role === "user").pop()?.content ?? "";
  const ctxMatch = userTurn.match(/\[SAFEBITE_CONTEXT\]([\s\S]*?)\[\/SAFEBITE_CONTEXT\]/);
  const contextText = ctxMatch ? ctxMatch[1].trim() : "";

  if (!contextText || contextText.includes("(No qualifying SafeBite records retrieved)")) {
    return `${StatusCatalogue.ST_13_NO_SUPPORTING_EVIDENCE}. No qualifying SafeBite records matched your query.`;
  }

  const tags = Array.from(new Set(contextText.match(/\[SRC:[A-Z0-9_]+:[^\]]+\]/g) ?? []));
  const summaryLines = contextText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("- "))
    .slice(0, 3);

  const citationTail = tags.length > 0 ? ` ${tags.slice(0, 4).join(" ")}` : "";
  return `${summaryLines.join(" ")}${citationTail}`.trim();
}

/**
 * OpenAI-compatible client targeting SafeBite's self-hosted llama.cpp server
 * with strict timeout handling and `ST_12` failover.
 */
export const llmProviderService = {
  async generateChatCompletion(
    messages: ChatMessage[],
    options: LlmGenerationOptions = {}
  ): Promise<string> {
    const provider = options.forceProvider ?? env.LLM_PROVIDER;
    if (provider === "mock") {
      return generateMockCompletion(messages);
    }

    const baseUrl = (options.forceBaseUrl ?? env.SELF_HOSTED_LLM_BASE_URL ?? "").replace(/\/+$/, "");
    if (!baseUrl) {
      throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
    }

    const timeoutMs = options.timeoutMs ?? env.LLM_TIMEOUT_MS;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (env.SELF_HOSTED_LLM_API_KEY) {
      headers.Authorization = `Bearer ${env.SELF_HOSTED_LLM_API_KEY}`;
    }

    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: env.SELF_HOSTED_LLM_MODEL,
          messages,
          temperature: options.temperature ?? 0.1,
          max_tokens: options.maxTokens ?? 300,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const elapsedMs = Date.now() - startedAt;
      const promptChars = messages.reduce((total, message) => total + message.content.length, 0);
      logger.warn(
        `Self-hosted LLM request failed or timed out after ${elapsedMs} ms ` +
          `(limit ${timeoutMs} ms, prompt ${promptChars} chars across ${messages.length} messages):`,
        error
      );
      throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      logger.warn(`Self-hosted LLM returned HTTP ${response.status}: ${errText.slice(0, 300)}`);
      throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
    }

    let payload: OpenAIChatCompletionResponse;
    try {
      payload = (await response.json()) as OpenAIChatCompletionResponse;
    } catch {
      throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
    }

    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
    }

    // Prefill vs. decode split so prompt size and generation cost can be compared directly.
    const totalMs = Date.now() - startedAt;
    const promptTokens = payload.usage?.prompt_tokens ?? payload.timings?.prompt_n ?? null;
    const completionTokens =
      payload.usage?.completion_tokens ?? payload.timings?.predicted_n ?? null;
    const promptMs = typeof payload.timings?.prompt_ms === "number" ? payload.timings.prompt_ms : null;
    const generationMs =
      typeof payload.timings?.predicted_ms === "number" ? payload.timings.predicted_ms : null;

    logger.info(
      `LLM completion: prompt ${promptTokens ?? "?"} tok / ` +
        `${promptMs !== null ? Math.round(promptMs) : "?"} ms | ` +
        `generation ${completionTokens ?? "?"} tok / ` +
        `${generationMs !== null ? Math.round(generationMs) : "?"} ms | ` +
        `total ${totalMs} ms | model ${env.SELF_HOSTED_LLM_MODEL}`
    );

    return content;
  },
};
