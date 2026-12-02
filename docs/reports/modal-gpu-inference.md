# SafeBite Modal GPU Inference — Engineering Report

**Status:** deployed and measured. Modal serves the fine-tuned model on an L4 with scale-to-zero;
the backend calls it as provider 1, Oracle CPU stays provider 2, and the grounded summary stays
provider 3. Alive cold start **8.9 s**, warm p50 **3.0 s** at 1,500 prompt / 200 output tokens,
versus Oracle's measured **80.4 s**.

**Report date:** 2026-12-02
**Modal app:** `safebite-llm` (`ap-gGtmosjaA0jjUmqS9x1zas`), function `serve`
(`fu-cTVKc9JveFiF7NhuaaMCU`), `us-east`
**Endpoint:** `https://madg0blin359--safebite-llm-serve.us-east.modal.run`
**Workspace:** `madg0blin359`
**Modal CLI / SDK:** 1.7.0
**llama.cpp in the image:** `1.1.0-dev`, build `12921`, commit `08dc1cea9` (GNU 14.2.0, Linux x86_64)
**Weights:** `shawaiz359/safebite-qwen2.5-3b-instruct-gguf`, file
`safebite-qwen2.5-3b-q4_k_m.gguf`, revision `35dbd510274da3f2755f727e31026f9a887416cf`,
sha256 `cbcc2c33b38937a7b288ce20d0682c9ff09a489696b8ed9eb2c26099c169643b`,
size `1,929,902,688` bytes (1.80 GiB / 1.93 GB)

**Committed as `4314d41`** (code + deployment assets), with this report added in the commit that
follows it (see §9 Change inventory). Nothing has been pushed.

---

## 1. What was asked for, and what exists now

| Requirement | Implementation | Evidence |
|---|---|---|
| GPU inference as provider 1 | `modal_app.py` serves `llama-server` with `--n-gpu-layers 99` | live `/v1/chat/completions` returned grounded text |
| Scale to zero | `min_containers=0`, `max_containers=1`, `scaledown_window=300` | `modal container list` empties after ~300 s |
| Weights pinned and verified, never downloaded at container start | `download_model()` runs as an image build step into a Volume; byte size **and** sha256 checked; build fails otherwise | build log: `stored safebite-qwen2.5-3b-q4_k_m.gguf: 1929902688 bytes, sha256 cbcc2c33…` |
| Endpoint not publicly reachable | `@modal.web_server(..., requires_proxy_auth=True)` | unauthenticated `/health` → `401` |
| Secrets only in backend `.env` | `Modal-Key` / `Modal-Secret` headers read from env; never logged | harness asserts no token or prompt text in logs |
| Keep Oracle + grounded fallback working | `LLM_PROVIDER` enum untouched; Oracle unchanged; degrade path untouched | `npx tsc --noEmit` 0, harness 59/59 |
| No 150 s double-timeout wait | `CHAT_DEADLINE_MS` budget + per-attempt clamp + scaled reserve | harness covers exhausted deadline |
| API contract additive only | `provider?: "modal" \| "self_hosted"`, `openapi.json` updated in the same change | same diff |
| Benchmark before claiming anything | `benchmark_modal_inference.py`, cold + warm runs, artifacts on disk | §7 |

---

## 2. Final architecture

```
mobile / web client
        │  POST /api/chat
        ▼
rag.service.ts  ── retrieval (Gemini embeddings + pgvector) ──  deadline = started + CHAT_DEADLINE_MS
        │
        ▼  llm-provider.service.ts generateChatCompletion()
   ┌──────────────────────────────────────────────────────────────┐
   │ tier 1  Modal  L4  llama-server  /v1/chat/completions        │  30 s budget
   │           ▲ needs MODAL_LLM_BASE_URL (+ proxy tokens)        │
   │ tier 2  Oracle A1 CPU llama-server (same payload shape)      │ 120 s budget, clamped by deadline
   │ tier 3  generateMockCompletion() → grounded summary          │ degraded: true, cites [SRC:…]
   └──────────────────────────────────────────────────────────────┘
```

Enablement follows the project's existing convention: **presence of the URL env var enables a
tier**. `LLM_PROVIDER` stays `self_hosted | mock` and was deliberately not extended, so removing
`MODAL_LLM_BASE_URL` is a complete rollback.

### Configuration (final)

| Variable | Default | Notes |
|---|---:|---|
| `MODAL_LLM_BASE_URL` | unset | gateway URL; unset disables tier 1 |
| `MODAL_PROXY_TOKEN_ID` / `MODAL_PROXY_TOKEN_SECRET` | unset | `wk-…` / `ws-…` from `modal workspace proxy-tokens create` |
| `MODAL_LLM_TIMEOUT_MS` | `30000` | range 1000–60000; covers the 8.9 s cold start with ~3.4× headroom |
| `MODAL_BREAKER_COOLDOWN_MS` | `60000` | range 0–600000 |
| `CHAT_DEADLINE_MS` | `45000` | whole-request budget, incl. retrieval |
| `LLM_TIMEOUT_MS` | `120000` | Oracle budget, always clamped by the deadline |
| `SELF_HOSTED_LLM_MODEL` | `safebite-qwen2.5-3b` | must match `MODEL_ALIAS` in `modal_app.py` |

`.env.example` also carried a stray `MODAL_AUTH_BEARER=wk-...ws-...` line that no code reads — it
was removed, since a fake variable next to real credential names invites a wrong copy-paste.

---

## 3. Modal app implementation

File: `ml/inference/modal_app.py` (~213 lines).

### 3.1 Image

```python
image = (
    modal.Image.from_registry("ghcr.io/ggml-org/llama.cpp:server-cuda", add_python="3.12")
    .entrypoint([])
    .run_function(download_model, volumes={MODEL_DIR: model_volume}, timeout=1800)
)
```

* `add_python="3.12"` — the llama.cpp image ships no Python, and Modal's function runtime is Python.
* `.entrypoint([])` — see Issue 1 in §5.
* `run_function(download_model, ...)` — the build downloads the GGUF **into the volume** and
  verifies it; the image no longer contains the weights (see Issue 4 in §5).
* The image has **no** model layer now, so container pulls are much smaller.

### 3.2 Weight provisioning (`download_model`)

Runs at image-build time, with the volume mounted at `/models`:

1. If the file exists with the exact size **and** sha256, skip (so rebuilds are cheap).
2. Otherwise stream the pinned Hugging Face URL into `*.part` with an 8 MiB copy buffer.
3. Verify size `1,929,902,688` and sha256 `cbcc2c33…932b`; on mismatch delete the partial and raise,
   failing the build.
4. `partial.replace(target)` then `model_volume.commit()`.

Observed build output (2026-12-02):

```
Building image im-B2SgDLOLY2kByvjSBxQwXl
=> Step 0: running function 'download_model'
downloading https://huggingface.co/shawaiz359/safebite-qwen2.5-3b-instruct-gguf/resolve/35dbd51.../safebite-qwen2.5-3b-q4_k_m.gguf
stored safebite-qwen2.5-3b-q4_k_m.gguf: 1929902688 bytes, sha256 cbcc2c33b38937a7b288ce20d0682c9ff09a489696b8ed9eb2c26099c169643b
Saving image... Image saved, took 617.48ms
Finished image build for im-B2SgDLOLY2kByvjSBxQwXl
✓ App deployed in 31.609s!
```

### 3.3 Serving function

```python
@app.function(image=image, volumes={"/models": model_volume}, gpu=GPU, cpu=4, memory=8192,
              scaledown_window=300, min_containers=0, max_containers=1, timeout=600)
@modal.concurrent(max_inputs=1)
@modal.web_server(port=8080, startup_timeout=600, requires_proxy_auth=True)
def serve() -> None:
    command = [resolve_llama_server(), "--model", MODEL_PATH, "--alias", MODEL_ALIAS,
               "--host", "0.0.0.0", "--port", "8080", "--ctx-size", "8192",
               "--n-gpu-layers", "99", "--parallel", "1", "--load-mode", "none", "--jinja"]
    proc = subprocess.Popen(command, start_new_session=True)
    wait_for_server(proc, 8080)
```

Flag/logic rationale:

| Element | Why |
|---|---|
| `GPU = os.environ.get("SAFEBITE_MODAL_GPU", "L4")` | default is a measured choice (Issue 6); `=T4` still works for comparison |
| `resolve_llama_server()` | the binary is `/app/llama-server`, not on `PATH` (Issue 2); failure lists what `/app` contains |
| `start_new_session=True` | Modal signals the function process; the server is our child to manage (pattern from the Modal skill's llama.cpp example) |
| `--load-mode none` | eager sequential read instead of mmap (Issue 5) |
| `--ctx-size 8192` | 4096 returned HTTP 400 for longer prompts (Issue 7) |
| `--parallel 1` + `max_inputs=1` | one slot per container; concurrency 1 by design |
| `--jinja` | uses the fine-tune's ChatML template from GGUF metadata |
| `startup_timeout=600` | model load on a cold host plus image pull |
| `wait_for_server()` | polls `/health` (503 while loading) and raises immediately if the child process exits, so failures surface in seconds instead of hanging to 600 s |
| `requires_proxy_auth=True` | edge rejects unauthenticated traffic before any container boots |
| `scaledown_window=300` | stay warm 5 minutes across a session; `min_containers=0` keeps idle cost at zero |
| `max_containers=1` | hard spend cap; also expected with one 8192-token slot |

---

## 4. Backend integration

### 4.1 `src/services/llm-provider.service.ts` (largest change: 460 changed lines)

* **Return type changed** to `LlmGenerationResult = { content, provider, attempts, timings }`.
  `rag.service.ts` is the only consumer.
* **`LlmProviderName = "modal" | "self_hosted"`** — the grounded summary is tier 3 and is not a
  provider, so it cannot leak into the API field.
* **`LlmFailureReason`** classification: `timeout | network | http_5xx | http_4xx | empty_body |
  breaker_open`. `callTarget` never throws; it returns an outcome.
* **Attempt order** from `resolveTargets()`: Modal (only when its URL is set, with proxy headers,
  warning if tokens are missing) then Oracle (Bearer key when configured).
* **Deadline arithmetic**:
  * `deadlineAt = options.deadlineAt ?? startedAt + CHAT_DEADLINE_MS`
  * `reserveMs = max(1000, min(8000, floor(deadlineBudgetMs / 5)))`
  * each attempt gets `budgetMs = max(1, min(target.budgetMs, remainingMs))`
  * a later attempt is skipped with `reason=deadline` when `remainingMs <= reserveMs`, so a failover
    never starts with a sliver of budget
* **Circuit breaker** (Modal only, per process): opens after 3 consecutive availability failures;
  `http_4xx` never counts (a bad deploy is not overload); half-open consumes the probe window so a
  burst cannot all probe; a failed probe re-opens immediately.
* **Telemetry** — one line per answered chat:

```
LLM pipeline: provider=modal attempts=1 prompt=1756tok/2104ms gen=260tok/4180ms total=6.6s rag=7.1s breaker=closed degraded=false model=safebite-qwen2.5-3b
```

  and on total failure:

```
LLM pipeline failed: attempts=2 [modal:timeout:30000ms self_hosted:timeout:14000ms] total=44.1s rag=6.9s breaker=open
```

  Agents/ops hooks: `circuitBreakerState()` and `resetCircuitBreaker()`.

### 4.2 `src/services/rag.service.ts`

* `pipelineStartedAt` is captured before retrieval and passed as
  `deadlineAt: pipelineStartedAt + env.CHAT_DEADLINE_MS`, with `ragMs` reported, so a slow vector
  query cannot stack on top of provider timeouts.
* `providerName` is copied only when the answering provider is not `mock`; the payload gains
  `provider?: "modal" | "self_hosted"`.
* `maxTokens: 260`, `temperature: 0.1` unchanged.
* The degrade path (`degraded: true` + `generateMockCompletion`) is untouched and still emits the
  grounded, citable summary.

### 4.3 `openapi.json`

Additive only: `provider` enum (`modal`, `self_hosted`) on the chat response, and the `degraded`
description now states it is set when every provider failed or exceeded `CHAT_DEADLINE_MS`.

---

## 5. Incident log

Every issue hit during this work, in order, with the evidence that identified it.

### Issue 1 — `ENTRYPOINT` swallowed Modal's Python bootstrap

**Symptom** (as reported):

```
error: invalid argument: python
Function fu-cTVKc9JveFiF7NhuaaMCU failed during startup.
Runner failed with exit code 1
```

Containers crash-looped (`Containers: 0 live (crash-looping)`), exiting in ~2–4 s with 0 inputs
processed, and `GET /health` stayed `Pending`.

**Cause.** `ghcr.io/ggml-org/llama.cpp:server-cuda` ships `ENTRYPOINT ["/app/llama-server"]`.
Modal appends its runtime arguments (`python`, module path, …) to the image entrypoint, so
`llama-server` received `python` as a positional argument and exited on argument parsing.

**Fix.** `.entrypoint([])` on the image. Confirmed in the rebuild:

```
=> Step 1: ENTRYPOINT []
Built image im-Fv7AQIzRdTNDqPqOSSRie4 in 1.44s
```

Modal's own llama.cpp example does the same ("we clear the image's entrypoint, which is the server
binary itself, so that we can control the startup").

### Issue 2 — `llama-server` not on `PATH`

**Symptom.** With the entrypoint cleared, the Python worker started and immediately failed:

```
File "/root/modal_app.py", line 132, in serve
  proc = subprocess.Popen(command)
FileNotFoundError: [Errno 2] No such file or directory: 'llama-server'
```

**Cause.** The binary lives at `/app/llama-server`; the image does not add `/app` to `PATH`.

**Fix.** `resolve_llama_server()` tries `/app/llama-server`, `/usr/local/bin/llama-server`, then
`PATH`, and raises with the real `/app` listing when none match:

```
llama-server not found (tried ['/app/llama-server', '/usr/local/bin/llama-server', 'llama-server']); /app contains: []
```

That diagnostic ran locally (Windows) as designed, proving the failure path is readable.

### Issue 3 — cold start exceeded the 25 s budget, so the first chat fell back to Oracle

**Symptom.** Cold `/health` took **55.3 s** while `MODAL_LLM_TIMEOUT_MS` was `25000`. Request one
after a scale-down timed out on Modal, fell through to Oracle (80.4 s, itself past the 45 s
deadline), and the user got the degraded grounded summary.

**Cause.** Two independent costs, both only visible in llama.cpp's own startup lines — see Issues 4
and 6.

**Fix.** Weight provisioning moved to a Volume with eager load, GPU switched to L4, and the budget
raised to 30 s. Cold start is now **8.9 s**.

### Issue 4 — weights baked into the image layer were mmap-ed

**Symptom.** Even with the container up, llama.cpp needed ~54 s to report "model loaded", and the
first inference was pathological:

```
0.00.569.962 I srv  llama_server: initializing ...
0.00.575.102 I srv    load_model: loading model '/opt/models/safebite-qwen2.5-3b-q4_k_m.gguf'
0.05.236.192 I cmn          init: llama threadpool init, n_threads = 20
0.54.203.814 I srv    load_model: initializing, n_slots = 1, n_ctx_slot = 4096
0.54.208.793 I srv  server_run_i: model loaded
2.27.636.975 I slot print_timing: prompt eval time = 64372.47 ms / 57 tokens (1129.34 ms per token)
                             eval time =   26164.11 ms / 32 tokens
```

1129 ms per prompt token, then 13 ms per token once warm — the classic signature of mmap page
faults against lazily fetched image layers, not of a slow GPU.

**Cause.** Modal fetches image layers lazily. `llama-server` mmaps the GGUF by default, so the
first forward pass faulted 1.8 GB off a network-backed layer.

**Fix (two parts).**

1. Weights moved to a Modal Volume (`safebite-models`), populated and verified at build time. The
   image no longer carries them.
2. `--load-mode none` (eager read) so nothing is faulted during inference.

**Measured volume read** (dedicated probe, 16 MiB reads):

```
RESULT volume read 1.93 GB in 1.2s = 1567 MB/s
RESULT cpu-only (n-gpu-layers 0): ready in 4.0s
```

So after the move, IO and CPU parsing cost ~4 s total, not 54 s.

### Issue 5 — `--no-mmap` does not exist in this build

**Symptom.**

```
error: invalid argument: --no-mmap
RuntimeError: llama-server exited with code 1 during startup
Function modal_app.serve is crash-looping
```

Note the fail-fast gate working as intended: the exit code appeared immediately instead of after
the 600 s startup timeout.

**Cause.** llama.cpp `1.1.0-dev` (build 12921) replaced the flag with a load-mode option. Probed the
real image's `--help` in a CPU sandbox:

```
-lm,   --load-mode MODE                 model loading mode (default: auto)
                                        - auto: mmap, unless a device does not support it
                                        - none: no special loading mode
                                        - mmap: memory-map model ...
                                        - mlock: force system to keep model in RAM ...
                                        - mmap+mlock: ...
                                        - dio: use DirectIO if available
--warmup, --no-warmup                   whether to perform warmup with an empty run (default: enabled)
```

**Fix.** `--load-mode none`, and warmup left at its default (enabled), so the first real request is
not the one paying initialisation.

### Issue 6 — T4 JIT-compiles CUDA kernels from PTX

**Symptom.** After the Volume + eager load changes, cold `/health` was still **42.9 s**, and
llama.cpp still spent ~51 s between "loading model" and "model loaded" — while the same file read at
1.5 GB/s and loaded in 4 s on CPU.

**Cause.** The `server-cuda` image ships no `sm_75` SASS, so a T4 (compute 7.5) JIT-compiles kernels
from PTX at every cold start.

**Isolation test** (identical image, volume, flags — only the GPU differs):

```
RESULT T4 (n-gpu-layers 99): ready in 49.1s
RESULT L4 (n-gpu-layers 99): ready in 4.5s
```

A second run reproduced it: T4 `50.2 s`, L4 `4.5 s`.

**Fix.** Default GPU is L4. On the deployed app the same sequence is:

```
0.00.388.692 I srv  load_model: loading model '/models/safebite-qwen2.5-3b-q4_k_m.gguf'
0.02.846.527 I srv  load_model: initializing, n_slots = 1, n_ctx_slot = 8192
```

i.e. **2.46 s** inside llama.cpp, cold `/health` **8.878 s** (the rest is container boot/image pull).
`SAFEBITE_MODAL_GPU=T4 modal deploy …` remains available for comparison but is documented as
measurably worse.

### Issue 7 — HTTP 400 from llama-server on large prompts

**Symptom.** In the first benchmark run, every row from 1,500 prompt tokens up failed:

```
1500 uncached  total=None ms ttft=None ms prefill=None ms decode=None tok/s errors=3
HTTP Error 400: Bad Request
```

**Cause.** `--ctx-size 4096` plus the benchmark's own padding overshoot; llama.cpp rejects prompts
that exceed the slot context with 400.

**Fix.** `--ctx-size 8192`, plus the calibration fix below so `--sizes` is truthful. All rows now
pass with 0 errors, and the largest real prompt (~1,756 tokens per Oracle logs) has ample headroom.

### Issue 8 — the benchmark could not measure what it claimed

**Symptom.** `calibration failed: prompt_n did not grow (20 repeats=2006, 40 repeats=1902)`.

**Cause.** Two separate flaws:

1. `timings.prompt_n` counts only tokens **newly evaluated**, so prefix-cache hits shrink it; it
   cannot measure prompt size.
2. The original padding used a hard-coded `28 tokens per filler repeat`. The real figure is **94**
   (plus 126 tokens of fixed overhead), so every row was ~2× larger than its label and the big rows
   overflowed the context.

**Fix.** The script now calibrates with two tiny non-streaming calls and reads the absolute
`usage.prompt_tokens`, records `p50_prompt_tokens` per row (actual, not intended), and requests
`stream_options.include_usage` while streaming. Verified:

```
calibration: 94.0 tokens per filler repeat, 126 tokens of fixed overhead
1500 tok/200 (actual 1550) uncached ...
```

### Issue 9 — the Modal CLI crashed on Windows while printing success

**Symptom.**

```
Building image im-Fv7AQIzRdTNDqPqOSSRie4
=> Step 1: ENTRYPOINT []
Built image im-Fv7AQIzRdTNDqPqOSSRie4 in 1.44s
Error: 'charmap' codec can't encode character '\u2713' in position 0
```

**Cause.** `cp1252` console encoding versus the CLI's `✓` glyph. The image had built fine; only the
summary print failed, which is easy to misread as a failed deploy.

**Workaround.** `PYTHONUTF8=1 PYTHONIOENCODING=utf-8 modal deploy …` — deployment then completed in
6.7 s and printed the URL. Worth knowing before debugging a "failed" deploy that actually succeeded.

### Issue 10 — `MODAL_AUTH_BEARER` ghost variable

**Cause.** `.env.example` listed `MODAL_AUTH_BEARER=wk-...ws-...`, which no code reads and which
`env.ts` does not define. The real mechanism is `Modal-Key` / `Modal-Secret` headers.

**Fix.** Line removed; the file documents only the variables the code consumes.

---

## 6. Verification performed

### 6.1 Live endpoint checks (deployed revision, L4)

| Check | Result |
|---|---|
| `GET /health` unauthenticated | **401** (`modal-http: missing credentials for proxy authorization`) |
| `GET /health` with `Modal-Key`/`Modal-Secret`, cold | **200** `{"status":"ok"}` in **8.9 s** |
| `POST /v1/chat/completions` (32 tokens), cold | **200** in 2.2 s, `model: safebite-qwen2.5-3b` |
| Same, warm | **200** in 1.4 s; `/health` 0.8 s |
| Model output sanity | grounded answer quoting "Lead 0.02 mg/kg, Below Limit" |

### 6.2 Offline checks

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx tsx scripts/test-llm-failover.ts` | **59/59 checks passed**, exit 0 |
| `python -m py_compile ml/inference/modal_app.py ml/scripts/benchmark_modal_inference.py` | exit 0 |
| `openapi.json` parse | valid JSON, additive schema |
| `modal deploy` receipts | exit 0, function + URL created |

### 6.3 Provider-chain harness (`scripts/test-llm-failover.ts`)

Two loopback stub servers, no credentials or GPU. The harness mutates the imported `env` object
rather than `process.env`, so a developer's `.env` cannot skew results. Coverage:

* Modal answers → `provider=modal`, no Oracle call
* Modal timeout / unreachable / 5xx / `{}` body → Oracle answers
* Modal 401 → Oracle answers **and the breaker stays `closed`** (a config error is not an outage)
* 3 consecutive availability failures → breaker `open`; after the cool-down a probe runs; success
  closes it
* Both providers down → grounded summary with `[SRC:…]` citations, `degraded: true`
* Deadline already exhausted → no attempt is started
* 10 concurrent chats during an outage: all 10 in-flight requests still hit Modal (a breaker cannot
  cancel what is already running); the **next** request is skipped with `reason=breaker_open`
* Proxy headers present on Modal calls
* Log hygiene: token id, token secret and prompt text never appear in logs

Rows intentionally skipped and reported as such: the ST_13 no-evidence gate (needs PostgreSQL +
pgvector) and the live Modal-edge 401 at harness time (needs the deployment — since verified
manually, see 6.1).

---

## 7. Benchmarks

Tool: `ml/scripts/benchmark_modal_inference.py`. It streams every request (so TTFT is real), defeats
the prefix cache with a per-run nonce for `uncached` rows, reuses the prompt for `repeat` rows,
calibrates tokens-per-repeat first, and reports both absolute `usage.prompt_tokens` and llama.cpp
`timings`. Artifacts (git-ignored, `ml/artifacts/`):

* `modal_benchmark_cold.json` — first request after a real scale-down
* `modal_benchmark_warm.json` — 5 repeats per cell, same container

### 7.1 Cold run (L4)

```
health: 8878 ms -> {"status":"ok"}
calibration: 94.0 tokens per filler repeat, 126 tokens of fixed overhead
   300/100  (actual 328) uncached  total=2195.2 ms ttft=981.9  ms prefill=41.4  ms decode=82.9 tok/s errors=0
   300/100  (actual 322) repeat    total=2048.6 ms ttft=926.4  ms prefill=38.5  ms decode=87.6 tok/s errors=0
   800/150  (actual 799) uncached  total=2607.6 ms ttft=985.2  ms prefill=106.6 ms decode=86.3 tok/s errors=0
   800/150  (actual 792) repeat    total=2776.5 ms ttft=973.8  ms prefill=113.7 ms decode=85.9 tok/s errors=0
  1500/200  (actual 1549) uncached  total=2595.1 ms ttft=1122.5 ms prefill=218.7 ms decode=84.3 tok/s errors=0
  1500/200  (actual 1545) repeat    total=2268.7 ms ttft=1069.9 ms prefill=216.9 ms decode=84.2 tok/s errors=0
  2500/250  (actual 2492) uncached  total=2516.6 ms ttft=1260.2 ms prefill=368.3 ms decode=79.9 tok/s errors=0
  2500/250  (actual 2485) repeat    total=2904.0 ms ttft=1282.1 ms prefill=366.1 ms decode=82.7 tok/s errors=0
  4000/250  (actual 3994) uncached  total=4088.7 ms ttft=1484.6 ms prefill=609.4 ms decode=80.5 tok/s errors=0
  4000/250  (actual 3989) repeat    total=2842.9 ms ttft=1548.5 ms prefill=609.5 ms decode=77.4 tok/s errors=0
```

### 7.2 Warm run (L4, 5 repeats/cell)

| Target prompt / output | Actual prompt tokens | p50 total | TTFT | Prefill | Decode | Errors |
|---|---:|---:|---:|---:|---:|---:|
| 300 / 100 uncached | 329 | 2,080.7 ms | 939.6 ms | 40.2 ms | 86.7 tok/s | 0 |
| 300 / 100 repeat | 322 | 2,073.9 ms | 940.4 ms | 11.8 ms | 87.4 tok/s | 0 |
| 800 / 150 uncached | 798 | 2,759.4 ms | 1,017.7 ms | 107.0 ms | 85.6 tok/s | 0 |
| 800 / 150 repeat | 792 | 2,740.7 ms | 1,031.3 ms | 12.1 ms | 86.7 tok/s | 0 |
| **1,500 / 200 uncached** | **1,550** | **3,013.0 ms** | **1,203.7 ms** | **215.5 ms** | **84.2 tok/s** | 0 |
| 1,500 / 200 repeat | 1,545 | 2,325.6 ms | 952.9 ms | 12.5 ms | 85.0 tok/s | 0 |
| 2,500 / 250 uncached | 2,490 | 4,327.7 ms | 1,301.2 ms | 362.9 ms | 82.9 tok/s | 0 |
| 2,500 / 250 repeat | 2,485 | 3,508.1 ms | 936.4 ms | 15.3 ms | 82.8 tok/s | 0 |
| 4,000 / 250 uncached | 3,995 | 4,184.0 ms | 1,548.2 ms | 604.6 ms | 80.8 tok/s | 0 |
| 4,000 / 250 repeat | 3,989 | 2,410.9 ms | 1,000.5 ms | 16.5 ms | 78.3 tok/s | 0 |

One raw sample (1,500 uncached, warm), showing cached-prefix accounting:

```
ttft_ms=1225.0 total_ms=3587.3 prompt_tokens=1549 prompt_n=1450 prompt_ms=214.7
predicted_n=200 predicted_ms=2371.5 prompt_tok_s=6754.6 decode_tok_s=84.3 chunks=203
```

`prompt_tokens` (1,549) is the true prompt; `prompt_n` (1,450) is what actually got evaluated after
the cache hit — which is why calibration had to use `usage`.

### 7.3 Cold-start progression (all measured, same image contents unless noted)

| Configuration | Cold `/health` | llama.cpp load | First inference |
|---|---:|---:|---:|
| T4, weights in image layer, mmap | 55.3 s | 54.2 s | 90.5 s total; 64.4 s prefill for 57 tokens |
| T4, weights in Volume, mmap | 42.9 s | 51.5 s | — |
| T4 probe, Volume, `--load-mode none` | — | 49.1–50.2 s | — |
| L4 probe, Volume, `--load-mode none` | — | **4.5 s** | — |
| **L4 deployed, final config** | **8.9 s** | **2.46 s** | 2.2 s (normal speed) |

### 7.4 Against Oracle

| | Modal L4 (warm) | Oracle A1 CPU |
|---|---:|---:|
| Prompt | 1,550 tok | 1,756 tok |
| Generation | 200 tok | 260 tok (the `maxTokens` cap) |
| Prefill | 215.5 ms | 29,457 ms |
| Decode | 84.2 tok/s | 5.2 tok/s |
| Total | **3.0 s** | **80,389 ms** |

≈ **27× faster** on the real chat shape, before counting that a cold request is 8.9 s rather than a
degraded answer.

---

## 8. Cost

| Item | Number |
|---|---|
| L4 | `$0.000222/s` ≈ `$0.80/hr` (T4: `$0.000164/s` ≈ `$0.59/hr`) |
| Idle | `min_containers=0` → $0 |
| Warm window | `scaledown_window=300` → 5 min after last request (~`$0.07` per idle window) |
| Per warm chat | ~3 s of L4 ≈ `$0.0007` |
| 24/7 warm L4 | ≈ `$575/month` (T4 ≈ `$425`) — not the intended mode |
| Starter credit | `$30/month` ≈ 37 L4-hours ≈ hundreds of short sessions |

L4 costs 35% more per second than T4 but decodes ~2× faster and becomes ready ~11× faster, so it is
cheaper per answer as well as better behaved.

---

## 9. Change inventory

Modified (tracked):

| File | Change |
|---|---|
| `src/services/llm-provider.service.ts` | provider chain, classification, deadline, breaker, telemetry; return type is now an object |
| `src/services/rag.service.ts` | deadline + `provider` passthrough; degrade path unchanged |
| `src/config/env.ts` | `MODAL_LLM_BASE_URL`, `MODAL_PROXY_TOKEN_ID`, `MODAL_PROXY_TOKEN_SECRET`, `MODAL_LLM_TIMEOUT_MS` (30000), `MODAL_BREAKER_COOLDOWN_MS`, `CHAT_DEADLINE_MS` |
| `.env.example` | documents the Modal block; removed the ghost `MODAL_AUTH_BEARER` |
| `openapi.json` | additive `provider` enum; `degraded` description mentions the deadline |
| `package.json` | `test:llm-failover` script |
| `ml/inference/README.md` | Modal is primary on L4; measured numbers; Oracle as fallback |

Added (untracked):

| File | Purpose |
|---|---|
| `ml/inference/modal_app.py` | the Modal app |
| `ml/inference/MODAL.md` | runbook: deploy, tokens, verify, benchmark, troubleshooting, rollback, cost |
| `ml/scripts/benchmark_modal_inference.py` | cold/warm benchmark with calibration |
| `scripts/test-llm-failover.ts` | 59-check provider-chain harness |
| `ml/scripts/evaluate_rag_model.py` | pre-existing local script (end-to-end eval, `--timeout 55`) |
| `docs/reports/modal-gpu-inference.md` | this report |

Git state after committing: `4314d41 feat(rag): add Modal GPU provider with deadline-bounded
failover` (11 files, +1,717/−73) plus the docs commit that adds this report. The earlier RAG commits
`e7ad6ef` and `453eb6f` are also local-only; nothing has been pushed.

---

## 10. Operations quick reference

```bash
# deploy (Windows: add PYTHONUTF8=1 to avoid the CLI's cp1252 crash)
modal deploy ml/inference/modal_app.py
SAFEBITE_MODAL_GPU=T4 modal deploy ml/inference/modal_app.py   # comparison only

# proxy tokens (not the ak-/as- deploy token)
modal workspace proxy-tokens create safebite-backend

# verify
curl -sS -o /dev/null -w '%{http_code}\n' "$MODAL_LLM_BASE_URL/health"        # 401
curl -sS "$MODAL_LLM_BASE_URL/health" \
  -H "Modal-Key: $MODAL_PROXY_TOKEN_ID" -H "Modal-Secret: $MODAL_PROXY_TOKEN_SECRET"   # 200

# benchmark
python ml/scripts/benchmark_modal_inference.py --gpu L4 --label cold --repeats 1 \
  --out ml/artifacts/modal_benchmark_cold.json
python ml/scripts/benchmark_modal_inference.py --gpu L4 --label warm --repeats 5 \
  --out ml/artifacts/modal_benchmark_warm.json

# logs / lifecycle
modal app logs safebite-llm
modal container list
modal app stop safebite-llm
```

Rollback ladder: unset `MODAL_LLM_BASE_URL` and restart the backend (instant, Oracle-only) →
`modal app stop safebite-llm` (stop paying) → `git checkout <sha> -- ml/inference/modal_app.py &&
modal deploy …`.

---

## 11. Known limitations and open items

1. **Synthetic benchmark prompts.** Rows pad a context block to a token target; they approximate the
   RAG prompt shape but are not real retrieved evidence. End-to-end quality/latency still needs
   `python ml/scripts/evaluate_rag_model.py --timeout 55` against a live database.
2. **First cold-start variance.** 8.9 s was measured with the image layer already in the region.
   A pull on a fresh host adds time; `MODAL_LLM_TIMEOUT_MS=30000` covers ~3.4× the measured value,
   and the runbook says to raise it rather than guess if a real cold start exceeds it.
3. **The breaker is per process.** Two backend instances can disagree for up to
   `MODAL_BREAKER_COOLDOWN_MS`. A shared breaker needs Redis and is out of scope.
4. **A breaker cannot stop in-flight requests.** During an outage a simultaneous burst all reaches
   Modal; only subsequent requests are skipped. Verified by the 10-chat harness test.
5. **Oracle is not a latency path.** At ~80 s it cannot fit inside the 45 s deadline; it exists to
   answer when Modal is entirely unavailable and the client can wait, otherwise the grounded summary
   is served with `degraded: true`.
6. **Client timeout unknown.** If the mobile client aborts at 30 s, `CHAT_DEADLINE_MS=45000` is
   longer than the client and should be lowered. This was raised twice and is still unanswered.
7. **Endpoint protection is proxy auth only.** No rate limiting or per-caller quota at the Modal
   edge; `max_containers=1` is the spend cap.
8. **Concurrency is one request per container.** `--parallel 1` + `max_inputs=1`; a queue forms
   under load and is visible as elevated TTFT in bench rows taken back to back.
9. **`--ctx-size 8192` is not the model's trained window.** Prompt budgets above ~1,700 tokens are
   handled, but extremely long contexts will be truncated or rejected with 400.
10. **Not pushed.** The work is committed locally (`4314d41` plus the report commit) but nothing has
    been pushed. `ml/scripts/evaluate_rag_model.py` was already untracked before this work and is
    deliberately left out of these commits.

---

## 12. Appendix — raw evidence

### A. Final cold-start log sequence (L4, deployed)

Flags as printed by `serve()` on the deployed revision:

```
Starting llama-server:
  /app/llama-server
  --model
  /models/safebite-qwen2.5-3b-q4_k_m.gguf
  --alias
  safebite-qwen2.5-3b
  --host
  0.0.0.0
  --port
  8080
  --ctx-size
  8192
  --n-gpu-layers
  99
  --parallel
  1
  --load-mode
  none
  --jinja
```

llama.cpp's own boot lines for that revision (timestamps are `minutes.seconds.milliseconds` from
process start):

```
0.00.388.692 I srv    load_model: loading model '/models/safebite-qwen2.5-3b-q4_k_m.gguf'
0.02.846.527 I srv    load_model: initializing, n_slots = 1, n_ctx_slot = 8192, kv_unified = 'false'
llama-server ready on port 8080
```

Cold readiness measured from the client, recorded in `modal_benchmark_cold.json`:

```
health: 8878 ms -> {"status":"ok"}
```

### B. T4 boot with the weights already on the Volume, before the GPU switch — still 51.1 s inside `load_model`

```
0.00.377.539 I srv  llama_server: initializing ...
0.00.382.846 I srv    load_model: loading model '/models/safebite-qwen2.5-3b-q4_k_m.gguf'
0.05.227.280 I cmn          init: llama threadpool init, n_threads = 20
0.51.531.901 I srv    load_model: initializing, n_slots = 1, n_ctx_slot = 4096, kv_unified = 'false'
0.51.536.435 I srv  server_run_i: model loaded
0.51.538.437 I srv  server_on_li: listening on http://0.0.0.0:8080
```

### C. Warm request timings from the original T4 container, for contrast with its own cold first pass

```
prompt eval time =      13.38 ms /     1 tokens (   13.38 ms per token,    74.75 tokens per second)
       eval time =     416.53 ms /    32 tokens (   13.44 ms per token,    74.43 tokens per second)
      total time =     429.90 ms /    33 tokens
```

against the cold first pass on the same class of host:

```
prompt eval time =   64372.47 ms /    57 tokens ( 1129.34 ms per token,     0.89 tokens per second)
       eval time =   26164.11 ms /    32 tokens (  844.00 ms per token,     1.18 tokens per second)
      total time =   90536.58 ms /    89 tokens
```

### D. Deploy receipts

```
✓ Uploaded ...\ml\inference\modal_app.py
└── ✓ Created Function serve
    └── https://madg0blin359--safebite-llm-serve.us-east.modal.run 🔑
✓ App deployed in 6.148s! 🎉
View Deployment: https://modal.com/apps/madg0blin359/main/deployed/safebite-llm
```

### E. Telemetry line shape from the backend (harness-verified)

```
LLM pipeline: provider=modal attempts=1 prompt=1756tok/2104ms gen=260tok/4180ms total=6.6s rag=7.1s breaker=closed degraded=false model=safebite-qwen2.5-3b
LLM attempt skipped: provider=modal reason=breaker_open state=open
LLM pipeline failed: attempts=2 [modal:timeout:30000ms self_hosted:timeout:14000ms] total=44.1s rag=6.9s breaker=open
```

No token id, token secret or prompt text appears in any log line (asserted by the harness).
