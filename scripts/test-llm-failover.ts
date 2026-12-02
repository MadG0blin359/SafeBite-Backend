#!/usr/bin/env tsx
/**
 * Provider-chain failover harness for `llmProviderService`.
 *
 * Two loopback stub servers stand in for Modal and the Oracle llama-server, so this needs no
 * Modal account, no GPU and no database. Scenarios mirror the failure matrix in the Modal plan
 * (`ml/inference/MODAL.md` -> "Failure tests").
 *
 * The `env` object is mutated between scenarios instead of `process.env` so a developer's
 * local `.env` can never change what is under test.
 *
 * Run: npx tsx scripts/test-llm-failover.ts
 */

import http from "node:http";
import type { AddressInfo } from "node:net";
import type { LlmGenerationOptions } from "../src/services/llm-provider.service.js";

const PROXY_TOKEN_ID = "wk-harness-proxy-id";
const PROXY_TOKEN_SECRET = "ws-harness-proxy-secret";
const PROMPT_MARKER = "HARNESS-PROMPT-MUST-NOT-BE-LOGGED";

type Behaviour = "ok" | "401" | "503" | "empty" | "slow";

interface Stub {
  url: string;
  behaviour: Behaviour;
  delayMs: number;
  requests: number;
  lastHeaders: Record<string, string>;
  close: () => Promise<void>;
}

async function startStub(initial: Behaviour): Promise<Stub> {
  const stub: Stub = {
    url: "",
    behaviour: initial,
    delayMs: 0,
    requests: 0,
    lastHeaders: {},
    close: async () => {},
  };

  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || !req.url?.startsWith("/v1/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    stub.requests += 1;
    stub.lastHeaders = req.headers as Record<string, string>;

    req.on("data", () => {});
    req.on("end", () => {
      const respond = () => {
        try {
          switch (stub.behaviour) {
            case "ok":
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(
                JSON.stringify({
                  choices: [{ message: { content: "Below Limit [SRC:PRODUCT:S1]" } }],
                  usage: { prompt_tokens: 12, completion_tokens: 7 },
                  timings: { prompt_n: 12, prompt_ms: 20, predicted_n: 7, predicted_ms: 60 },
                })
              );
              break;
            case "401":
              res.writeHead(401, { "Content-Type": "application/json" });
              res.end(
                JSON.stringify({
                  error: { message: "modal-http: missing credentials for proxy authorization" },
                })
              );
              break;
            case "503":
              res.writeHead(503, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: { message: "container unavailable" } }));
              break;
            case "empty":
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end("{}");
              break;
            case "slow":
              // Deliberately never answers within the attempt budget.
              break;
          }
        } catch {
          // Client already aborted on timeout; nothing to clean up.
        }
      };

      if (stub.behaviour === "slow") {
        setTimeout(respond, stub.delayMs || 10_000).unref();
      } else {
        respond();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  stub.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  stub.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });

  return stub;
}

// ─── log capture ────────────────────────────────────────────────────────────────────────────
const captured: string[] = [];
for (const level of ["log", "warn", "error"] as const) {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    const line = args
      .map((arg) =>
        arg instanceof Error
          ? `${arg.name}: ${arg.message}`
          : typeof arg === "string"
            ? arg
            : JSON.stringify(arg)
      )
      .join(" ");
    captured.push(`${level}: ${line}`);
    original(line);
  };
}

let checks = 0;
let failures = 0;

function check(label: string, condition: boolean, detail = ""): void {
  checks += 1;
  if (condition) {
    console.log(`  [ok]   ${label}`);
  } else {
    failures += 1;
    console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

function heading(title: string): void {
  console.log(`\n${title}`);
}

const MESSAGES = [
  { role: "system" as const, content: `${PROMPT_MARKER} strict evidence-grounded rules` },
  {
    role: "user" as const,
    content:
      "[SAFEBITE_CONTEXT]\n" +
      "Brand: SafeBite Juice, Category: Juice | Lead: 0.02 mg/kg | Status: Below Limit | Evidence: BRAND_LEVEL [SRC:PRODUCT:S1] [SRC:STANDARD:PSS-001]\n" +
      "[/SAFEBITE_CONTEXT]\n\nUser Question: is S1 safe?",
  },
];

const CLOSED_PORT_A = "http://127.0.0.1:1";
const CLOSED_PORT_B = "http://127.0.0.1:2";

async function main(): Promise<void> {
  const modal = await startStub("ok");
  const oracle = await startStub("ok");

  const { env } = await import("../src/config/env.js");
  const { llmProviderService, generateMockCompletion } = await import(
    "../src/services/llm-provider.service.js"
  );

  const configure = (options: {
    modal?: string;
    oracle?: string;
    modalBudgetMs?: number;
    oracleBudgetMs?: number;
    deadlineMs?: number;
    cooldownMs?: number;
    resetBreaker?: boolean;
  }): void => {
    env.LLM_PROVIDER = "self_hosted";
    env.MODAL_LLM_BASE_URL = options.modal;
    env.SELF_HOSTED_LLM_BASE_URL = options.oracle;
    env.MODAL_PROXY_TOKEN_ID = PROXY_TOKEN_ID;
    env.MODAL_PROXY_TOKEN_SECRET = PROXY_TOKEN_SECRET;
    env.MODAL_LLM_TIMEOUT_MS = options.modalBudgetMs ?? 1000;
    env.LLM_TIMEOUT_MS = options.oracleBudgetMs ?? 1000;
    env.CHAT_DEADLINE_MS = options.deadlineMs ?? 30_000;
    env.MODAL_BREAKER_COOLDOWN_MS = options.cooldownMs ?? 60_000;
    if (options.resetBreaker !== false) llmProviderService.resetCircuitBreaker();
  };

  const call = (options: LlmGenerationOptions = {}) =>
    llmProviderService.generateChatCompletion(MESSAGES, {
      temperature: 0.1,
      maxTokens: 260,
      ...options,
    });

  const callExpectingThrow = async (options: LlmGenerationOptions = {}) => {
    try {
      return { threw: false as const, result: await call(options) };
    } catch (error) {
      return { threw: true as const, error };
    }
  };

  try {
    heading("schema sanity (values the service will actually see)");
    check(
      "MODAL_LLM_TIMEOUT_MS resolved as a number",
      typeof env.MODAL_LLM_TIMEOUT_MS === "number",
      String(env.MODAL_LLM_TIMEOUT_MS)
    );
    check(
      "CHAT_DEADLINE_MS resolved as a number",
      typeof env.CHAT_DEADLINE_MS === "number",
      String(env.CHAT_DEADLINE_MS)
    );
    check(
      "MODAL_BREAKER_COOLDOWN_MS resolved as a number",
      typeof env.MODAL_BREAKER_COOLDOWN_MS === "number",
      String(env.MODAL_BREAKER_COOLDOWN_MS)
    );

    // 1 ── Modal answers ────────────────────────────────────────────────────────────────────
    heading("1. Modal OK -> provider=modal, Oracle untouched");
    configure({ modal: modal.url, oracle: oracle.url });
    modal.behaviour = "ok";
    oracle.behaviour = "ok";
    modal.requests = 0;
    oracle.requests = 0;
    {
      const result = await call();
      check("provider is modal", result.provider === "modal", result.provider);
      check("single attempt", result.attempts.length === 1, String(result.attempts.length));
      check("Oracle not contacted", oracle.requests === 0, `requests=${oracle.requests}`);
      check("content passed through", result.content.includes("Below Limit"));
      check("citations survive", result.content.includes("[SRC:PRODUCT:S1]"));
      check(
        "timings reported",
        result.timings.promptTokens === 12 && result.timings.completionTokens === 7,
        JSON.stringify(result.timings)
      );
    }

    // 2 ── Modal timeout ───────────────────────────────────────────────────────────────────
    heading("2. Modal slow -> reason=timeout, Oracle answers");
    configure({ modal: modal.url, oracle: oracle.url, modalBudgetMs: 300, oracleBudgetMs: 2000 });
    modal.behaviour = "slow";
    modal.delayMs = 10_000;
    oracle.behaviour = "ok";
    modal.requests = 0;
    oracle.requests = 0;
    {
      const result = await call();
      check("provider is self_hosted", result.provider === "self_hosted", result.provider);
      check("first attempt timed out", result.attempts[0]?.reason === "timeout", JSON.stringify(result.attempts[0]));
      check("Modal budget respected", (result.attempts[0]?.elapsedMs ?? 0) < 2000, JSON.stringify(result.attempts[0]));
      check("two attempts", result.attempts.length === 2, String(result.attempts.length));
    }

    // 2b ── deadline already spent ─────────────────────────────────────────────────────────
    heading("2b. Deadline exhausted -> no attempt at all, caller degrades");
    configure({ modal: modal.url, oracle: oracle.url });
    modal.behaviour = "ok";
    modal.requests = 0;
    {
      const outcome = await callExpectingThrow({ deadlineAt: Date.now() - 1 });
      check("throws instead of calling", outcome.threw);
      check("no request sent", modal.requests === 0, `requests=${modal.requests}`);
    }

    // 3 ── Modal unreachable ───────────────────────────────────────────────────────────────
    heading("3. Modal closed port -> reason=network, Oracle answers");
    configure({ modal: CLOSED_PORT_A, oracle: oracle.url, oracleBudgetMs: 2000 });
    oracle.behaviour = "ok";
    oracle.requests = 0;
    {
      const result = await call();
      check("provider is self_hosted", result.provider === "self_hosted", result.provider);
      check("first attempt network", result.attempts[0]?.reason === "network", JSON.stringify(result.attempts[0]));
    }

    // 4 ── Modal 401 ───────────────────────────────────────────────────────────────────────
    heading("4. Modal 401 -> reason=http_4xx at error level, breaker stays closed");
    configure({ modal: modal.url, oracle: oracle.url });
    modal.behaviour = "401";
    oracle.behaviour = "ok";
    modal.requests = 0;
    {
      const errorsBefore = captured.filter((line) => line.startsWith("error:")).length;
      for (let i = 0; i < 3; i += 1) {
        const result = await call();
        check(`call ${i + 1} fails over`, result.provider === "self_hosted");
        check(`call ${i + 1} reason http_4xx`, result.attempts[0]?.reason === "http_4xx", JSON.stringify(result.attempts[0]));
      }
      check("breaker stays closed", llmProviderService.circuitBreakerState() === "closed");
      check("Modal tried every time", modal.requests === 3, `requests=${modal.requests}`);
      const errorsAfter = captured.filter((line) => line.startsWith("error:")).length;
      check("4xx logged at error", errorsAfter > errorsBefore, `${errorsBefore} -> ${errorsAfter}`);
    }

    // 5 ── Modal 5xx ───────────────────────────────────────────────────────────────────────
    heading("5. Modal 503 -> reason=http_5xx, counted toward the breaker");
    configure({ modal: modal.url, oracle: oracle.url });
    modal.behaviour = "503";
    oracle.behaviour = "ok";
    {
      const result = await call();
      check("provider is self_hosted", result.provider === "self_hosted");
      check("reason http_5xx", result.attempts[0]?.reason === "http_5xx", JSON.stringify(result.attempts[0]));
      check("status captured", result.attempts[0]?.status === 503);
      check("one failure is not enough to open", llmProviderService.circuitBreakerState() === "closed");
    }

    // 6 ── malformed body ──────────────────────────────────────────────────────────────────
    heading("6. Modal returns {} -> reason=empty_body, Oracle answers");
    configure({ modal: modal.url, oracle: oracle.url });
    modal.behaviour = "empty";
    oracle.behaviour = "ok";
    {
      const result = await call();
      check("provider is self_hosted", result.provider === "self_hosted");
      check("reason empty_body", result.attempts[0]?.reason === "empty_body", JSON.stringify(result.attempts[0]));
    }

    // 7 ── breaker opens ───────────────────────────────────────────────────────────────────
    heading("7. Three consecutive 5xx -> breaker opens, 4th request skips Modal");
    configure({ modal: modal.url, oracle: oracle.url, cooldownMs: 3000 });
    modal.behaviour = "503";
    oracle.behaviour = "401";
    modal.requests = 0;
    {
      for (let i = 0; i < 3; i += 1) await callExpectingThrow();
      check("breaker open after 3", llmProviderService.circuitBreakerState() === "open");
      check("three Modal attempts", modal.requests === 3, `requests=${modal.requests}`);

      const outcome = await callExpectingThrow();
      check("request still fails (Oracle 401)", outcome.threw);
      if (outcome.threw === false) return;
      check("Modal skipped", modal.requests === 3, `requests=${modal.requests}`);
    }

    // 8 ── breaker recovers ────────────────────────────────────────────────────────────────
    heading("8. After cooldown -> probe succeeds, breaker closes");
    env.MODAL_BREAKER_COOLDOWN_MS = 300;
    modal.behaviour = "ok";
    await new Promise((resolve) => setTimeout(resolve, 350));
    {
      const result = await call();
      check("probe answered by modal", result.provider === "modal", result.provider);
      check("breaker closed", llmProviderService.circuitBreakerState() === "closed");
      check("exactly one probe sent", modal.requests === 4, `requests=${modal.requests}`);
    }

    // 9 ── Oracle only ─────────────────────────────────────────────────────────────────────
    heading("9. MODAL_LLM_BASE_URL unset -> Oracle only");
    configure({ modal: undefined, oracle: oracle.url });
    oracle.behaviour = "ok";
    modal.requests = 0;
    {
      const result = await call();
      check("provider is self_hosted", result.provider === "self_hosted");
      check("single attempt", result.attempts.length === 1);
      check("Modal not contacted", modal.requests === 0);
    }

    // 10 ── both tiers down ────────────────────────────────────────────────────────────────
    heading("10. Both tiers down -> ST_12 thrown, grounded summary keeps citations");
    configure({ modal: CLOSED_PORT_A, oracle: CLOSED_PORT_B });
    {
      const outcome = await callExpectingThrow();
      check("throws", outcome.threw);
      check(
        "ST_12 in message",
        outcome.threw && String((outcome.error as Error).message).includes("Assistant Unavailable"),
        outcome.threw ? String((outcome.error as Error).message) : ""
      );
      const summary = generateMockCompletion(MESSAGES);
      check("grounded summary used", summary.includes("Below Limit"));
      check("summary keeps citations", summary.includes("[SRC:PRODUCT:S1]"));
    }

    // 11 ── retrieval gate ────────────────────────────────────────────────────────────────
    heading("11. No-evidence gate (ST_13)");
    console.log(
      "  [skip] lives in ragService.chat(), which needs PostgreSQL + pgvector; " +
        "the gate returns before the provider call, so this harness cannot reach it."
    );

    // 12 ── concurrency ────────────────────────────────────────────────────────────────────
    heading("12. Ten parallel chats with Modal down -> no cross-request bleed");
    configure({ modal: modal.url, oracle: oracle.url, cooldownMs: 60_000 });
    modal.behaviour = "503";
    oracle.behaviour = "ok";
    modal.requests = 0;
    {
      const results = await Promise.all(Array.from({ length: 10 }, () => call()));
      check(
        "every request answered by Oracle",
        results.every((result) => result.provider === "self_hosted")
      );
      check(
        "every request has both attempts",
        results.every((result) => result.attempts.length === 2)
      );
      check(
        "each Modal attempt classified",
        results.every(
          (result) =>
            result.attempts[0]?.provider === "modal" &&
            ["http_5xx", "breaker_open"].includes(result.attempts[0]?.reason ?? "")
        ),
        JSON.stringify(results.map((result) => result.attempts[0]?.reason))
      );
      check("breaker ended open", llmProviderService.circuitBreakerState() === "open");

      // All ten requests were already in flight before any failure was recorded, so all ten
      // legitimately reached Modal. The breaker only gates the next request after the burst.
      const afterBurst = await call();
      check("next request skips Modal", modal.requests === 10, `requests=${modal.requests}`);
      check(
        "next request still answered by Oracle",
        afterBurst.provider === "self_hosted",
        afterBurst.provider
      );
      check(
        "skip reason is breaker_open",
        afterBurst.attempts[0]?.reason === "breaker_open",
        JSON.stringify(afterBurst.attempts[0])
      );
    }

    // 13 ── edge auth ──────────────────────────────────────────────────────────────────────
    heading("13. Proxy credentials are actually sent (live 401 needs a real deployment)");
    configure({ modal: modal.url, oracle: oracle.url });
    modal.behaviour = "ok";
    modal.requests = 0;
    {
      await call();
      check(
        "Modal-Key header sent",
        modal.lastHeaders["modal-key"] === PROXY_TOKEN_ID,
        JSON.stringify(Object.keys(modal.lastHeaders))
      );
      check("Modal-Secret header sent", modal.lastHeaders["modal-secret"] === PROXY_TOKEN_SECRET);
      console.log(
        "  [skip] the edge's own 401 for missing credentials can only be observed against the " +
          "deployed endpoint (see MODAL.md -> Step 4)."
      );
    }

    // 14 ── secrets in logs ────────────────────────────────────────────────────────────────
    heading("14. Log hygiene across every run above");
    {
      const joined = captured.join("\n");
      check("proxy token id never logged", !joined.includes(PROXY_TOKEN_ID));
      check("proxy token secret never logged", !joined.includes(PROXY_TOKEN_SECRET));
      check("prompt text never logged", !joined.includes(PROMPT_MARKER));
      check("pipeline line present", joined.includes("LLM pipeline:"));
    }
  } finally {
    await modal.close();
    await oracle.close();
  }

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures > 0) {
    console.error(`${failures} failing check(s)`);
    process.exitCode = 1;
  }
}

await main();
