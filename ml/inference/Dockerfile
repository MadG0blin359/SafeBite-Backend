# Stage 1: Fetch verified Q4_K_M GGUF weights from Hugging Face Hub once at image build time
FROM curlimages/curl:8.11.1 AS weights
ARG HF_MODEL_URL="https://huggingface.co/shawaiz359/safebite-qwen2.5-3b-instruct-gguf/resolve/main/safebite-qwen2.5-3b-q4_k_m.gguf"

USER root
RUN mkdir -p /models && \
    curl -fsSL --retry 3 "${HF_MODEL_URL}" -o /models/safebite-qwen2.5-3b-q4_k_m.gguf && \
    chmod 644 /models/safebite-qwen2.5-3b-q4_k_m.gguf

# Stage 2: Official llama.cpp OpenAI-compatible HTTP inference server
FROM ghcr.io/ggml-org/llama.cpp:server

COPY --from=weights /models/safebite-qwen2.5-3b-q4_k_m.gguf /models/safebite-qwen2.5-3b-q4_k_m.gguf

# Native llama-server env overrides (set LLAMA_API_KEY as a Hugging Face Space Secret)
ENV LLAMA_ARG_HOST=0.0.0.0 \
    LLAMA_ARG_PORT=7860 \
    LLAMA_ARG_THREADS=2

EXPOSE 7860

# --parallel 1 assigns the full 4096-token KV cache to a single request instead of splitting across slots
CMD [ \
  "--model", "/models/safebite-qwen2.5-3b-q4_k_m.gguf", \
  "--alias", "safebite-qwen2.5-3b", \
  "--ctx-size", "4096", \
  "--parallel", "1", \
  "--cache-reuse", "256", \
  "--jinja" \
]
