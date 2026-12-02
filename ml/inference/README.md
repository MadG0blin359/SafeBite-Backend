# SafeBite Qwen2.5-3B Inference Servers

Two hosts serve the same fine-tuned weights:

| Host | File | Role |
|---|---|---|
| **Modal, L4 GPU** (scale-to-zero) | `modal_app.py` — see [MODAL.md](MODAL.md) | **Primary.** Tried first. |
| **Oracle Cloud Always Free, ARM64 CPU** | `docker-compose.yml` (this file) | **Fallback.** Used when Modal is unavailable or over its 30 s budget. |

When both fail the backend serves the deterministic grounded summary (`degraded: true`), which
keeps the `[SRC:…]` citations. The whole chain is bounded by `CHAT_DEADLINE_MS` (45 s).

Measured on the L4 (`--ctx-size 8192`): warm p50 3.0 s at 1,500 prompt / 200 output tokens
(84 tok/s decode), 4.2 s at 4,000 / 250, and an 8.9 s cold start — against Oracle's 80.4 s for the
same kind of answer. Weights are loaded from the `safebite-models` volume, not from the image layer.

## Oracle Cloud Free Tier ARM64

Serves SafeBite's fine-tuned `safebite-qwen2.5-3b-q4_k_m.gguf` (`1.80 GiB` Q4_K_M export from [`shawaiz359/safebite-qwen2.5-3b-instruct-gguf`](https://huggingface.co/shawaiz359/safebite-qwen2.5-3b-instruct-gguf)) via `ghcr.io/ggml-org/llama.cpp:server` (`linux/arm64`) on Oracle Cloud Always Free (`VM.Standard.A1.Flex`, `2 OCPU`, `12 GB RAM`, `Ubuntu 20.04`).

Measured on this host: `80,389 ms` per grounded answer (`prompt 1756 tok / 29,457 ms`, `generation 260 tok / 50,185 ms`) — which is why it is a safety net rather than the latency path.

### Deployment Steps

1. **Open Firewalls:**
   - **Oracle VCN Security List:** Allow TCP ingress on port `7860` from your backend IP (or test CIDR).
   - **Ubuntu `iptables`:** Permit TCP `7860` before the default `REJECT` rule and persist via `netfilter-persistent`.
2. **Download Model Once (`1.93 GB`):**
   ```bash
   mkdir -p models
   curl -fSL "https://huggingface.co/shawaiz359/safebite-qwen2.5-3b-instruct-gguf/resolve/main/safebite-qwen2.5-3b-q4_k_m.gguf" \
     -o models/safebite-qwen2.5-3b-q4_k_m.gguf
   chmod 644 models/safebite-qwen2.5-3b-q4_k_m.gguf
   ```
3. **Start Inference Container:**
   ```bash
   LLAMA_API_KEY="your-strong-secret-key" docker compose up -d
   ```
4. **Verify:**
   - `GET http://<VM_PUBLIC_IP>:7860/health` -> `{"status":"ok"}`
   - `POST http://<VM_PUBLIC_IP>:7860/v1/chat/completions` with `Authorization: Bearer <LLAMA_API_KEY>` and `"model": "safebite-qwen2.5-3b"`.
