"""
SafeBite Qwen2.5-3B inference server on Modal (GPU, scale-to-zero).

Weights live in a Modal Volume that is populated and verified at *build* time, never at container
start. They used to be baked into the image layer, which made cold starts slow: Modal fetches image
layers lazily, so mmap-ing a 1.8 GB GGUF out of a layer turned into tens of seconds of page faults
and a first prefill of ~64 s. A volume read is fast, and the image no longer carries the weights.

GPU: L4 by default. A T4 works but JIT-compiles the CUDA kernels from PTX at every cold start
(measured 49.1 s to load the model, versus 4.5 s on L4), which is what made cold starts look slow.

Deploy:
    python -m pip install modal
    modal setup
    modal deploy ml/inference/modal_app.py

Then create proxy tokens (the endpoint is NOT publicly reachable):
    modal workspace proxy-tokens create

See ml/inference/MODAL.md for the full runbook.
"""

from __future__ import annotations

import hashlib
import os
import pathlib
import shutil
import subprocess
import time
import urllib.error
import urllib.request

import modal

APP_NAME = "safebite-llm"
HF_REPO = "shawaiz359/safebite-qwen2.5-3b-instruct-gguf"
MODEL_FILE = "safebite-qwen2.5-3b-q4_k_m.gguf"

# Pinned on purpose: a rebuild must produce byte-identical weights. Bump both together.
MODEL_REVISION = "35dbd510274da3f2755f727e31026f9a887416cf"
MODEL_SHA256 = "cbcc2c33b38937a7b288ce20d0682c9ff09a489696b8ed9eb2c26099c169643b"
MODEL_SIZE_BYTES = 1_929_902_688

# Volume mount point; the build step below writes the GGUF here.
MODEL_DIR = "/models"
MODEL_PATH = f"{MODEL_DIR}/{MODEL_FILE}"
MODEL_URL = f"https://huggingface.co/{HF_REPO}/resolve/{MODEL_REVISION}/{MODEL_FILE}"

# Must match SELF_HOSTED_LLM_MODEL in the backend .env.
MODEL_ALIAS = "safebite-qwen2.5-3b"

# L4 by default, and that is a measured choice: the llama.cpp CUDA image ships no sm_75 SASS, so a
# T4 JIT-compiles kernels from PTX on every cold start (49.1 s to load the model vs 4.5 s on L4).
# L4 also decodes roughly twice as fast for +35% per-second cost, so it is cheaper per answer.
# `SAFEBITE_MODAL_GPU=T4 modal deploy ...` still switches for comparison.
GPU = os.environ.get("SAFEBITE_MODAL_GPU", "L4")
PORT = 8080
STARTUP_TIMEOUT = 600

# The llama.cpp server image keeps the binary at /app/llama-server and does NOT put it on PATH.
LLAMA_SERVER_CANDIDATES = ("/app/llama-server", "/usr/local/bin/llama-server", "llama-server")

app = modal.App(APP_NAME)
model_volume = modal.Volume.from_name("safebite-models", create_if_missing=True)


def sha256_of(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download_model() -> None:
    """Build-time step: fetch the pinned GGUF into the volume and verify it.

    Runs inside `modal.Image.run_function`, so a bad upload fails the build rather than a request.
    """
    target = pathlib.Path(MODEL_PATH)
    target.parent.mkdir(parents=True, exist_ok=True)

    if (
        target.exists()
        and target.stat().st_size == MODEL_SIZE_BYTES
        and sha256_of(target) == MODEL_SHA256
    ):
        print(f"{MODEL_FILE} already verified in the volume; nothing to do")
        return

    partial = target.with_name(f"{target.name}.part")
    print(f"downloading {MODEL_URL}")
    with urllib.request.urlopen(MODEL_URL, timeout=120) as response, partial.open("wb") as handle:
        shutil.copyfileobj(response, handle, 8 * 1024 * 1024)

    size = partial.stat().st_size
    digest = sha256_of(partial)
    if size != MODEL_SIZE_BYTES or digest != MODEL_SHA256:
        partial.unlink(missing_ok=True)
        raise RuntimeError(
            f"model verification failed: size={size} (want {MODEL_SIZE_BYTES}) "
            f"sha256={digest} (want {MODEL_SHA256})"
        )

    partial.replace(target)
    model_volume.commit()
    print(f"stored {MODEL_FILE}: {size} bytes, sha256 {digest}")


image = (
    modal.Image.from_registry("ghcr.io/ggml-org/llama.cpp:server-cuda", add_python="3.12")
    # The base image ships `ENTRYPOINT ["/app/llama-server"]`. Left in place, Modal's runtime
    # arguments ("python", ...) are appended to that binary, which rejects them with
    # `error: invalid argument: python` and crash-loops the container before any request runs.
    # Clearing it lets Modal start its own Python worker; `serve()` starts llama-server itself.
    .entrypoint([])
    .run_function(download_model, volumes={MODEL_DIR: model_volume}, timeout=1800)
)


def resolve_llama_server() -> str:
    """Find the llama.cpp server binary, or fail with the directory listing that explains why not."""
    for candidate in LLAMA_SERVER_CANDIDATES:
        if os.sep in candidate:
            if os.access(candidate, os.X_OK):
                return candidate
        else:
            found = shutil.which(candidate)
            if found:
                return found

    app_dir = sorted(os.listdir("/app")) if os.path.isdir("/app") else []
    raise RuntimeError(
        f"llama-server not found (tried {list(LLAMA_SERVER_CANDIDATES)}); /app contains: {app_dir}"
    )


def wait_for_server(proc: subprocess.Popen, port: int) -> None:
    """Block until llama-server answers /health, or fail loudly if it dies first."""
    health_url = f"http://127.0.0.1:{port}/health"
    deadline = time.monotonic() + STARTUP_TIMEOUT

    while time.monotonic() < deadline:
        exit_code = proc.poll()
        if exit_code is not None:
            # Without this check the container would sit idle until startup_timeout (600 s);
            # raising surfaces the real exit code in `modal app logs` immediately.
            raise RuntimeError(f"llama-server exited with code {exit_code} during startup")

        try:
            with urllib.request.urlopen(health_url, timeout=5) as response:
                if response.status == 200:
                    print(f"llama-server ready on port {port}", flush=True)
                    return
        except (urllib.error.URLError, OSError):
            pass  # Still loading the model (llama-server answers 503 until it is ready).

        time.sleep(2)

    proc.terminate()
    raise RuntimeError(f"llama-server was not ready within {STARTUP_TIMEOUT}s")


@app.function(
    image=image,
    volumes={MODEL_DIR: model_volume},
    gpu=GPU,
    cpu=4,
    memory=8192,
    scaledown_window=300,
    min_containers=0,
    max_containers=1,
    timeout=600,
)
@modal.concurrent(max_inputs=1)
@modal.web_server(port=PORT, startup_timeout=STARTUP_TIMEOUT, requires_proxy_auth=True)
def serve() -> None:
    """Start llama-server with the verified weights and hand the port to Modal."""
    command = [
        resolve_llama_server(),
        "--model",
        MODEL_PATH,
        "--alias",
        MODEL_ALIAS,
        "--host",
        "0.0.0.0",
        "--port",
        str(PORT),
        # 8192, not 4096: the benchmark matrix (and longer RAG contexts) overflowed 4096 with a
        # clear HTTP 400 from llama-server. Real chats sit near 1,756 prompt tokens.
        "--ctx-size",
        "8192",
        # The difference from the Oracle CPU container: offload every layer to the GPU.
        "--n-gpu-layers",
        "99",
        "--parallel",
        "1",
        # Read the weights eagerly into RAM instead of mmap-ing them. The volume is fast, but a
        # lazy mmap would still fault the first forward pass against a network filesystem.
        "--load-mode",
        "none",
        # The fine-tune's ChatML template lives in the GGUF metadata; --jinja uses it.
        "--jinja",
    ]

    print("Starting llama-server:", *command, sep="\n  ", flush=True)
    # New session: Modal's shutdown signals go to the function, and the server is left to us.
    proc = subprocess.Popen(command, start_new_session=True)
    wait_for_server(proc, PORT)
