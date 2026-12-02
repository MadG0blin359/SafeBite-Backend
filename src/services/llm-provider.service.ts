import { env } from "../config/env.js";
import { StatusCatalogue } from "../constants/status.constants.js";
import { AppError } from "../utils/app-error.js";
import { logger } from "../utils/logger.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Providers that can serve a real model answer. The grounded summary is tier 3 and is not one. */
export type LlmProviderName = "modal" | "self_hosted";

/** Why one attempt did not answer. `breaker_open` means the request was never sent. */
export type LlmFailureReason =
  | "timeout"
  | "network"
  | "http_5xx"
  | "http_4xx"
  | "empty_body"
  | "breaker_open";

export interface LlmAttempt {
  provider: LlmProviderName;
  elapsedMs: number;
  reason?: LlmFailureReason;
  status?: number;
}

export interface LlmTimings {
  promptTokens: number | null;
  completionTokens: number | null;
  promptMs: number | null;
  generationMs: number | null;
  totalMs: number;
}

export interface LlmGenerationResult {
  content: string;
  /** `mock` only when `LLM_PROVIDER=mock`; callers must not surface it as a real provider. */
  provider: LlmProviderName | "mock";
  attempts: LlmAttempt[];
  timings: LlmTimings;
}

export interface LlmGenerationOptions {
  temperature?: number;
  maxTokens?: number;
  /** Caps every attempt in the chain (manual probes, tests). Per-provider env budgets apply otherwise. */
  timeoutMs?: number;
  forceProvider?: LlmProviderName | "mock";
  /** Overrides the Oracle (self-hosted llama-server) origin. */
  forceBaseUrl?: string;
  /** Overrides the Modal origin. */
  forceModalBaseUrl?: string;
  /** Absolute epoch ms at which the caller must give up (`CHAT_DEADLINE_MS`). */
  deadlineAt?: number;
  /** Time already spent above this layer (retrieval etc.), reported in telemetry. */
  ragMs?: number;
}

interface LlmTarget {
  name: LlmProviderName;
  baseUrl: string;
  model: string;
  budgetMs: number;
  headers: Record<string, string>;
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

interface CallOutcome {
  ok: boolean;
  content?: string;
  timings?: LlmTimings;
  reason?: LlmFailureReason;
  status?: number;
  elapsedMs: number;
}

const BREAKER_FAILURE_THRESHOLD = 3;

type BreakerStateName = "closed" | "open" | "half_open";

interface BreakerState {
  state: BreakerStateName;
  consecutiveFailures: number;
  openedAt: number | null;
}

/**
 * Per-process circuit breaker for the Modal target only. Oracle is the fallback, so it is never
 * tripped. If the backend ever runs multiple instances each keeps its own breaker (see MODAL.md).
 */
const modalBreaker: BreakerState = {
  state: "closed",
  consecutiveFailures: 0,
  openedAt: null,
};

/**
 * Generates deterministic grounded output using strictly the tags and lines present in the
 * retrieved `[SAFEBITE_CONTEXT]` block. Used for offline operation (`LLM_PROVIDER=mock`) and
 * as the degraded answer when every provider fails or the request deadline is exceeded.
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

function trimUrl(value: string | undefined): string {
  return (value ?? "").replace(/\/+$/, "");
}

function fmtSeconds(ms: number | null | undefined): string {
  return typeof ms === "number" && Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)}s` : "?";
}

function fmtMs(ms: number | null): string {
  return ms === null ? "?" : `${Math.round(ms)}ms`;
}

function fmtTokens(count: number | null): string {
  return count === null ? "?" : String(count);
}

/**
 * Builds the attempt order from configuration: Modal first (present only when its URL is set),
 * then the self-hosted Oracle server. Unset URL means that tier is skipped entirely.
 */
function resolveTargets(options: LlmGenerationOptions): LlmTarget[] {
  const targets: LlmTarget[] = [];
  const model = env.SELF_HOSTED_LLM_MODEL;

  const modalBaseUrl = trimUrl(options.forceModalBaseUrl ?? env.MODAL_LLM_BASE_URL);
  if (modalBaseUrl) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.MODAL_PROXY_TOKEN_ID && env.MODAL_PROXY_TOKEN_SECRET) {
      headers["Modal-Key"] = env.MODAL_PROXY_TOKEN_ID;
      headers["Modal-Secret"] = env.MODAL_PROXY_TOKEN_SECRET;
    } else {
      logger.warn(
        "Modal provider configured without MODAL_PROXY_TOKEN_ID / MODAL_PROXY_TOKEN_SECRET; " +
          "Modal's edge will reject the request (401) until both are set"
      );
    }
    targets.push({
      name: "modal",
      baseUrl: modalBaseUrl,
      model,
      budgetMs: options.timeoutMs ?? env.MODAL_LLM_TIMEOUT_MS,
      headers,
    });
  }

  const oracleBaseUrl = trimUrl(options.forceBaseUrl ?? env.SELF_HOSTED_LLM_BASE_URL);
  if (oracleBaseUrl) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.SELF_HOSTED_LLM_API_KEY) {
      headers.Authorization = `Bearer ${env.SELF_HOSTED_LLM_API_KEY}`;
    }
    targets.push({
      name: "self_hosted",
      baseUrl: oracleBaseUrl,
      model,
      budgetMs: options.timeoutMs ?? env.LLM_TIMEOUT_MS,
      headers,
    });
  }

  return targets;
}

function breakerAllowsAttempt(): boolean {
  if (modalBreaker.state === "closed") return true;

  const cooldownMs = env.MODAL_BREAKER_COOLDOWN_MS;
  if (modalBreaker.openedAt !== null && Date.now() - modalBreaker.openedAt >= cooldownMs) {
    modalBreaker.state = "half_open";
    // Consume the probe window so concurrent requests do not all probe at once.
    modalBreaker.openedAt = Date.now();
    logger.info(`modal breaker half-open after ${cooldownMs} ms cool-down; probing modal`);
    return true;
  }

  return false;
}

function breakerRecordSuccess(): void {
  const wasTripped = modalBreaker.state !== "closed";
  modalBreaker.state = "closed";
  modalBreaker.consecutiveFailures = 0;
  modalBreaker.openedAt = null;
  if (wasTripped) logger.info("modal breaker closed");
}

function breakerRecordFailure(): void {
  if (modalBreaker.state === "half_open") {
    modalBreaker.state = "open";
    modalBreaker.openedAt = Date.now();
    logger.warn(
      `modal breaker re-opened for ${env.MODAL_BREAKER_COOLDOWN_MS} ms after a failed probe`
    );
    return;
  }

  if (modalBreaker.state !== "closed") return;

  modalBreaker.consecutiveFailures += 1;
  if (modalBreaker.consecutiveFailures >= BREAKER_FAILURE_THRESHOLD) {
    modalBreaker.state = "open";
    modalBreaker.openedAt = Date.now();
    logger.warn(
      `modal breaker opened for ${env.MODAL_BREAKER_COOLDOWN_MS} ms after ` +
        `${modalBreaker.consecutiveFailures} consecutive availability failures`
    );
  }
}

function isTimeoutError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const name = (error as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** One OpenAI-compatible call to one target. Never throws; every failure is classified. */
async function callTarget(
  target: LlmTarget,
  messages: ChatMessage[],
  options: LlmGenerationOptions,
  budgetMs: number
): Promise<CallOutcome> {
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(`${target.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: target.headers,
      body: JSON.stringify({
        model: target.model,
        messages,
        temperature: options.temperature ?? 0.1,
        max_tokens: options.maxTokens ?? 300,
      }),
      signal: AbortSignal.timeout(budgetMs),
    });
  } catch (error) {
    const elapsedMs = Date.now() - startedAt;
    const reason: LlmFailureReason = isTimeoutError(error) ? "timeout" : "network";
    logger.warn(
      `LLM attempt failed: provider=${target.name} reason=${reason} elapsed=${elapsedMs}ms ` +
        `budget=${budgetMs}ms detail="${describeError(error).slice(0, 200)}"`
    );
    return { ok: false, reason, elapsedMs };
  }

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    const elapsedMs = Date.now() - startedAt;
    const reason: LlmFailureReason = response.status >= 500 ? "http_5xx" : "http_4xx";
    const line =
      `LLM attempt failed: provider=${target.name} reason=${reason} status=${response.status} ` +
      `elapsed=${elapsedMs}ms body="${errorBody.slice(0, 300)}"`;
    if (reason === "http_4xx") {
      // A 401/403 is a credential or URL problem and a 400 is our own payload bug: both are
      // misconfiguration, so they are loud and never counted as GPU unavailability.
      logger.error(`${line} (4xx = misconfiguration, not GPU load; breaker unchanged)`);
    } else {
      logger.warn(line);
    }
    return { ok: false, reason, status: response.status, elapsedMs };
  }

  let payload: OpenAIChatCompletionResponse;
  try {
    payload = (await response.json()) as OpenAIChatCompletionResponse;
  } catch {
    const elapsedMs = Date.now() - startedAt;
    logger.warn(
      `LLM attempt failed: provider=${target.name} reason=empty_body elapsed=${elapsedMs}ms ` +
        `detail="response was not JSON"`
    );
    return { ok: false, reason: "empty_body", elapsedMs };
  }

  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) {
    const elapsedMs = Date.now() - startedAt;
    logger.warn(
      `LLM attempt failed: provider=${target.name} reason=empty_body elapsed=${elapsedMs}ms ` +
        `detail="${(payload.error?.message ?? "no choices[0].message.content").slice(0, 200)}"`
    );
    return { ok: false, reason: "empty_body", elapsedMs };
  }

  const promptTokens = payload.usage?.prompt_tokens ?? payload.timings?.prompt_n ?? null;
  const completionTokens =
    payload.usage?.completion_tokens ?? payload.timings?.predicted_n ?? null;

  return {
    ok: true,
    content,
    elapsedMs: Date.now() - startedAt,
    timings: {
      promptTokens,
      completionTokens,
      promptMs: typeof payload.timings?.prompt_ms === "number" ? payload.timings.prompt_ms : null,
      generationMs:
        typeof payload.timings?.predicted_ms === "number" ? payload.timings.predicted_ms : null,
      totalMs: Date.now() - startedAt,
    },
  };
}

/**
 * OpenAI-compatible client for SafeBite's two model hosts:
 *   1. Modal (GPU, scale-to-zero) when `MODAL_LLM_BASE_URL` is set
 *   2. Oracle Cloud CPU llama.cpp when `SELF_HOSTED_LLM_BASE_URL` is set
 * Every attempt is bounded by its own budget and by the caller's deadline, so the chain can
 * never accumulate into a multi-minute wait. Callers degrade to `generateMockCompletion`.
 */
export const llmProviderService = {
  /**
   * Runs the chain and returns the first real answer.
   * Throws `AppError(503, ST_12)` when every target is unavailable or the deadline is spent;
   * the caller is expected to serve the grounded summary in that case.
   */
  async generateChatCompletion(
    messages: ChatMessage[],
    options: LlmGenerationOptions = {}
  ): Promise<LlmGenerationResult> {
    const provider = options.forceProvider ?? env.LLM_PROVIDER;
    if (provider === "mock") {
      return {
        content: generateMockCompletion(messages),
        provider: "mock",
        attempts: [],
        timings: {
          promptTokens: null,
          completionTokens: null,
          promptMs: null,
          generationMs: null,
          totalMs: 0,
        },
      };
    }

    const targets = resolveTargets(options);
    if (targets.length === 0) {
      logger.error(
        "LLM pipeline has no provider: set MODAL_LLM_BASE_URL and/or SELF_HOSTED_LLM_BASE_URL"
      );
      throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
    }

    const startedAt = Date.now();
    const deadlineAt = options.deadlineAt ?? startedAt + env.CHAT_DEADLINE_MS;
    const deadlineBudgetMs = Math.max(0, deadlineAt - startedAt);
    // Do not start a failover that can only get a sliver of the deadline. Scaled from the
    // deadline so a short CHAT_DEADLINE_MS still fails over instead of giving up outright.
    const reserveMs = Math.max(1000, Math.min(8000, Math.floor(deadlineBudgetMs / 5)));
    const attempts: LlmAttempt[] = [];

    for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index];
      const remainingMs = deadlineAt - Date.now();

      if (remainingMs <= 0 || (index > 0 && remainingMs <= reserveMs)) {
        logger.warn(
          `LLM attempt skipped: provider=${target.name} reason=deadline ` +
            `remaining=${remainingMs}ms reserve=${reserveMs}ms`
        );
        break;
      }

      if (target.name === "modal" && !breakerAllowsAttempt()) {
        attempts.push({ provider: "modal", elapsedMs: 0, reason: "breaker_open" });
        logger.warn(
          `LLM attempt skipped: provider=modal reason=breaker_open state=${modalBreaker.state}`
        );
        continue;
      }

      const budgetMs = Math.max(1, Math.min(target.budgetMs, remainingMs));
      const outcome = await callTarget(target, messages, options, budgetMs);

      attempts.push({
        provider: target.name,
        elapsedMs: outcome.elapsedMs,
        ...(outcome.reason ? { reason: outcome.reason } : {}),
        ...(outcome.status !== undefined ? { status: outcome.status } : {}),
      });

      if (outcome.ok && outcome.content && outcome.timings) {
        if (target.name === "modal") breakerRecordSuccess();

        const timings = outcome.timings;
        logger.info(
          `LLM pipeline: provider=${target.name} attempts=${attempts.length} ` +
            `prompt=${fmtTokens(timings.promptTokens)}tok/${fmtMs(timings.promptMs)} ` +
            `gen=${fmtTokens(timings.completionTokens)}tok/${fmtMs(timings.generationMs)} ` +
            `total=${fmtSeconds(timings.totalMs)} rag=${fmtSeconds(options.ragMs)} ` +
            `breaker=${modalBreaker.state} degraded=false model=${target.model}`
        );

        return { content: outcome.content, provider: target.name, attempts, timings };
      }

      // 4xx leaves the breaker alone: it proves the deploy is misconfigured, not overloaded.
      if (target.name === "modal" && outcome.reason !== "http_4xx") {
        breakerRecordFailure();
      }
    }

    logger.warn(
      `LLM pipeline failed: attempts=${attempts.length} ` +
        `[${attempts
          .map((attempt) => `${attempt.provider}:${attempt.reason ?? "unknown"}:${attempt.elapsedMs}ms`)
          .join(" ")}] ` +
        `total=${fmtSeconds(Date.now() - startedAt)} rag=${fmtSeconds(options.ragMs)} ` +
        `breaker=${modalBreaker.state}`
    );

    throw new AppError(503, StatusCatalogue.ST_12_ASSISTANT_UNAVAILABLE);
  },

  /** Current Modal breaker state, for telemetry and the failover harness. */
  circuitBreakerState(): BreakerStateName {
    return modalBreaker.state;
  },

  /** Forgets breaker history so the next request probes Modal immediately (test/ops hook). */
  resetCircuitBreaker(): void {
    modalBreaker.state = "closed";
    modalBreaker.consecutiveFailures = 0;
    modalBreaker.openedAt = null;
  },
};
