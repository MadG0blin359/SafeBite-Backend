# SafeBite Qwen2.5-3B Self-Hosted Inference Server (Oracle Cloud Free Tier ARM64)

Serves SafeBite's fine-tuned `safebite-qwen2.5-3b-q4_k_m.gguf` (`1.80 GiB` Q4_K_M export from [`shawaiz359/safebite-qwen2.5-3b-instruct-gguf`](https://huggingface.co/shawaiz359/safebite-qwen2.5-3b-instruct-gguf)) via `ghcr.io/ggml-org/llama.cpp:server` (`linux/arm64`) on Oracle Cloud Always Free (`VM.Standard.A1.Flex`, `2 OCPU`, `12 GB RAM`, `Ubuntu 20.04`).

## Deployment Steps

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
