# SafeBite GPU Inference on Modal (primary) with Oracle CPU (fallback)

Modal serves `safebite-qwen2.5-3b-q4_k_m.gguf` on an **L4** with scale-to-zero. The backend tries it
first, falls back to the Oracle CPU llama.cpp container (see `README.md` in this directory), and
then to the deterministic grounded summary inside `src/services/rag.service.ts`.

Weights live in the `safebite-models` Modal Volume, populated and sha256-verified at build time.

| Tier | Host | Timeout | Role |
|---:|---|---:|---|
| 1 | Modal, L4, `llama-server` | `MODAL_LLM_TIMEOUT_MS` (30 s) | Normal path |
| 2 | Oracle A1 CPU, `llama-server` | `LLM_TIMEOUT_MS` (120 s, clamped by the deadline) | Safety net |
| 3 | `generateMockCompletion` | none | Always available, `degraded: true` |

`CHAT_DEADLINE_MS` (45 s) is the whole-request budget. Two timeouts can never stack into a 150 s
wait: each attempt gets `min(its own budget, deadline remaining)`.

## Prerequisites

- A Modal account (Starter plan: $30/month of credits ≈ 37 L4-hours).
- Python 3.9+ on the machine that deploys (not the backend host).
- Nothing on the backend host beyond two URL/token environment variables.

```bash
python -m pip install modal
modal setup          # browser auth, writes ~/.modal.toml (ak-/as- deploy token)
```

## Step 1 — Deploy the app

The repo already pins the weights. Do not edit these unless you are rolling a new model:

```python
MODEL_REVISION = "35dbd510274da3f2755f727e31026f9a887416cf"
MODEL_SHA256   = "cbcc2c33b38937a7b288ce20d0682c9ff09a489696b8ed9eb2c26099c169643b"
MODEL_SIZE_BYTES = 1_929_902_688
```

```bash
modal deploy ml/inference/modal_app.py
# GPU swap without touching the code (a T4 is measurably worse, see below):
SAFEBITE_MODAL_GPU=T4 modal deploy ml/inference/modal_app.py
```

The build downloads the GGUF **once, at image build time**, into the `safebite-models` volume
(`download_model` runs as a `run_function` step) and fails the build unless both the byte size and
the sha256 match. No container start ever downloads weights, and there is no `main`/`latest`
revision or Hugging Face token (the repo is public). Keeping the 1.8 GiB out of the image matters:
image layers are fetched lazily, so weights baked into a layer cost tens of seconds of page faults
on the first forward pass. A volume read measures ~1.5 GB/s.

**Stay on L4.** The llama.cpp CUDA image ships no `sm_75` SASS, so a T4 JIT-compiles kernels from
PTX at load time: measured `49.1 s` to become ready versus `4.5 s` on L4 for identical weights.

Deploy prints the base URL, which looks like:

```
https://<workspace>--safebite-llm-serve.modal.run
```

## Step 2 — Lock the endpoint down

`modal_app.py` uses `requires_proxy_auth=True`, so Modal's edge rejects unauthenticated traffic
before any container boots. Create proxy tokens:

```bash
modal workspace proxy-tokens create safebite-backend
# -> token id:     wk-...
# -> token secret: ws-...
```

These are **not** the `ak-`/`as-` deploy token and they are the only Modal credential the backend
needs. They live in the backend's `.env`, never in the image, never in the repo, never in logs.

## Step 3 — Verify the deployment

```bash
export MODAL_LLM_BASE_URL="https://<workspace>--safebite-llm-serve.modal.run"
export MODAL_PROXY_TOKEN_ID="wk-..."
export MODAL_PROXY_TOKEN_SECRET="ws-..."

# 1. Unauthenticated must be refused (this is the security check, not an error).
curl -sS -o /dev/null -w '%{http_code}\n' "$MODAL_LLM_BASE_URL/health"     # expect 401

# 2. Authenticated readiness. First call also pays the cold start (~model load).
curl -sS "$MODAL_LLM_BASE_URL/health" \
  -H "Modal-Key: $MODAL_PROXY_TOKEN_ID" -H "Modal-Secret: $MODAL_PROXY_TOKEN_SECRET"

# 3. A real completion through the same payload shape the backend sends.
curl -sS "$MODAL_LLM_BASE_URL/v1/chat/completions" \
  -H "Content-Type: application/json" \
  -H "Modal-Key: $MODAL_PROXY_TOKEN_ID" -H "Modal-Secret: $MODAL_PROXY_TOKEN_SECRET" \
  -d '{"model":"safebite-qwen2.5-3b","max_tokens":40,"messages":[
       {"role":"system","content":"You are SafeBite Assistant."},
       {"role":"user","content":"[SAFEBITE_CONTEXT]\nLead 0.02 mg/kg, Below Limit [SRC:PRODUCT:S1]\n[/SAFEBITE_CONTEXT]\nIs S1 safe?"}]}'
```

Check in that answer that the model keeps the ChatML template (answers, not raw `<|im_start|>`
tokens) and keeps `[SRC:…]` tags intact.

Measured on 2026-12-02 (L4, after the startup fixes below): unauthenticated `/health` → `401`
immediately; authenticated `/health` → `200` in **8.9 s** from cold; warm `/health` ~1 s. The first
completion from cold runs at normal speed (~2 s), not the ~90 s a cold T4 needed. Judge cold start
with `--label cold` after a real scale-down, not from the first request you happen to send.

## Step 4 — Point the backend at it

Add to the backend `.env` (see `.env.example`):

```bash
MODAL_LLM_BASE_URL=https://<workspace>--safebite-llm-serve.modal.run
MODAL_PROXY_TOKEN_ID=wk-...
MODAL_PROXY_TOKEN_SECRET=ws-...
MODAL_LLM_TIMEOUT_MS=30000
MODAL_BREAKER_COOLDOWN_MS=60000
CHAT_DEADLINE_MS=45000
```

Keep `LLM_PROVIDER` and `SELF_HOSTED_LLM_*` exactly as they are — Oracle stays configured as the
fallback. Restart the backend, then:

```bash
curl -sS -X POST http://127.0.0.1:3000/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"Is SafeBite Juice S1 safe for lead?"}' | jq '.data.provider, .data.degraded'
```

Expected: `"modal"` and `null`. Logs show one line per chat:

```
LLM pipeline: provider=modal attempts=1 prompt=1756tok/2104ms gen=260tok/4180ms total=6.6s rag=7.1s breaker=closed degraded=false model=safebite-qwen2.5-3b
```

Unsetting `MODAL_LLM_BASE_URL` and restarting is a complete rollback to Oracle-only.

## Step 5 — Benchmark it (do this before claiming any speedup)

```bash
# Cold: wait past scaledown_window (300 s) first, or redeploy.
python ml/scripts/benchmark_modal_inference.py --gpu L4 --label cold --repeats 1 \
  --out ml/artifacts/modal_benchmark_cold.json
# Warm: same container still alive.
python ml/scripts/benchmark_modal_inference.py --gpu L4 --label warm --repeats 5 \
  --out ml/artifacts/modal_benchmark_warm.json
```

It streams every request (so TTFT is real), defeats the prefix cache with a per-run nonce for the
`uncached` rows, reuses the prompt for the `repeat` rows, and records both the absolute prompt size
(`usage.prompt_tokens`, cache hits included) and llama.cpp's `timings`. `--sizes` is honest: the
script calibrates tokens-per-filler-repeat with two tiny calls first, so a `1500` row really is
~1,550 prompt tokens (the old fixed estimate was ~2x off and pushed rows past `--ctx-size`).
Results go to `ml/artifacts/` (git-ignored). Oracle's measured baseline is 80.4 s total with
29.5 s of prefill.

Measured 2026-12-02, L4, `--ctx-size 8192`, GGUF `1,929,902,688` bytes (`cbcc2c33…`):

| Prompt / output | Warm p50 total | TTFT | Prefill | Decode |
|---|---:|---:|---:|---:|
| 300 / 100 | 2.1 s | 0.94 s | 40 ms | 87 tok/s |
| 800 / 150 | 2.8 s | 1.02 s | 107 ms | 86 tok/s |
| 1,500 / 200 | 3.0 s | 1.20 s | 216 ms | 84 tok/s |
| 2,500 / 250 | 4.3 s | 1.30 s | 363 ms | 83 tok/s |
| 4,000 / 250 | 4.2 s | 1.55 s | 605 ms | 81 tok/s |

Cold start in the same session: `8.9 s` to `200` on `/health`, first request already at warm speed
(2.2 s). Zero errors in every row. The real chat prompt is ~1,756 tokens with `maxTokens: 260`,
i.e. ~3 s against Oracle's 80.4 s.

End-to-end (whole RAG pipeline, including retrieval) is a different measurement:

```bash
python ml/scripts/evaluate_rag_model.py --timeout 55
```

## Failure tests

The provider chain is covered without any credentials or GPU:

```bash
npx tsx scripts/test-llm-failover.ts      # or: npm run test:llm-failover
npx tsc --noEmit
```

The harness runs two local stub servers and covers: Modal OK, timeout, unreachable, 401 (breaker
must stay closed), 5xx, `{}` body, breaker opening after 3 failures, breaker recovering after the
cool-down, Oracle-only, both-down degradation with citations, exhausted deadline, 10 concurrent
chats, proxy headers, and log hygiene (no token, no prompt text). Two matrix rows need real
infrastructure and are skipped with a message: the ST_13 no-evidence gate (needs PostgreSQL +
pgvector) and the live 401 from Modal's edge (needs the deployment).

## Troubleshooting

| Symptom | Meaning | Fix |
|---|---|---|
| `error: invalid argument: python` then `Function ... failed during startup`, containers crash-looping | The image's inherited `ENTRYPOINT` (`llama-server`) swallowed Modal's Python bootstrap arguments | `modal_app.py` must keep `.entrypoint([])` on the `from_registry` image. Clearing it is what lets Modal start its worker; `serve()` starts the server. |
| `FileNotFoundError: ... No such file or directory: 'llama-server'` | The llama.cpp image keeps the binary at `/app/llama-server`; it is not on `PATH` | `resolve_llama_server()` looks for `/app/llama-server` first. If the upstream image ever moves it, the raised error lists what `/app` actually contains. |
| `401 modal-http: missing credentials for proxy authorization` in backend logs at `error` | Wrong or missing proxy token, or `MODAL_LLM_BASE_URL` points at a different workspace | Re-run `modal workspace proxy-tokens create`; check both `MODAL_PROXY_TOKEN_*` values. The breaker deliberately does **not** open on 401. |
| First request after idle is slow, later ones fast | Cold start: container boot + weights read from the volume (L4: ~9 s) | Measure it (`--label cold`). If it ever exceeds `MODAL_LLM_TIMEOUT_MS` (30 s), raise that budget rather than guessing. |
| Cold start ~50 s instead of ~9 s | Running on a T4: the image has no `sm_75` SASS, so kernels JIT from PTX at load | Deploy with the default L4 (`SAFEBITE_MODAL_GPU` unset): 49.1 s vs 4.5 s to load identical weights. |
| `error: invalid argument: --no-mmap` | This llama.cpp build (1.1.0-dev) replaced `--no-mmap` with `--load-mode` | Use `--load-mode none` to read weights eagerly instead of mmap-ing them. |
| `generation 260 tok` every time | `maxTokens: 260` in `rag.service.ts` is the cap, answers may be truncated | Separate change; raise the cap together with `--ctx-size`. |
| `http_4xx` with a context error | Prompt exceeded `--ctx-size 8192` | Trim context blocks in `buildProductContextBlock`, or raise `--ctx-size` (VRAM permitting). |
| Requests queue instead of running in parallel | `max_inputs=1` + `--parallel 1`: one slot per container, by design | Expected. Raise `max_containers`/concurrency only after measuring VRAM headroom. |
| `reason=breaker_open` in logs | 3 consecutive availability failures | Wait `MODAL_BREAKER_COOLDOWN_MS`; the next request probes. `modal app logs safebite-llm`. |
| Everything degrades at once | Modal down and the 45 s deadline is shorter than Oracle's ~80 s | Expected by design; Oracle is a safety net, not a latency path. |

The breaker is per-process: with two backend instances they can disagree for up to
`MODAL_BREAKER_COOLDOWN_MS`. A shared breaker would need Redis and is out of scope.

## Model update

1. Upload the new GGUF to Hugging Face and note the commit sha and the file's sha256
   (`curl -sIL <resolve-url> | grep -i x-linked-etag`).
2. Bump `MODEL_REVISION`, `MODEL_SHA256` and `MODEL_SIZE_BYTES` in `modal_app.py`.
3. `modal deploy ml/inference/modal_app.py`. The build re-downloads into the volume, verifies both
   checks, and commits it (`download_model` skips a file that already matches). Then repeat
   Steps 3–5.
4. Update Oracle's model file too, or the two tiers will answer differently.

## Rollback

| Goal | Action |
|---|---|
| Stop paying for GPU, keep Oracle | Unset `MODAL_LLM_BASE_URL`, restart the backend (fastest, no redeploy) |
| Take the app offline | `modal app stop safebite-llm` |
| Revert a bad app revision | `git checkout <sha> -- ml/inference/modal_app.py && modal deploy ml/inference/modal_app.py` |

## Cost

L4 is `$0.000222/s` (≈ `$0.80/hr`) while a container is running — 35% more per second than a T4
(`$0.000164/s`), but ~2x the decode rate and ~11x faster to become ready, so it is cheaper per
answer. `min_containers=0` means idle costs nothing; `scaledown_window=300` keeps it warm for 5
minutes after the last request, so a short session costs a few cents. `max_containers=1` caps
spend. Starter's $30/month ≈ 37 L4-hours ≈ hundreds of short sessions — but *not* a 24/7 warm GPU
(that is ≈ $580/month).
