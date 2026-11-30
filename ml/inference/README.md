---
title: SafeBite Qwen2.5-3B RAG Inference
emoji: 🛡️
colorFrom: green
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# SafeBite Qwen2.5-3B Self-Hosted Inference Server

Serves SafeBite's fine-tuned `safebite-qwen2.5-3b-q4_k_m.gguf` (`1.80 GiB` Q4_K_M export from [`shawaiz359/safebite-qwen2.5-3b-instruct-gguf`](https://huggingface.co/shawaiz359/safebite-qwen2.5-3b-instruct-gguf)) via `ghcr.io/ggml-org/llama.cpp:server` on Hugging Face Spaces (`16 GB` CPU Basic).

## Deployment Steps (Hugging Face Docker Space)

1. Go to **Hugging Face Spaces -> Create new Space**:
   - **SDK:** `Docker` (Blank template)
   - **Hardware:** `CPU basic · 2 vCPU · 16 GB RAM` (Free)
   - **Visibility:** Public or Private (Space URL itself is protected by `LLAMA_API_KEY`)
2. Open **Space Settings -> Variables and secrets -> New secret**:
   - Name: `LLAMA_API_KEY`
   - Value: strong random bearer secret (set the same value as `SELF_HOSTED_LLM_API_KEY` in `SafeBite-Backend/.env`)
3. Push **both** files from this folder (`Dockerfile` and `README.md`) to the root of your Space repository.
4. Wait for the Docker build & startup (`Running` status), then verify:
   - `GET https://<your-space>.hf.space/health` -> `200 {"status":"ok"}`
   - `POST https://<your-space>.hf.space/v1/chat/completions` with `Authorization: Bearer <LLAMA_API_KEY>` and `"model": "safebite-qwen2.5-3b"`

## Key Runtime Flags

- `--ctx-size 4096 --parallel 1`: Reserves the full `4,096`-token KV cache for a single active prompt/response instead of dividing context capacity across multiple slots.
- `--cache-reuse 256`: Reuses KV prefix blocks across shared SafeBite system-prompt turns (`NFR-P-03` latency budget).
- `LLAMA_ARG_THREADS=2`: Matches free HF Space `2 vCPU` allocation without thread contention (override via Space Variables if upgrading hardware).
