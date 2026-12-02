#!/usr/bin/env python3
"""Benchmark the SafeBite Modal GPU endpoint directly (no backend, no database).

Measures the numbers the Modal plan asks for, per prompt size: time to first token, prompt
processing, decode speed, total, and cold vs warm. Tokens are read from llama.cpp's own
`timings` block rather than estimated, so nothing here depends on a local tokenizer.

Credentials come from the environment, never from argv (argv lands in shell history):
    MODAL_LLM_BASE_URL, MODAL_PROXY_TOKEN_ID, MODAL_PROXY_TOKEN_SECRET

Examples:
    python ml/scripts/benchmark_modal_inference.py --gpu T4 --label cold
    python ml/scripts/benchmark_modal_inference.py --gpu T4 --label warm --repeats 5
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import statistics
import time
import urllib.error
import urllib.request
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "ml" / "artifacts" / "modal_benchmark.json"

MODEL = os.environ.get("MODAL_LLM_MODEL", "safebite-qwen2.5-3b")
DEFAULT_SIZES = "300:100,800:150,1500:200,2500:250,4000:250"

SYSTEM_PROMPT = (
    "You are SafeBite Assistant, a strict evidence-grounded food safety information assistant. "
    "Answer ONLY using facts inside the [SAFEBITE_CONTEXT] block. Quote exact SafeBite Status "
    "Catalogue terms and exact Reason Codes. Never treat 'Not Tested' as zero concentration. "
    "Include verbatim inline citation tags for every factual claim. If the context lacks evidence, "
    "respond strictly with 'No Supporting Evidence Found'. Never diagnose illness or prescribe "
    "treatment."
)

FILLER = (
    "Brand: SafeBite product sample | Category: Juice | Lead 0.02 mg/kg Below Limit | "
    "Cadmium 0.004 mg/kg Below Limit | Chromium 0.01 mg/kg Close to Limit | "
    "Evidence: BRAND_LEVEL | Reason: MIN_ELIGIBLE_NOT_MET | [SRC:PRODUCT:S1] "
    "[SRC:STANDARD:PSS-001] [SRC:STUDY:ST-014] "
)


def auth_headers() -> dict[str, str]:
    token_id = os.environ.get("MODAL_PROXY_TOKEN_ID", "").strip()
    token_secret = os.environ.get("MODAL_PROXY_TOKEN_SECRET", "").strip()
    if not token_id or not token_secret:
        raise SystemExit(
            "Set MODAL_PROXY_TOKEN_ID and MODAL_PROXY_TOKEN_SECRET "
            "(modal workspace proxy-tokens create)."
        )
    return {
        "Content-Type": "application/json",
        "Modal-Key": token_id,
        "Modal-Secret": token_secret,
    }


def build_turn(filler_repeats: int, nonce: str | None) -> str:
    """Approximate the real prompt shape with `filler_repeats` copies of the context block."""
    context = FILLER * filler_repeats
    prefix = f"Run nonce {nonce}. " if nonce else ""
    return (
        f"{prefix}[SAFEBITE_CONTEXT]\n{context}[/SAFEBITE_CONTEXT]\n\n"
        "User Question: is this product safe to consume?"
    )


def count_prompt_tokens(
    base_url: str, headers: dict[str, str], filler_repeats: int, timeout_s: int
) -> int:
    """Full prompt size for one turn, straight from the API's usage block.

    `timings.prompt_n` cannot be used here: it counts only newly evaluated tokens, so a cached
    prefix makes the number shrink as padding grows.
    """
    payload = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_turn(filler_repeats, None)},
        ],
        "max_tokens": 1,
        "temperature": 0.1,
        "stream": False,
    }
    request = urllib.request.Request(
        f"{base_url.rstrip('/')}/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout_s) as response:
        body = json.loads(response.read())
    return int(body.get("usage", {}).get("prompt_tokens") or 0)


def calibrate(
    base_url: str, headers: dict[str, str], timeout_s: int
) -> tuple[float, int]:
    """Measure real tokens per filler repeat, so `--sizes` means what it claims.

    Guessing tokens-per-repeat under-sized this matrix by ~2x, which silently pushed the
    larger rows past `--ctx-size` (HTTP 400) and mislabelled the rest. Two tiny calls fix it.
    """
    n_small = count_prompt_tokens(base_url, headers, 20, timeout_s)
    n_large = count_prompt_tokens(base_url, headers, 40, timeout_s)
    if n_large <= n_small:
        raise SystemExit(
            f"calibration failed: prompt tokens did not grow "
            f"(20 repeats={n_small}, 40 repeats={n_large})"
        )
    tokens_per_repeat = (n_large - n_small) / 20
    overhead_tokens = round(n_small - 20 * tokens_per_repeat)
    return tokens_per_repeat, max(0, overhead_tokens)


def repeats_for(target_tokens: int, tokens_per_repeat: float, overhead_tokens: int) -> int:
    return max(1, round((target_tokens - overhead_tokens) / tokens_per_repeat))


def stream_completion(
    base_url: str, headers: dict[str, str], user_turn: str, max_tokens: int, timeout_s: int
) -> dict:
    payload = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_turn},
        ],
        "temperature": 0.1,
        "max_tokens": max_tokens,
        "stream": True,
        # Absolute prompt/usage counts, independent of llama.cpp's prefix cache.
        "stream_options": {"include_usage": True},
    }
    request = urllib.request.Request(
        f"{base_url.rstrip('/')}/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )

    started = time.perf_counter()
    first_token_ms: float | None = None
    timings: dict = {}
    usage: dict = {}
    chunks = 0

    with urllib.request.urlopen(request, timeout=timeout_s) as response:
        for raw_line in response:
            line = raw_line.decode("utf-8").strip()
            if not line.startswith("data:"):
                continue
            body = line[5:].strip()
            if body == "[DONE]":
                break
            try:
                event = json.loads(body)
            except json.JSONDecodeError:
                continue
            chunks += 1
            if first_token_ms is None and event.get("choices"):
                first_token_ms = (time.perf_counter() - started) * 1000
            if isinstance(event.get("timings"), dict):
                timings = event["timings"]
            if isinstance(event.get("usage"), dict):
                usage = event["usage"]

    total_ms = (time.perf_counter() - started) * 1000
    prompt_n = timings.get("prompt_n")
    predicted_n = timings.get("predicted_n")
    predicted_ms = timings.get("predicted_ms")

    return {
        "ttft_ms": round(first_token_ms, 1) if first_token_ms is not None else None,
        "total_ms": round(total_ms, 1),
        # Real prompt size (cache hits included); `prompt_n` above is only what got evaluated.
        "prompt_tokens": usage.get("prompt_tokens"),
        "prompt_n": prompt_n,
        "prompt_ms": round(timings["prompt_ms"], 1) if "prompt_ms" in timings else None,
        "predicted_n": predicted_n,
        "predicted_ms": round(predicted_ms, 1) if predicted_ms else None,
        "prompt_tok_s": round(prompt_n / (timings["prompt_ms"] / 1000), 1)
        if prompt_n and timings.get("prompt_ms")
        else None,
        "decode_tok_s": round(predicted_n / (predicted_ms / 1000), 1)
        if predicted_n and predicted_ms
        else None,
        "chunks": chunks,
    }


def health(base_url: str, headers: dict[str, str], timeout_s: int) -> str:
    request = urllib.request.Request(f"{base_url.rstrip('/')}/health", headers=headers)
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=timeout_s) as response:
            body = response.read().decode("utf-8", "replace")[:120]
        return f"{(time.perf_counter() - started) * 1000:.0f} ms -> {body}"
    except urllib.error.HTTPError as error:
        return f"HTTP {error.code} after {(time.perf_counter() - started) * 1000:.0f} ms"


def parse_sizes(spec: str) -> list[tuple[int, int]]:
    sizes: list[tuple[int, int]] = []
    for part in spec.split(","):
        tokens, _, max_out = part.partition(":")
        sizes.append((int(tokens), int(max_out or 100)))
    return sizes


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark the Modal GPU llama.cpp endpoint.")
    parser.add_argument("--base-url", default=os.environ.get("MODAL_LLM_BASE_URL", ""))
    parser.add_argument("--sizes", default=DEFAULT_SIZES, help="prompt_tokens:max_output,...")
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--timeout", type=int, default=180)
    parser.add_argument("--gpu", default=os.environ.get("SAFEBITE_MODAL_GPU", "T4"))
    parser.add_argument("--label", default="warm", help="cold | warm - recorded alongside the rows")
    parser.add_argument("--note", default="")
    parser.add_argument("--out", type=pathlib.Path, default=DEFAULT_OUT)
    args = parser.parse_args()

    if not args.base_url:
        raise SystemExit("Set MODAL_LLM_BASE_URL or pass --base-url.")

    headers = auth_headers()
    base_url = args.base_url
    sizes = parse_sizes(args.sizes)

    report: dict = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "base_url": base_url,
        "gpu": args.gpu,
        "label": args.label,
        "note": args.note,
        "model": MODEL,
        "health": health(base_url, headers, args.timeout),
        "rows": [],
    }
    print(f"health: {report['health']}")

    tokens_per_repeat, overhead_tokens = calibrate(base_url, headers, args.timeout)
    report["calibration"] = {
        "tokens_per_filler_repeat": round(tokens_per_repeat, 2),
        "overhead_tokens": overhead_tokens,
    }
    print(
        f"calibration: {tokens_per_repeat:.1f} tokens per filler repeat, "
        f"{overhead_tokens} tokens of fixed overhead"
    )

    for prompt_tokens, max_output in sizes:
        for mode in ("uncached", "repeat"):
            samples: list[dict] = []
            for attempt in range(args.repeats):
                # A unique nonce per attempt defeats llama.cpp's prefix cache; repeat reuses it.
                nonce = uuid.uuid4().hex[:12] if mode == "uncached" else f"repeat-{prompt_tokens}"
                user_turn = build_turn(
                    repeats_for(prompt_tokens, tokens_per_repeat, overhead_tokens), nonce
                )
                started = time.perf_counter()
                try:
                    sample = stream_completion(
                        base_url, headers, user_turn, max_output, args.timeout
                    )
                except (urllib.error.URLError, TimeoutError, OSError) as error:
                    sample = {"error": str(error), "total_ms": round((time.perf_counter() - started) * 1000, 1)}
                samples.append(sample)

            ok = [sample for sample in samples if "error" not in sample]
            row = {
                "prompt_target": prompt_tokens,
                "max_output": max_output,
                "mode": mode,
                "samples": samples,
                "p50_prompt_tokens": round(
                    statistics.median([s["prompt_tokens"] for s in ok if s.get("prompt_tokens")]), 1
                )
                if ok
                else None,
                "p50_total_ms": round(statistics.median([s["total_ms"] for s in ok]), 1) if ok else None,
                "p50_ttft_ms": round(statistics.median([s["ttft_ms"] for s in ok if s["ttft_ms"]]), 1)
                if ok
                else None,
                "p50_prompt_ms": round(
                    statistics.median([s["prompt_ms"] for s in ok if s["prompt_ms"]]), 1
                )
                if ok
                else None,
                "p50_decode_tok_s": round(
                    statistics.median([s["decode_tok_s"] for s in ok if s["decode_tok_s"]]), 1
                )
                if ok
                else None,
                "errors": len(samples) - len(ok),
            }
            report["rows"].append(row)
            print(
                f"{prompt_tokens:>5} tok/{max_output:<4} (actual {row['p50_prompt_tokens']}) {mode:<9} "
                f"total={row['p50_total_ms']} ms ttft={row['p50_ttft_ms']} ms "
                f"prefill={row['p50_prompt_ms']} ms decode={row['p50_decode_tok_s']} tok/s "
                f"errors={row['errors']}"
            )

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nwrote {args.out}")


if __name__ == "__main__":
    main()
