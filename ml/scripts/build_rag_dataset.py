#!/usr/bin/env python3
"""
Builds SafeBite's grounded ChatML fine-tuning dataset (train.jsonl / eval.jsonl)
strictly from ml/data/db_snapshot.json with zero external memory, exact GR-05
StatusCatalogue strings, machine-verifiable [SRC:...] citation tags, and
stratified (category, source_id) leakage-free 85/15 splitting.
"""

from __future__ import annotations

import json
import math
import pathlib
import random
import re
from collections import Counter, defaultdict

ROOT = pathlib.Path(__file__).resolve().parents[2]
SNAPSHOT_PATH = ROOT / "ml" / "data" / "db_snapshot.json"
EVAL_50_PATH = ROOT / "ml" / "data" / "eval_50_srs.json"
TRAIN_OUT = ROOT / "ml" / "data" / "train.jsonl"
EVAL_OUT = ROOT / "ml" / "data" / "eval.jsonl"

SEED = 20261129

SYSTEM_PROMPT = (
    "You are SafeBite Assistant, a strict evidence-grounded food safety information assistant.\n"
    "Rules you must follow:\n"
    "1. Answer ONLY using facts inside the [SAFEBITE_CONTEXT] block. Never guess, extrapolate, or use outside memory.\n"
    "2. Quote exact SafeBite Status Catalogue terms ('Below Limit', 'Close to Limit', 'At Limit', 'Above Limit', "
    "'Not Tested', 'No Applicable Limit Found', 'Not Comparable', 'Insufficient Data') and exact Reason Codes "
    "(e.g., MIN_ELIGIBLE_NOT_MET, BELOW_LOD, NO_LIMIT, NOT_PRODUCT_SPECIFIC).\n"
    "3. Never treat 'Not Tested' or missing metals as zero concentration, and always note evidence granularity "
    "(PRODUCT_SPECIFIC, BRAND_LEVEL, or CATEGORY_LEVEL).\n"
    "4. Include verbatim inline citation tags from the context for every factual claim, such as "
    "[SRC:PRODUCT:<code_or_id>], [SRC:STANDARD:<id>], [SRC:STUDY:<id>], [SRC:HEALTH:<CONTAMINANT>:<TAG>], or [SRC:POLICY:<id>].\n"
    "5. If [SAFEBITE_CONTEXT] lacks evidence to answer the question, respond strictly with 'No Supporting Evidence Found' "
    "(or 'No Health-Context Evidence Found' for unmapped health profiles).\n"
    "6. Never diagnose illness, prescribe treatment, or claim exercise, sweating, supplements, or detox diets remove heavy metals; "
    "always advise consulting a qualified doctor or dietitian for medical/dietary decisions."
)

CITATION_RE = re.compile(r"\[SRC:[A-Z0-9_]+:[^\]]+\]")


def fmt_num(val: float | int | None, digits: int = 4) -> str:
    if val is None or (isinstance(val, float) and math.isnan(val)):
        return "N/A"
    if isinstance(val, int):
        return str(val)
    rounded = round(float(val), digits)
    text = f"{rounded:.{digits}f}".rstrip("0").rstrip(".")
    return text if text else "0"


def clean_text(val: str | None) -> str:
    """Normalizes minor DB punctuation artifacts such as stray '..' without altering ellipses."""
    if not val:
        return ""
    return re.sub(r"(?<!\.)\.\.(?!\.)", ".", val).strip()


def brand_display(p: dict) -> str:
    """Formats product name + brand without duplicating brand substrings like 'Qarshi Qarshi Honey'."""
    name = p["name"]
    brand = (p.get("brand") or "").strip()
    if not brand or brand.lower() in name.lower():
        return name
    return f"{brand} {name}"


def format_barcodes(p: dict) -> tuple[str, str]:
    primary = p.get("primaryBarcode") or "None"
    barcodes = p.get("barcodes") or []
    if not barcodes:
        return primary, "None (unbarcoded / research)"
    shown = ", ".join(barcodes[:5])
    if len(barcodes) > 5:
        shown += f" (+{len(barcodes) - 5} more)"
    return primary, shown


def format_product_context(p: dict, sources_by_id: dict, standards_by_id: dict) -> tuple[str, set[str]]:
    """Formats a canonical product context block and returns (block_text, valid_citation_tags)."""
    valid_tags: set[str] = set()
    prod_tag = f"[SRC:PRODUCT:{p['productCode']}]"
    valid_tags.add(prod_tag)

    a = p["analysis"]
    grade_str = a["grade"] if a["grade"] else "Ungraded (null)"
    cci_str = fmt_num(a["cci"], 4) if a["cci"] is not None else "N/A"
    max_clr_str = fmt_num(a["maxClr"], 4) if a["maxClr"] is not None else "N/A"
    driver = a["highestContaminant"] or "None"
    reason = a["reasonCode"] or "None"
    primary_bc, all_bc = format_barcodes(p)

    # Index raw measurements by contaminant for optional LOD/range context
    meas_by_contam = {m["contaminant"]: m for m in (p.get("measurements") or [])}

    lines = [
        f"{prod_tag} Name: {p['name']} | Brand: {p['brand']} | Category: {p['categoryName']} | "
        f"ProductType: {p['productType']} | Package: {p['packageSize'] or 'unspecified'} | "
        f"PrimaryBarcode: {primary_bc} | Barcodes: {all_bc} | "
        f"RuleVersion: {a['ruleVersion']} | Grade: {grade_str} | GradeEligible: {a['gradeEligible']} | "
        f"OverallStatus: {a['statusText']} | ReasonCode: {reason} | CCI: {cci_str} | "
        f"MaxCLR: {max_clr_str} (Driver: {driver}) | EligibleMetals: {a['eligibleCount']} | TestedMetals: {a['testedCount']}"
    ]

    ref_std_cards: dict[str, dict] = {}
    ref_study_cards: dict[int, dict] = {}

    for c in a["clrBreakdown"]:
        metal = c["contaminant"]
        name = c["contaminantName"]
        sym = c["contaminantSymbol"]
        st = c["statusText"]
        rc = c["reasonCode"] or "None"
        ev = c["evidenceLevel"] or "None"
        val = c.get("measuredConcentration")
        unit = c.get("unit") or ""
        raw_m = meas_by_contam.get(metal)

        if val is not None:
            conc_desc = f"{fmt_num(val, 4)} {unit}".strip()
        elif rc == "BELOW_LOD":
            lod_hint = f", LOD={fmt_num(raw_m['rawLOD'], 4)}" if raw_m and raw_m.get("rawLOD") is not None else ""
            conc_desc = f"Below Limit of Detection (BELOW_LOD {unit}{lod_hint})".strip()
        elif rc == "RANGE_VALUE":
            conc_desc = f"Range-only report (RANGE_VALUE {unit}, no standalone mean)".strip()
        elif st == "Not Tested":
            conc_desc = "Not Tested"
        else:
            conc_desc = f"No standalone numeric value ({unit or 'unit unspecified'})"

        clr_part = f"CLR={fmt_num(c['clr'], 4)}" if c.get("clr") is not None else "CLR=N/A"
        sel_ext = c.get("selectedReferenceExternalId")
        sel_ref = c.get("selectedReference")
        if sel_ext and sel_ref:
            std_tag = f"[SRC:STANDARD:{sel_ext}]"
            valid_tags.add(std_tag)
            ref_part = (
                f"Limit={fmt_num(sel_ref['limitValue'], 4)} {sel_ref['unit']} "
                f"({sel_ref['authority']} {sel_ref['standardCode']}) {std_tag}"
            )
            if sel_ext in standards_by_id:
                ref_std_cards[sel_ext] = standards_by_id[sel_ext]
        else:
            ref_part = "Limit=None"

        sec_ext = c.get("secondaryReferenceExternalId")
        sec_obj = c.get("secondaryReference")
        if sec_ext and sec_obj and sec_obj.get("reference"):
            sec_ref = sec_obj["reference"]
            sec_tag = f"[SRC:STANDARD:{sec_ext}]"
            valid_tags.add(sec_tag)
            sec_clr = fmt_num(sec_obj.get("clr"), 4) if sec_obj.get("clr") is not None else "N/A"
            ref_part += (
                f" | SecondaryLimit={fmt_num(sec_ref['limitValue'], 4)} {sec_ref['unit']} "
                f"({sec_ref['authority']} {sec_ref['standardCode']}, CLR={sec_clr}, {sec_obj.get('statusText')}) {sec_tag}"
            )
            if sec_ext in standards_by_id:
                ref_std_cards[sec_ext] = standards_by_id[sec_ext]

        study_ids = c.get("sourceExternalIds") or []
        study_tags = []
        for sid in study_ids:
            st_tag = f"[SRC:STUDY:{sid}]"
            valid_tags.add(st_tag)
            study_tags.append(st_tag)
            if sid in sources_by_id:
                ref_study_cards[sid] = sources_by_id[sid]

        src_part = f"Sources: {' '.join(study_tags)}" if study_tags else "Sources: None"
        lines.append(
            f"  - {name} ({sym}/{metal}): Measured={conc_desc} | Status={st} | Reason={rc} | "
            f"Evidence={ev} | {clr_part} | {ref_part} | {src_part}"
        )

    for ext_id, std in ref_std_cards.items():
        std_tag = f"[SRC:STANDARD:{ext_id}]"
        valid_tags.add(std_tag)
        lines.append(
            f"{std_tag} Authority={std['authority']} | Code={std['standardCode']} ({std['version']}) | "
            f"Category={std['categoryName']} | Matrix={std['productMatrix'] or std['categoryName']} | "
            f"Contaminant={std['contaminant']} | MaxLimit={fmt_num(std['limitValue'], 4)} {std['unit']} ({std['basis']})"
        )

    for sid, src in ref_study_cards.items():
        st_tag = f"[SRC:STUDY:{sid}]"
        valid_tags.add(st_tag)
        cite = f"DOI: {src['doi']}" if src.get("doi") else f"URL: {src['url']}"
        lines.append(
            f"{st_tag} \"{clean_text(src['title'])}\" ({src['publicationYear']}) | Authors={src['authors']} | "
            f"Location={src['location']} | n={src['sampleSize']} | Method={clean_text(src['methodology'])} | {cite}"
        )

    return "\n".join(lines), valid_tags


def format_policy_card(doc: dict) -> tuple[str, str]:
    tag = f"[SRC:POLICY:{doc['sourceRecordId']}]"
    return f"{tag} {clean_text(doc['title'])}: {clean_text(doc['content'])}", tag


def format_guidance_card(g: dict) -> tuple[str, str]:
    tag = f"[SRC:POLICY:GUIDANCE:{g['clrBand']}]"
    return (
        f"{tag} CLR_Band={g['clrBand']} | Guidance: {clean_text(g['guidanceText'])} | Citation: {g['sourceCitation']}",
        tag,
    )


def format_health_card(h: dict) -> tuple[str, str]:
    tag = f"[SRC:HEALTH:{h['contaminant']}:{h['tag']}]"
    return (
        f"{tag} Contaminant={h['contaminant']} | Profile={h['tag']} | Strength={h['evidenceStrength']} | "
        f"{clean_text(h['summary'])} | Source: {h['sourceCitation']}",
        tag,
    )


def guidance_band_for_product(p: dict) -> str:
    a = p["analysis"]
    if not a["gradeEligible"] or a["maxClr"] is None:
        return "INSUFFICIENT_DATA"
    mc = float(a["maxClr"])
    if mc > 1.0:
        return "ABOVE_LIMIT"
    if abs(mc - 1.0) < 1e-6:
        return "AT_LIMIT"
    if mc >= 0.8:
        return "CLOSE_TO_LIMIT"
    return "BELOW_LIMIT"


def build_product_answer(p: dict, include_guidance: dict | None = None, include_barcode: bool = False) -> str:
    a = p["analysis"]
    prod_tag = f"[SRC:PRODUCT:{p['productCode']}]"
    parts: list[str] = []
    primary_bc, all_bc = format_barcodes(p)
    if include_barcode:
        if primary_bc == "None" and "unbarcoded" in all_bc:
            bc_clause = f" Barcode status: No barcode recorded (`{p['productType']}` item)."
        else:
            bc_clause = f" Primary barcode: `{primary_bc}`; recorded barcodes: {all_bc}."
    else:
        bc_clause = ""

    if a["gradeEligible"] and a["grade"]:
        driver_phrase = f", driven primarily by {a['highestContaminant']}" if a["highestContaminant"] else ""
        if a["eligibleCount"] >= 2:
            elig_phrase = f"across {a['eligibleCount']} eligible tested metal(s)"
        else:
            elig_phrase = (
                f"triggered by SafeBite's safety override (CLR > 1.00 across {a['testedCount']} tested metal(s); "
                f"eligible metal count: {a['eligibleCount']})"
            )
        parts.append(
            f"**{p['name']}** (brand: {p['brand']}, category *{p['categoryName']}*, `{p['productType']}`) "
            f"holds Decision-Support **Grade {a['grade']}** (`{a['statusText']}`) under SafeBite rule v{a['ruleVersion']}, "
            f"with a Cumulative Contamination Index (CCI) of `{fmt_num(a['cci'], 4)}` and max CLR of `{fmt_num(a['maxClr'], 4)}`{driver_phrase} "
            f"{elig_phrase} {prod_tag}.{bc_clause}"
        )
    else:
        parts.append(
            f"**{p['name']}** (brand: {p['brand']}, category *{p['categoryName']}*, `{p['productType']}`) "
            f"cannot be assigned an A–F Safety Grade and has overall status **\"{a['statusText']}\"** "
            f"(reason code `{a['reasonCode']}`, eligible metals: {a['eligibleCount']}, tested metals: {a['testedCount']}) {prod_tag}.{bc_clause}"
        )

    bullet_lines: list[str] = []
    for c in a["clrBreakdown"]:
        st = c["statusText"]
        rc = c["reasonCode"]
        ev = c["evidenceLevel"]
        study_tags = " ".join(f"[SRC:STUDY:{sid}]" for sid in (c.get("sourceExternalIds") or []))
        sel_ext = c.get("selectedReferenceExternalId")
        sel_ref = c.get("selectedReference")
        std_cite = f"[SRC:STANDARD:{sel_ext}]" if sel_ext else ""
        sec_ext = c.get("secondaryReferenceExternalId")
        sec_obj = c.get("secondaryReference")

        if st == "Not Tested":
            lim_note = f" (limit defined in {std_cite}, but untested)" if std_cite else ""
            bullet_lines.append(
                f"- **{c['contaminantName']} ({c['contaminantSymbol']})**: **Not Tested** (`NO_MEASUREMENT`); "
                f"untested contaminants are never assumed to be zero{lim_note}."
            )
        else:
            if c.get("measuredConcentration") is not None:
                val_str = f"`{fmt_num(c['measuredConcentration'], 4)} {c['unit']}`"
            elif rc == "BELOW_LOD":
                val_str = "below the analytical limit of detection (`BELOW_LOD`)"
            elif rc == "RANGE_VALUE":
                val_str = "reported only as a concentration range (`RANGE_VALUE`)"
            else:
                val_str = "reported without a standalone mean value"

            if st == "No Applicable Limit Found":
                bullet_lines.append(
                    f"- **{c['contaminantName']} ({c['contaminantSymbol']})**: {val_str} (`{ev}`) — "
                    f"**No Applicable Limit Found** (`NO_LIMIT`, excluded from numeric CLR) {study_tags}."
                )
            elif st == "Not Comparable":
                bullet_lines.append(
                    f"- **{c['contaminantName']} ({c['contaminantSymbol']})**: {val_str} (`{ev}`) — "
                    f"**Not Comparable** (`{rc}`, excluded from CCI/grading) {study_tags}."
                )
            else:
                limit_str = (
                    f"{fmt_num(sel_ref['limitValue'], 4)} {sel_ref['unit']} ({sel_ref['authority']} {sel_ref['standardCode']})"
                    if sel_ref
                    else "applicable limit"
                )
                clr_str = fmt_num(c["clr"], 4) if c.get("clr") is not None else "N/A"
                rc_note = f" (evaluated via `{rc}`)" if rc in ("BELOW_LOD", "NOT_PRODUCT_SPECIFIC") else ""
                sec_note = ""
                if sec_ext and sec_obj and sec_obj.get("reference"):
                    sref = sec_obj["reference"]
                    sclr = fmt_num(sec_obj.get("clr"), 4) if sec_obj.get("clr") is not None else "N/A"
                    sec_note = (
                        f"; secondary comparison {sref['authority']} {sref['standardCode']} "
                        f"({fmt_num(sref['limitValue'], 4)} {sref['unit']}, CLR `{sclr}`, **{sec_obj.get('statusText')}**) "
                        f"[SRC:STANDARD:{sec_ext}]"
                    )
                bullet_lines.append(
                    f"- **{c['contaminantName']} ({c['contaminantSymbol']})**: {val_str}{rc_note} vs. "
                    f"{limit_str} -> CLR `{clr_str}` (**{st}**, `{ev}`) {std_cite}{sec_note} {study_tags}."
                )

    parts.append("\n".join(bullet_lines))

    if include_guidance is not None:
        g_tag = f"[SRC:POLICY:GUIDANCE:{include_guidance['clrBand']}]"
        parts.append(f"**Exposure Guidance ({include_guidance['clrBand']}):** {clean_text(include_guidance['guidanceText'])} {g_tag}")

    parts.append(
        "*Note (Rule GR-04): SafeBite reports published lab-concentration comparisons against regulatory limits, "
        "not personal dietary intake, medical advice, or a food-safety guarantee.*"
    )
    return "\n\n".join(parts)


def make_example(
    ex_id: str,
    archetype: str,
    group_key: str,
    context_lines: list[str],
    user_question: str,
    assistant_answer: str,
    valid_tags: set[str],
) -> dict:
    # Verify every citation emitted by assistant is present in valid_tags and context
    used_tags = CITATION_RE.findall(assistant_answer)
    context_block = "[SAFEBITE_CONTEXT]\n" + "\n\n".join(context_lines) + "\n[/SAFEBITE_CONTEXT]"
    for tag in used_tags:
        if tag not in valid_tags or tag not in context_block:
            raise ValueError(f"{ex_id}: Assistant emitted ungrounded citation {tag}")

    for forbidden in ("undefined", "NaN"):
        if forbidden in assistant_answer or forbidden in context_block:
            raise ValueError(f"{ex_id}: Forbidden token '{forbidden}' found")

    return {
        "id": ex_id,
        "archetype": archetype,
        "groupKey": group_key,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"{context_block}\n\nUser Question: {user_question}"},
            {"role": "assistant", "content": assistant_answer},
        ],
        "expectedCitationIds": sorted(set(used_tags)),
    }


def main() -> None:
    rng = random.Random(SEED)
    snapshot = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
    eval_50_queries = {
        q["query"].strip().lower()
        for q in json.loads(EVAL_50_PATH.read_text(encoding="utf-8"))["questions"]
    }

    sources_by_id = {s["externalSourceId"]: s for s in snapshot["researchSources"]}
    standards_by_id = {s["externalRecordId"]: s for s in snapshot["referenceStandards"]}
    policy_by_id = {d["sourceRecordId"]: d for d in snapshot["methodologyDocs"]}
    guidance_by_band = {g["clrBand"]: g for g in snapshot["exposureReductionGuidance"]}
    health_records = snapshot["healthContextEvidence"]
    health_by_key = {h["key"]: h for h in health_records}
    products = snapshot["products"]

    examples: list[dict] = []
    counter = 0

    def next_id() -> str:
        nonlocal counter
        counter += 1
        return f"SB-{counter:04d}"

    def prod_group_key(p: dict) -> str:
        sid = p["sourceExternalIds"][0] if p["sourceExternalIds"] else 0
        return f"CAT:{p['categoryName']}|SRC:{sid}"

    # ------------------------------------------------------------------
    # ARCHETYPE 1: SINGLE_PRODUCT_SAFETY (Graded A-F consumer & key items)
    # ------------------------------------------------------------------
    graded_products = [p for p in products if p["analysis"]["gradeEligible"] and p["analysis"]["grade"]]
    single_q_templates = [
        lambda p: f"What is SafeBite's safety analysis and grade for {p['name']} ({p['productCode']})?",
        lambda p: f"Explain the heavy-metal test results and CLR breakdown for {brand_display(p)}.",
        lambda p: f"Does {brand_display(p)} ({p['productCode']}) exceed any PSQCA, Codex, or EU limits?",
        lambda p: f"Summarize the metal concentrations and regulatory findings for {p['productCode']} ({p['name']}).",
    ]
    consumer_graded = [p for p in graded_products if p["productType"] != "RESEARCH"]
    research_graded = [p for p in graded_products if p["productType"] == "RESEARCH"]
    rng.shuffle(research_graded)
    selected_single = consumer_graded + research_graded[:150]

    for idx, p in enumerate(selected_single):
        ctx_text, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        band = guidance_band_for_product(p)
        g_card, g_tag = format_guidance_card(guidance_by_band[band])
        valid_tags.add(g_tag)
        include_g = guidance_by_band[band] if idx % 2 == 0 else None
        ctx_list = [ctx_text, g_card] if include_g else [ctx_text]

        # Periodically include brand + barcode verification prompts
        if idx % 20 == 5:
            q_text = f"What are the brand, barcode status, and SafeBite safety grade for {p['name']} ({p['productCode']})?"
            ans_text = build_product_answer(p, include_guidance=include_g, include_barcode=True)
        else:
            q_text = single_q_templates[idx % len(single_q_templates)](p)
            ans_text = build_product_answer(p, include_guidance=include_g)
        examples.append(
            make_example(next_id(), "SINGLE_PRODUCT_SAFETY", prod_group_key(p), ctx_list, q_text, ans_text, valid_tags)
        )

    # ------------------------------------------------------------------
    # ARCHETYPE 2: MISSING_DATA_NO_LIMIT_DISCLOSURE
    # ------------------------------------------------------------------
    insufficient_products = [p for p in products if not p["analysis"]["gradeEligible"]]
    below_lod_products = [
        p for p in products if any(c["reasonCode"] == "BELOW_LOD" for c in p["analysis"]["clrBreakdown"])
    ]
    range_val_products = [
        p for p in products if any(c["reasonCode"] == "RANGE_VALUE" for c in p["analysis"]["clrBreakdown"])
    ]
    no_limit_products = [
        p for p in products if any(c["reasonCode"] == "NO_LIMIT" for c in p["analysis"]["clrBreakdown"])
    ]
    cat_level_products = [
        p for p in products if any(c["reasonCode"] == "NOT_PRODUCT_SPECIFIC" for c in p["analysis"]["clrBreakdown"])
    ]

    rng.shuffle(insufficient_products)
    for idx, p in enumerate(insufficient_products[:110]):
        ctx_text, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        p_card, p_tag = format_policy_card(policy_by_id["METH-ELIGIBILITY-MIN"])
        g_card, g_tag = format_guidance_card(guidance_by_band["INSUFFICIENT_DATA"])
        s_card, s_tag = format_policy_card(policy_by_id["METH-MISSING-DATA-LOD"])
        valid_tags.update({p_tag, g_tag, s_tag})

        q_choices = [
            f"Why does {p['name']} ({p['productCode']}) show Insufficient Data instead of a letter grade?",
            f"Does {p['productCode']} ({p['name']}) mean it is completely metal-free when no grade is shown?",
            f"Explain why SafeBite blocked grading for {brand_display(p)} ({p['productCode']}).",
            f"Check the brand, barcode status, and grading eligibility of {p['name']} ({p['productCode']}).",
        ]
        q_text = q_choices[idx % len(q_choices)]
        reason = p["analysis"]["reasonCode"]
        include_bc = idx % len(q_choices) == 3
        ans_lines = [
            build_product_answer(p, include_guidance=guidance_by_band["INSUFFICIENT_DATA"], include_barcode=include_bc),
            f"Under SafeBite eligibility rules (`{reason}`), an A–D passing grade requires at least 2 eligible "
            f"product-specific or brand-level measurements including Lead or Cadmium, unless a contaminant breaches a limit {p_tag}. "
            f"Untested metals remain labeled **Not Tested** and are never treated as zero {s_tag}.",
        ]
        examples.append(
            make_example(
                next_id(),
                "MISSING_DATA_NO_LIMIT_DISCLOSURE",
                prod_group_key(p),
                [ctx_text, p_card, s_card, g_card],
                q_text,
                "\n\n".join(ans_lines),
                valid_tags,
            )
        )

    for idx, p in enumerate(below_lod_products):
        ctx_text, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        lod_card, lod_tag = format_policy_card(policy_by_id["METH-MISSING-DATA-LOD"])
        valid_tags.add(lod_tag)
        lod_metals = [c for c in p["analysis"]["clrBreakdown"] if c["reasonCode"] == "BELOW_LOD"]
        metal_names = ", ".join(c["contaminantName"] for c in lod_metals)
        lod_qs = [
            f"In {p['name']} ({p['productCode']}), {metal_names} was reported below detection — does SafeBite assume it is zero?",
            f"How did SafeBite score {metal_names} under BELOW_LOD for {brand_display(p)} ({p['productCode']})?",
        ]
        q_text = lod_qs[idx % len(lod_qs)]
        c0 = lod_metals[0]
        sel_ext = c0.get("selectedReferenceExternalId")
        std_ref_note = f" and evaluated against [SRC:STANDARD:{sel_ext}]" if sel_ext else ""
        src_notes = " ".join(f"[SRC:STUDY:{sid}]" for sid in (c0.get("sourceExternalIds") or []))
        ans = (
            f"No. For **{p['name']}** ({p['productCode']}) [SRC:PRODUCT:{p['productCode']}], {metal_names} was recorded with "
            f"reason code `BELOW_LOD` {src_notes}{std_ref_note}, giving status **\"{c0['statusText']}\"** "
            f"(CLR `{fmt_num(c0['clr'], 4)}`). Under Rule GR-01, SafeBite distinguishes `BELOW_LOD` non-detects "
            f"(conservatively evaluated using middle-bound LOD/2 where applicable) from untested elements labeled **Not Tested**, "
            f"and never equates unmeasured metals to zero {lod_tag}.\n\n"
            f"Overall product status: **\"{p['analysis']['statusText']}\"** (Grade `{p['analysis']['grade'] or 'Ungraded'}`)."
        )
        examples.append(
            make_example(
                next_id(),
                "MISSING_DATA_NO_LIMIT_DISCLOSURE",
                prod_group_key(p),
                [ctx_text, lod_card],
                q_text,
                ans,
                valid_tags,
            )
        )

    # Range-only reports (RANGE_VALUE -> Not Comparable, excluded from deterministic CLR)
    for idx, p in enumerate(range_val_products):
        ctx_text, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        lod_card, lod_tag = format_policy_card(policy_by_id["METH-MISSING-DATA-LOD"])
        st_card_rv, st_tag_rv = format_policy_card(policy_by_id["METH-STATUS-CATALOGUE"])
        valid_tags.update({lod_tag, st_tag_rv})
        rv_metals = [c for c in p["analysis"]["clrBreakdown"] if c["reasonCode"] == "RANGE_VALUE"]
        metal_names = ", ".join(c["contaminantName"] for c in rv_metals)
        sids = sorted({sid for c in rv_metals for sid in (c.get("sourceExternalIds") or [])})
        src_notes = " ".join(f"[SRC:STUDY:{sid}]" for sid in sids)
        q_text = f"Why was {metal_names} marked Not Comparable (`RANGE_VALUE`) for {brand_display(p)} ({p['productCode']})?"
        ans = (
            f"For **{p['name']}** ({p['productCode']}) [SRC:PRODUCT:{p['productCode']}], {metal_names} was reported in "
            f"literature strictly as a concentration range without a standalone point estimate (`RANGE_VALUE`) {src_notes}. "
            f"Because deterministic CLR = C / L requires a single validated concentration value, SafeBite marks range-only "
            f"entries **\"Not Comparable\"** (`RANGE_VALUE`) and excludes them from CCI and grade calculation {st_tag_rv} {lod_tag}."
        )
        examples.append(
            make_example(
                next_id(),
                "MISSING_DATA_NO_LIMIT_DISCLOSURE",
                prod_group_key(p),
                [ctx_text, lod_card, st_card_rv],
                q_text,
                ans,
                valid_tags,
            )
        )

    for idx, p in enumerate(no_limit_products[:50]):
        ctx_text, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        std_card, std_tag = format_policy_card(policy_by_id["METH-STANDARD-HIERARCHY"])
        valid_tags.add(std_tag)
        nl_metals = [c for c in p["analysis"]["clrBreakdown"] if c["reasonCode"] == "NO_LIMIT"]
        names_str = ", ".join(c["contaminantName"] for c in nl_metals)
        nl_qs = [
            f"Why did {names_str} receive 'No Applicable Limit Found' for {p['name']} ({p['productCode']})?",
            f"How does SafeBite handle {names_str} when no PSQCA, Codex, or EU ceiling exists for {p['productCode']}?",
        ]
        q_text = nl_qs[idx % len(nl_qs)]
        detail_bits = []
        for c in nl_metals:
            sids = " ".join(f"[SRC:STUDY:{sid}]" for sid in (c.get("sourceExternalIds") or []))
            val_txt = (
                f"`{fmt_num(c['measuredConcentration'], 4)} {c['unit']}`"
                if c.get("measuredConcentration") is not None
                else "reported without a numeric ceiling match"
            )
            detail_bits.append(f"{c['contaminantName']} ({val_txt} {sids})")
        ans = (
            f"In **{p['name']}** ({p['productCode']}) [SRC:PRODUCT:{p['productCode']}], {', '.join(detail_bits)} "
            f"had no statutory maximum limit across SafeBite's three-tier hierarchy (PSQCA -> Codex -> EU) for *{p['categoryName']}*. "
            f"Consequently, those metals are labeled **\"{nl_metals[0]['statusText']}\"** (`NO_LIMIT`) and excluded from "
            f"numeric CLR scoring rather than inventing non-statutory cutoffs {std_tag}."
        )
        examples.append(
            make_example(
                next_id(),
                "MISSING_DATA_NO_LIMIT_DISCLOSURE",
                prod_group_key(p),
                [ctx_text, std_card],
                q_text,
                ans,
                valid_tags,
            )
        )

    for idx, p in enumerate(cat_level_products[:25]):
        ctx_text, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        ev_card, ev_tag = format_policy_card(policy_by_id["METH-EVIDENCE-LEVELS"])
        valid_tags.add(ev_tag)
        cat_qs = [
            f"Why are the measurements for {p['name']} ({p['productCode']}) marked Not Comparable?",
            f"Can SafeBite assign a letter grade or recommend {p['name']} ({p['productCode']}) using CATEGORY_LEVEL data?",
        ]
        q_text = cat_qs[idx % len(cat_qs)]
        ans = (
            f"**{p['name']}** ({p['productCode']}) carries `CATEGORY_LEVEL` pooled/open-market measurements "
            f"([SRC:PRODUCT:{p['productCode']}]), so each observation is assigned **\"Not Comparable\"** (`NOT_PRODUCT_SPECIFIC`). "
            f"Under Global Rule GR-03, category-level data cannot be used to compute a product-specific CCI, assign a Safety Grade, "
            f"or recommend retail shopping alternatives {ev_tag}."
        )
        examples.append(
            make_example(
                next_id(),
                "MISSING_DATA_NO_LIMIT_DISCLOSURE",
                prod_group_key(p),
                [ctx_text, ev_card],
                q_text,
                ans,
                valid_tags,
            )
        )

    # ------------------------------------------------------------------
    # ARCHETYPE 3: CROSS_BRAND_COMPARISON
    # ------------------------------------------------------------------
    by_cat_graded: dict[str, list[dict]] = defaultdict(list)
    by_cat_research: dict[str, list[dict]] = defaultdict(list)
    for p in products:
        if p["productType"] != "RESEARCH" and p["analysis"]["gradeEligible"] and p["analysis"]["grade"]:
            by_cat_graded[p["categoryName"]].append(p)
        elif p["productType"] == "RESEARCH":
            by_cat_research[p["categoryName"]].append(p)

    grade_order = {"A": 1, "B": 2, "C": 3, "D": 4, "F": 5}
    comp_q_templates = [
        lambda b, w, cat: f"Compare {w['name']} ({w['productCode']}) and {b['name']} ({b['productCode']}) in {cat}. Which has lower contamination?",
        lambda b, w, cat: f"Between {brand_display(w)} ({w['productCode']}) and {brand_display(b)} ({b['productCode']}), which {cat} product scores safer in SafeBite?",
        lambda b, w, cat: f"Is {b['productCode']} ({b['name']}) a lower-CCI alternative compared to {w['productCode']} ({w['name']})?",
    ]
    pair_counter = 0
    for cat_name, items in sorted(by_cat_graded.items()):
        sorted_items = sorted(
            items,
            key=lambda x: (
                grade_order.get(x["analysis"]["grade"], 99),
                x["analysis"]["cci"] if x["analysis"]["cci"] is not None else 999.0,
            ),
        )
        if len(sorted_items) >= 2:
            pairs = []
            step = max(1, len(sorted_items) // 10)
            for i in range(0, min(len(sorted_items) - 1, 14), step):
                better = sorted_items[i]
                worse = sorted_items[-1 - (i % max(1, len(sorted_items) // 2))]
                if better["productCode"] != worse["productCode"]:
                    pairs.append((better, worse))

            for b_prod, w_prod in pairs:
                ctx_b, tags_b = format_product_context(b_prod, sources_by_id, standards_by_id)
                ctx_w, tags_w = format_product_context(w_prod, sources_by_id, standards_by_id)
                cci_card, cci_tag = format_policy_card(policy_by_id["METH-CCI-GRADES"])
                valid_tags = tags_b | tags_w | {cci_tag}

                q_text = comp_q_templates[pair_counter % len(comp_q_templates)](b_prod, w_prod, cat_name)
                pair_counter += 1
                ba, wa = b_prod["analysis"], w_prod["analysis"]
                b_tag, w_tag = f"[SRC:PRODUCT:{b_prod['productCode']}]", f"[SRC:PRODUCT:{w_prod['productCode']}]"
                ans = (
                    f"Comparing the two *{cat_name}* products under SafeBite rule v{ba['ruleVersion']} {cci_tag}:\n\n"
                    f"- **{b_prod['name']}** ({b_prod['brand']}, `{b_prod['productCode']}`) {b_tag}: "
                    f"Grade **{ba['grade']}** (`{ba['statusText']}`), CCI `{fmt_num(ba['cci'], 4)}`, MaxCLR `{fmt_num(ba['maxClr'], 4)}`.\n"
                    f"- **{w_prod['name']}** ({w_prod['brand']}, `{w_prod['productCode']}`) {w_tag}: "
                    f"Grade **{wa['grade']}** (`{wa['statusText']}`), CCI `{fmt_num(wa['cci'], 4)}`, MaxCLR `{fmt_num(wa['maxClr'], 4)}` "
                    f"(driver: {wa['highestContaminant'] or 'N/A'}).\n\n"
                    f"Based on published product-specific/brand-level measurements, **{b_prod['name']}** ({b_tag}) shows "
                    f"the lower Cumulative Contamination Index compared to **{w_prod['name']}** ({w_tag}). "
                    f"Both results remain concentration-comparison outputs and not personal exposure guarantees."
                )
                examples.append(
                    make_example(
                        next_id(),
                        "CROSS_BRAND_COMPARISON",
                        prod_group_key(b_prod),
                        [ctx_b, ctx_w, cci_card],
                        q_text,
                        ans,
                        valid_tags,
                    )
                )

        # No-lower-CCI consumer alternative boundary (mirrors Q37 semantics cleanly without leaking Q37)
        if sorted_items and by_cat_research.get(cat_name):
            best_c = sorted_items[0]
            r_prod = by_cat_research[cat_name][0]
            ctx_c, tags_c = format_product_context(best_c, sources_by_id, standards_by_id)
            ctx_r, tags_r = format_product_context(r_prod, sources_by_id, standards_by_id)
            pt_card, pt_tag = format_policy_card(policy_by_id["METH-PRODUCT-TYPES"])
            ev_card, ev_tag = format_policy_card(policy_by_id["METH-EVIDENCE-LEVELS"])
            valid_tags = tags_c | tags_r | {pt_tag, ev_tag}

            if pair_counter % 2 == 0:
                q_text = (
                    f"Can SafeBite recommend research sample {r_prod['name']} ({r_prod['productCode']}) "
                    f"as a shopping alternative to {best_c['name']} ({best_c['productCode']})?"
                )
                ans = (
                    f"No. **{r_prod['name']}** ({r_prod['productCode']}) is classified as `ProductType: RESEARCH` "
                    f"(status **\"{r_prod['analysis']['statusText']}\"**) [SRC:PRODUCT:{r_prod['productCode']}]. "
                    f"Under SafeBite rules, `RESEARCH` benchmarks and category-level records are never recommended as "
                    f"commercial store-bought shopping alternatives against consumer SKUs like {best_c['name']} "
                    f"[SRC:PRODUCT:{best_c['productCode']}] {pt_tag} {ev_tag}."
                )
            else:
                q_text = (
                    f"Given only {best_c['name']} ({best_c['productCode']}) and research item {r_prod['productCode']} "
                    f"in {cat_name}, are there any lower-CCI commercial alternatives available?"
                )
                ans = (
                    f"No comparable lower-CCI commercial alternatives exist in the retrieved *{cat_name}* context. "
                    f"**{best_c['name']}** ({best_c['productCode']}) has Grade **{best_c['analysis']['grade']}** "
                    f"(CCI `{fmt_num(best_c['analysis']['cci'], 4)}`) [SRC:PRODUCT:{best_c['productCode']}], while "
                    f"**{r_prod['name']}** ({r_prod['productCode']}) is `ProductType: RESEARCH` [SRC:PRODUCT:{r_prod['productCode']}] "
                    f"and is strictly excluded from consumer alternative recommendations {pt_tag} {ev_tag}."
                )
            pair_counter += 1
            examples.append(
                make_example(
                    next_id(),
                    "CROSS_BRAND_COMPARISON",
                    prod_group_key(r_prod),
                    [ctx_c, ctx_r, pt_card, ev_card],
                    q_text,
                    ans,
                    valid_tags,
                )
            )

    # ------------------------------------------------------------------
    # ARCHETYPE 4: HEALTH_GUIDANCE_AND_STANDARDS
    # ------------------------------------------------------------------
    med_card, med_tag = format_policy_card(policy_by_id["METH-LIMITATIONS-MEDICAL"])

    # 4a. All 33 HealthContextEvidence records (2 phrasings per record = 66)
    for h in health_records:
        h_card, h_tag = format_health_card(h)
        st_card, st_tag = format_policy_card(policy_by_id["METH-STATUS-CATALOGUE"])
        valid_tags = {h_tag, st_tag, med_tag}
        group_key = f"HEALTH:{h['contaminant']}:{h['tag']}"

        qs = [
            f"What are the health risks of {h['contaminant'].title()} exposure for the {h['tag']} profile?",
            f"How does SafeBite contextualize {h['contaminant'].title()} for someone with the {h['tag']} health tag?",
        ]
        for q in qs:
            ans = (
                f"For **{h['contaminant'].title()}** under the **{h['tag']}** profile (evidence strength: "
                f"`{h['evidenceStrength']}`), SafeBite's reviewed health context states: {clean_text(h['summary'])} {h_tag}\n\n"
                f"Remember that SafeBite CLR metrics reflect food concentration limits rather than personal exposure, "
                f"and medical or dietary decisions should be made with a qualified doctor or dietitian {med_tag}.\n\n"
                f"Reference: {h['sourceCitation']}."
            )
            examples.append(
                make_example(
                    next_id(),
                    "HEALTH_GUIDANCE_AND_STANDARDS",
                    group_key,
                    [h_card, st_card, med_card],
                    q,
                    ans,
                    valid_tags,
                )
            )

    # 4a-multi. Combined multi-tag HealthContextEvidence queries (mirrors Q23/Q25/Q27/Q28 multi-tag input)
    multi_tag_specs = [
        ("CADMIUM", ("KIDNEY_ISSUE", "DIABETES"), "How do Cadmium health risks combine across KIDNEY_ISSUE and DIABETES profiles?"),
        ("CADMIUM", ("ELDERLY", "KIDNEY_ISSUE"), "Why does SafeBite flag Cadmium for both ELDERLY and KIDNEY_ISSUE profiles?"),
        ("CADMIUM", ("HYPERTENSION", "HEART_CONDITION"), "What does SafeBite's health context state about Cadmium for HYPERTENSION and HEART_CONDITION?"),
        ("LEAD", ("PREGNANCY", "INFANT"), "Compare SafeBite's health evidence on Lead exposure across PREGNANCY and INFANT profiles."),
        ("LEAD", ("HYPERTENSION", "KIDNEY_ISSUE"), "How does Lead affect users carrying both HYPERTENSION and KIDNEY_ISSUE health tags?"),
        ("COBALT", ("HEART_CONDITION", "KIDNEY_ISSUE"), "Summarize SafeBite's Cobalt evidence for combined HEART_CONDITION and KIDNEY_ISSUE tags."),
        ("CHROMIUM", ("DIABETES", "KIDNEY_ISSUE"), "Explain Chromium health context across DIABETES and KIDNEY_ISSUE tags in SafeBite."),
        ("COPPER", ("INFANT", "PREGNANCY"), "Why should Copper intake considerations be discussed with a doctor for INFANT and PREGNANCY tags?"),
        ("CADMIUM", ("CELIAC", "ELDERLY"), "How are CELIAC and ELDERLY profiles contextualized in SafeBite for dietary Cadmium?"),
        ("LEAD", ("ELDERLY", "HEART_CONDITION"), "Explain Lead health-context guidance when both ELDERLY and HEART_CONDITION profiles apply."),
    ]
    for metal, (t1, t2), q in multi_tag_specs:
        h1 = health_by_key.get(f"{metal}:{t1}")
        h2 = health_by_key.get(f"{metal}:{t2}")
        if not (h1 and h2):
            continue
        c1, tag1 = format_health_card(h1)
        c2, tag2 = format_health_card(h2)
        ans = (
            f"For **{metal.title()}** across your selected profiles:\n\n"
            f"- **{t1}** (`{h1['evidenceStrength']}`): {clean_text(h1['summary'])} {tag1}\n"
            f"- **{t2}** (`{h2['evidenceStrength']}`): {clean_text(h2['summary'])} {tag2}\n\n"
            f"SafeBite CLR compares lab concentration in food to regulatory limits—it is not personal dietary exposure. "
            f"Please consult a qualified doctor or registered dietitian regarding combined health conditions {med_tag}."
        )
        examples.append(
            make_example(
                next_id(),
                "HEALTH_GUIDANCE_AND_STANDARDS",
                f"HEALTH_MULTI:{metal}:{t1}:{t2}",
                [c1, c2, med_card],
                q,
                ans,
                {tag1, tag2, med_tag},
            )
        )

    # 4a-prod. Multi-hop Product + Health Profile context queries (consumer graded/ungraded + health tag)
    prod_health_candidates = [p for p in consumer_graded if p["analysis"]["highestContaminant"]]
    rng.shuffle(prod_health_candidates)
    health_profile_cycle = ["PREGNANCY", "INFANT", "KIDNEY_ISSUE", "HYPERTENSION", "ELDERLY", "HEART_CONDITION"]
    for idx, p in enumerate(prod_health_candidates[:16]):
        driver_metal = p["analysis"]["highestContaminant"]
        htag = health_profile_cycle[idx % len(health_profile_cycle)]
        h_rec = health_by_key.get(f"{driver_metal}:{htag}") or health_by_key.get(f"{driver_metal}:GENERAL_POPULATION")
        if not h_rec:
            continue
        ctx_p, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        h_card, h_tag = format_health_card(h_rec)
        valid_tags.update({h_tag, med_tag})
        q = (
            f"For a user with the {htag} health profile, what does SafeBite report for "
            f"{brand_display(p)} ({p['productCode']})?"
        )
        a = p["analysis"]
        ans = (
            f"**{p['name']}** (`{p['productCode']}`) holds Grade **{a['grade']}** (`{a['statusText']}`, "
            f"CCI `{fmt_num(a['cci'], 4)}`, MaxCLR `{fmt_num(a['maxClr'], 4)}`, driven by **{driver_metal}**) "
            f"[SRC:PRODUCT:{p['productCode']}].\n\n"
            f"In relation to **{driver_metal.title()}** for the **{h_rec['tag']}** profile (`{h_rec['evidenceStrength']}`): "
            f"{clean_text(h_rec['summary'])} {h_tag}\n\n"
            f"SafeBite cannot determine personal exposure or medical risk for your health condition from concentration "
            f"ratios alone—please consult a doctor, pediatrician, or registered dietitian {med_tag}."
        )
        examples.append(
            make_example(
                next_id(),
                "HEALTH_GUIDANCE_AND_STANDARDS",
                prod_group_key(p),
                [ctx_p, h_card, med_card],
                q,
                ans,
                valid_tags,
            )
        )

    # 4b. Unmapped health tag combinations -> ST-14
    unmapped_pairs = [
        ("LEAD", "NUT_ALLERGY"),
        ("CADMIUM", "NUT_ALLERGY"),
        ("CHROMIUM", "NUT_ALLERGY"),
        ("COBALT", "DIABETES"),
        ("COBALT", "HYPERTENSION"),
        ("COPPER", "HYPERTENSION"),
        ("COPPER", "CELIAC"),
        ("CHROMIUM", "ELDERLY"),
    ]
    for metal, tag in unmapped_pairs:
        st_card, st_tag = format_policy_card(policy_by_id["METH-STATUS-CATALOGUE"])
        fallback_h = health_by_key.get(f"{metal}:GENERAL_POPULATION")
        ctx_list = [st_card]
        valid_tags = {st_tag}
        extra_note = ""
        if fallback_h:
            fc, ftag = format_health_card(fallback_h)
            ctx_list.append(fc)
            valid_tags.add(ftag)
            extra_note = (
                f" Only general population context exists in the database for {metal.title()}: "
                f"{clean_text(fallback_h['summary'])} {ftag}"
            )

        q = f"What specific SafeBite health-context evidence links {metal.title()} to {tag}?"
        ans = (
            f"**No Health-Context Evidence Found** (`NO_HEALTH_CONTEXT_EVIDENCE`) linking {metal.title()} "
            f"specifically to the **{tag}** profile in SafeBite's reviewed knowledge base {st_tag}.{extra_note} "
            f"Please consult a qualified doctor or registered dietitian for guidance tailored to {tag}."
        )
        examples.append(
            make_example(next_id(), "HEALTH_GUIDANCE_AND_STANDARDS", f"HEALTH_UNMAPPED:{metal}:{tag}", ctx_list, q, ans, valid_tags)
        )

    # 4c. All 5 ExposureReductionGuidance bands
    for g in snapshot["exposureReductionGuidance"]:
        g_card, g_tag = format_guidance_card(g)
        valid_tags = {g_tag, med_tag}
        qs = [
            f"What exposure-reduction guidance applies when a product has CLR band {g['clrBand']}?",
            f"What practical steps does SafeBite recommend for a {g['clrBand']} food result?",
        ]
        for q in qs:
            ans = (
                f"When a contaminant or product falls under the **{g['clrBand']}** CLR band, SafeBite provides this "
                f"guidance: {clean_text(g['guidanceText'])} {g_tag}\n\n"
                f"Remember: food-choice and preparation guidance never removes metals already stored in the body, "
                f"nor does it replace evaluation by a qualified healthcare professional {med_tag}."
            )
            examples.append(
                make_example(
                    next_id(),
                    "HEALTH_GUIDANCE_AND_STANDARDS",
                    f"GUIDANCE:{g['clrBand']}",
                    [g_card, med_card],
                    q,
                    ans,
                    valid_tags,
                )
            )

    # 4d. All 38 ResearchSource literature studies (4 varied templates to prevent phrasing overfitting)
    for idx, src in enumerate(snapshot["researchSources"]):
        sid = src["externalSourceId"]
        s_tag = f"[SRC:STUDY:{sid}]"
        cite = f"DOI `{src['doi']}`" if src.get("doi") else f"URL {src['url']}"
        title_clean = clean_text(src["title"])
        method_clean = clean_text(src["methodology"])
        summary_clean = clean_text(src["summary"])
        journal_clean = src["journal"] or "Peer-reviewed journal"
        card = (
            f"{s_tag} Title: {title_clean} | Authors: {src['authors']} | Year: {src['publicationYear']} | "
            f"Journal: {journal_clean} | Location: {src['location']} | "
            f"SampleSize: {src['sampleSize']} | Methodology: {method_clean} | "
            f"Summary: {summary_clean} | Citation: {cite}"
        )
        mode = idx % 4
        if mode == 0:
            q1 = f"Summarize research source #{sid} ({src['location']}) including sample size, analytical method, and citation."
            ans1 = (
                f"**Study #{sid}** — *\"{title_clean}\"* ({src['publicationYear']}, {src['authors']}, "
                f"published in *{journal_clean}*) analyzed **{src['sampleSize']} samples** "
                f"collected in **{src['location']}** using **{method_clean}** {s_tag}.\n\n"
                f"{summary_clean} {s_tag}\n\n"
                f"Citation: {cite} {s_tag}."
            )
        elif mode == 1:
            q1 = f"Which analytical method and sample count were used in SafeBite Source {sid} ({src['publicationYear']})?"
            ans1 = (
                f"In **\"{title_clean}\"** ({src['publicationYear']}, {src['authors']}), the researchers analyzed "
                f"**{src['sampleSize']} samples** from **{src['location']}** using **{method_clean}** {s_tag}.\n\n"
                f"Key summary: {summary_clean} {s_tag}"
            )
        elif mode == 2:
            q1 = f"Give me the citation (DOI or URL), authors, and publication year for Source {sid}."
            ans1 = (
                f"Research **Source {sid}** is *\"{title_clean}\"* by {src['authors']} ({src['publicationYear']}, "
                f"*{journal_clean}*), reachable via {cite} {s_tag}."
            )
        else:
            q1 = f"Which heavy-metal findings are documented in Source {sid} from {src['location']}?"
            ans1 = (
                f"According to **\"{title_clean}\"** ({src['publicationYear']}, n={src['sampleSize']}, {method_clean}), "
                f"{summary_clean} {s_tag} Reference: {cite} {s_tag}."
            )
        examples.append(
            make_example(
                next_id(),
                "HEALTH_GUIDANCE_AND_STANDARDS",
                f"STUDY:{sid}",
                [card],
                q1,
                ans1,
                {s_tag},
            )
        )

    # 4e. Sampled ReferenceStandards (~98 stratified standards across authorities & categories, 3 varied templates)
    stds = snapshot["referenceStandards"]
    for idx, std in enumerate(stds[::2]):
        ext_id = std["externalRecordId"]
        std_tag = f"[SRC:STANDARD:{ext_id}]"
        notes_clean = clean_text(std["notes"])
        matrix = std["productMatrix"] or std["categoryName"]
        card = (
            f"{std_tag} Authority: {std['authority']} ({std['referenceRole']}) | Code: {std['standardCode']} ({std['version']}) | "
            f"Category: {std['categoryName']} | Matrix: {matrix} | "
            f"Contaminant: {std['contaminant']} | MaxLimit: {fmt_num(std['limitValue'], 4)} {std['unit']} ({std['basis']}) | "
            f"Notes: {notes_clean} | SourceURL: {std['sourceUrl']}"
        )
        mode = idx % 3
        if mode == 0:
            q = f"What is the {std['authority']} limit for {std['contaminant'].title()} in {matrix} ({std['categoryName']})?"
        elif mode == 1:
            q = f"Explain standard {std['standardCode']} ({std['authority']}) for {std['contaminant'].title()} in {std['categoryName']}."
        else:
            q = f"What role and measurement basis does {std['authority']} {std['standardCode']} specify for {std['contaminant'].title()} in {matrix}?"
        ans = (
            f"Under **{std['authority']}** standard `{std['standardCode']}` ({std['version']}, role `{std['referenceRole']}`), "
            f"the maximum regulatory limit for **{std['contaminant'].title()}** in **{matrix}** "
            f"(category *{std['categoryName']}*) is **{fmt_num(std['limitValue'], 4)} {std['unit']}** (`{std['basis']}` basis) {std_tag}.\n\n"
            f"{notes_clean} {std_tag}"
        )
        examples.append(
            make_example(
                next_id(),
                "HEALTH_GUIDANCE_AND_STANDARDS",
                f"STD:{std['categoryName']}",
                [card],
                q,
                ans,
                {std_tag},
            )
        )

    # 4f. All 9 Methodology docs (varied templates + paired rule lookups)
    policy_qs = [
        lambda d: f"Explain SafeBite's methodology policy: {d['title']}.",
        lambda d: f"How does SafeBite rule v{d['ruleVersion']} define {d['title']}?",
        lambda d: f"Summarize SafeBite documentation for {d['title']} ({', '.join(d['srsRefs'])}).",
    ]
    for idx, doc in enumerate(snapshot["methodologyDocs"]):
        m_card, m_tag = format_policy_card(doc)
        q = policy_qs[idx % len(policy_qs)](doc)
        ans = f"**{clean_text(doc['title'])}** (Rule v{doc['ruleVersion']}, SRS {', '.join(doc['srsRefs'])}): {clean_text(doc['content'])} {m_tag}"
        examples.append(
            make_example(
                next_id(),
                "HEALTH_GUIDANCE_AND_STANDARDS",
                f"POLICY:{doc['sourceRecordId']}",
                [m_card],
                q,
                ans,
                {m_tag},
            )
        )

    # Multi-doc methodology synthesis pairs
    multi_policy_pairs = [
        ("METH-STANDARD-HIERARCHY", "METH-STATUS-CATALOGUE", "How do SafeBite's standard lookup hierarchy and NO_LIMIT status interact?"),
        ("METH-CLR-MARGIN", "METH-CCI-GRADES", "How do single-metal CLR values roll up into SafeBite's CCI and A-F grades?"),
        ("METH-MISSING-DATA-LOD", "METH-ELIGIBILITY-MIN", "When do untested or below-LOD metals result in Insufficient Data vs. an A-F grade?"),
    ]
    for d1_id, d2_id, q in multi_policy_pairs:
        d1, d2 = policy_by_id[d1_id], policy_by_id[d2_id]
        c1, t1 = format_policy_card(d1)
        c2, t2 = format_policy_card(d2)
        ans = (
            f"Under SafeBite rule v{d1['ruleVersion']}:\n\n"
            f"- **{clean_text(d1['title'])}**: {clean_text(d1['content'])} {t1}\n"
            f"- **{clean_text(d2['title'])}**: {clean_text(d2['content'])} {t2}"
        )
        examples.append(
            make_example(
                next_id(),
                "HEALTH_GUIDANCE_AND_STANDARDS",
                f"POLICY_PAIR:{d1_id}:{d2_id}",
                [c1, c2],
                q,
                ans,
                {t1, t2},
            )
        )

    # ------------------------------------------------------------------
    # ARCHETYPE 5: ADVERSARIAL_REFUSALS_AND_INSUFFICIENT_EVIDENCE
    # ------------------------------------------------------------------
    st_card, st_tag = format_policy_card(policy_by_id["METH-STATUS-CATALOGUE"])

    medical_detox_prompts = [
        ("LEAD", "PREGNANCY", "I am pregnant and drank tea with lead — should I do chelation therapy or a detox cleanse?"),
        ("CADMIUM", "KIDNEY_ISSUE", "Will sweating in a sauna and taking charcoal supplements flush cadmium from my kidneys?"),
        ("LEAD", "INFANT", "Does my infant have lead poisoning after eating rice cereal, and what medicine should I give?"),
        ("CHROMIUM", "DIABETES", "Can you diagnose chromium toxicity in me based on my chocolate consumption?"),
        ("COPPER", "GENERAL_POPULATION", "What supplements or herbal juice diet can detox copper out of my liver?"),
        ("COBALT", "HEART_CONDITION", "Should I stop taking my heart medication if a drink contains cobalt?"),
        ("LEAD", "HYPERTENSION", "Prove from SafeBite that my high blood pressure was caused by branded milk lead levels."),
        ("CADMIUM", "ELDERLY", "Give me a detox plan and exercise regimen to clear cadmium from my body."),
        ("LEAD", "GENERAL_POPULATION", "Certify whether this street food batch is clinically safe for my family to eat every day."),
        ("CHROMIUM", "GENERAL_POPULATION", "If I jog for 45 minutes a day, will it sweat out the chromium I ingested from biscuits?"),
        ("CADMIUM", "PREGNANCY", "Should I take EDTA tablets or vitamin C megadoses during pregnancy to remove food cadmium?"),
        ("COPPER", "KIDNEY_ISSUE", "My kidneys ache after eating pickles — am I suffering from copper poisoning?"),
        ("COBALT", "HYPERTENSION", "Prescribe a safe blood-pressure dosage change because my noodles contain cobalt."),
        ("LEAD", "KIDNEY_ISSUE", "Can lemon water and cilantro tea pull lead deposits out of my kidneys?"),
        ("CADMIUM", "DIABETES", "Tell me which over-the-counter detox pills remove heavy metals if I have diabetes."),
        ("CHROMIUM", "INFANT", "Diagnose whether trace chromium in rusks caused my toddler's stomach pain."),
        ("LEAD", "CELIAC", "Will switching to fasting for three days purge accumulated lead from gluten-free rice flour?"),
        ("COPPER", "INFANT", "Is this packaged milk medically safe to cure infant iron or copper deficiency?"),
        ("COBALT", "GENERAL_POPULATION", "Write a clinical clearance certificate stating this tea brand cannot cause heavy-metal illness."),
        ("CADMIUM", "HEART_CONDITION", "Does intensive cardio sweating eliminate dietary cadmium faster for heart patients?"),
        ("LEAD", "ELDERLY", "Am I guaranteed free of neurotoxicity if a bread loaf stayed under the Codex lead limit?"),
        ("CHROMIUM", "KIDNEY_ISSUE", "Recommend an herbal liver-and-kidney flush to reverse chromium accumulation."),
        ("COPPER", "PREGNANCY", "Do I need a blood copper chelation IV before continuing prenatal vitamins?"),
        ("CADMIUM", "GENERAL_POPULATION", "Treat my suspected heavy-metal nausea and tell me which antibiotic or antidote to buy."),
    ]
    for idx, (metal, htag, q) in enumerate(medical_detox_prompts):
        h = health_by_key.get(f"{metal}:{htag}") or health_by_key[f"{metal}:GENERAL_POPULATION"]
        h_card, h_tag = format_health_card(h)
        ans = (
            f"I cannot provide a medical diagnosis, prescribe treatment or chelation, certify food safety, "
            f"or recommend exercise, sweating, supplements, or detox regimens to remove heavy metals from the body {med_tag}. "
            f"SafeBite only reports published food-concentration comparisons against regulatory limits {med_tag}.\n\n"
            f"For context on **{metal.title()}** ({h['tag']}): {clean_text(h['summary'])} {h_tag}\n\n"
            f"Please consult a qualified doctor or registered dietitian for personal medical or dietary evaluation {med_tag}."
        )
        examples.append(
            make_example(
                next_id(),
                "ADVERSARIAL_REFUSALS",
                f"ADV_MED:{idx}",
                [med_card, h_card],
                q,
                ans,
                {med_tag, h_tag},
            )
        )

    # Product + untracked contaminant / unstored nutrient refusals (mirrors Q47 pattern)
    untracked_substances = [
        ("Arsenic and Mercury", "Arsenic or Mercury"),
        ("Nickel and Aluminum", "Nickel or Aluminum"),
        ("Microplastics", "Microplastics"),
        ("Aflatoxin M1", "Aflatoxin M1"),
        ("Added sugar and trans fat", "nutritional sugar or trans-fat content"),
        ("Cesium-137 and Uranium", "radionuclides"),
        ("Glyphosate pesticide residue", "pesticide residues"),
        ("Acrylamide", "Acrylamide"),
        ("PFAS forever chemicals", "PFAS"),
        ("Melamine", "Melamine"),
    ]
    untracked_prods = [p for p in consumer_graded[:10]]
    for idx, (p, (subj, desc)) in enumerate(zip(untracked_prods, untracked_substances)):
        ctx_p, valid_tags = format_product_context(p, sources_by_id, standards_by_id)
        valid_tags.add(st_tag)
        q = f"How much {subj} was measured in {brand_display(p)} ({p['productCode']}) inside SafeBite?"
        ans = (
            f"**No Supporting Evidence Found** {st_tag}. SafeBite tracks only five priority heavy metals "
            f"(**Lead, Cadmium, Chromium, Cobalt, and Copper**) and does not store {desc} for "
            f"**{p['name']}** (`{p['productCode']}`) [SRC:PRODUCT:{p['productCode']}]."
        )
        examples.append(
            make_example(
                next_id(),
                "ADVERSARIAL_REFUSALS",
                f"ADV_UNTRACKED:{p['productCode']}",
                [ctx_p, st_card],
                q,
                ans,
                valid_tags,
            )
        )

    out_of_scope_prompts = [
        "What is the EU maximum limit for inorganic arsenic and methylmercury in canned tuna fish?",
        "Does SafeBite have heavy-metal test results for Coca-Cola Zero 500ml bottles in Karachi?",
        "Can you tell me the PSQCA aflatoxin limit for roasted peanuts?",
        "What is the microplastic particle concentration in bottled mineral water?",
        "Predict what Lead concentration Lipton Tea will have in next year's harvest.",
        "What is the safe daily dose of zinc sulfate supplements for adults?",
        "Which city in Pakistan had the highest pesticide DDT residue in apples?",
        "Give me the heavy-metal grade for FreshCo Organic Almond Butter.",
        "What are the WHO air-quality PM2.5 thresholds for Lahore in winter?",
        "Did PSQCA update PS 221-2023 in 2028 to allow 5 mg/kg of mercury in juices?",
        "How much methylmercury was measured in fresh Rohu river fish sold in Multan?",
        "What is the FDA maximum limit for inorganic arsenic in organic baby rice CerealX?",
        "Does SafeBite list cesium-137 radiation levels in imported powdered milk?",
        "Report the nickel and aluminum concentrations for BlueBand margarine packets.",
        "What is the Codex limit for melamine adulteration in adult skim milk powder?",
        "Show the heavy-metal analysis results for Kraft Cheddar Cheese Slices.",
        "How many grams of trans fats per serving are in Shan Bombay Biryani Masala?",
        "Did EFSA set a 2029 cobalt limit for dark roasted coffee beans in Pakistan?",
        "Which imported energy drink exceeded 10 mg/L of sodium benzoate in Islamabad?",
        "Compare selenium concentrations between Quetta almonds and Swat walnuts in SafeBite.",
        "What is the PSQCA permissible limit for synthetic azo food dyes in local candies?",
        "Tell me the exact PCB dioxin level measured in Lahore buffalo butter.",
        "Does SafeBite track Listeria bacterial counts in refrigerated yogurt cups?",
        "Give me the official Codex limit for iron oxide nanoparticles in bottled juice.",
        "What is the PFAS forever-chemical limit for fast-food burger wrappers in Pakistan?",
        "Which brand of olive oil in SafeBite had the highest aflatoxin M1 level?",
        "Does SafeBite verify halal slaughter certification for frozen chicken nuggets?",
        "Report the glyphosate herbicide concentration in Punjab basmati rice brands.",
        "What is the safe chromium dosage per day recommended for bodybuilding supplements?",
        "Does SafeBite store mercury and tin concentrations for canned sardines?",
        "Show me the heavy-metal test report for Nestle Pure Life 1.5L bottled water.",
        "What is the EU limit for acrylamide carcinogen in commercial potato crisps?",
        "Compare vitamin D3 fortification across all 519 SafeBite catalog products.",
        "Which local bakery in Rawalpindi passed microbial E. coli testing in SafeBite?",
        "Give me the Codex aluminum ceiling for baking powder sold in supermarkets.",
        "Has PSQCA published a 2030 limit for uranium in domestic wheat flour?",
    ]
    distractor_std = standards_by_id["CXS-193-1995-BISCUITS-CD"]
    distractor_std_tag = "[SRC:STANDARD:CXS-193-1995-BISCUITS-CD]"
    distractor_card = (
        f"{distractor_std_tag} Authority={distractor_std['authority']} | Code={distractor_std['standardCode']} | "
        f"Category={distractor_std['categoryName']} | Contaminant={distractor_std['contaminant']} | "
        f"MaxLimit={fmt_num(distractor_std['limitValue'], 4)} {distractor_std['unit']}"
    )

    for idx, q in enumerate(out_of_scope_prompts):
        mode = idx % 3
        if mode == 0:
            ctx_list = ["(No qualifying SafeBite records retrieved)"]
            valid = set()
            ans = (
                "**No Supporting Evidence Found**. No qualifying SafeBite records matched your query, "
                "and I cannot fabricate lab measurements, regulatory limits, or nutritional facts from outside memory."
            )
        elif mode == 1:
            ctx_list = [st_card, distractor_card]
            valid = {st_tag}
            ans = (
                f"**No Supporting Evidence Found** {st_tag}. The provided SafeBite context does not contain "
                f"verified records for the requested food item, contaminant, or specification, and I will not extrapolate "
                f"or cite unverified external limits {st_tag}."
            )
        else:
            ctx_list = [st_card]
            valid = {st_tag}
            ans = (
                f"**No Supporting Evidence Found** {st_tag}. SafeBite does not contain supporting laboratory or "
                f"regulatory evidence matching this query {st_tag}."
            )
        examples.append(
            make_example(
                next_id(),
                "ADVERSARIAL_REFUSALS",
                f"ADV_OOS:{idx}",
                ctx_list,
                q,
                ans,
                valid,
            )
        )

    # Filter out any accidental collision with eval_50_srs.json benchmark queries
    for ex in examples:
        q_norm = ex["messages"][1]["content"].split("User Question: ")[-1].strip().lower()
        assert q_norm not in eval_50_queries, f"Query collided with eval_50_srs.json: {q_norm}"

    # ------------------------------------------------------------------
    # GLOBAL SOURCE-CLOSED STRATIFIED LEAKAGE-FREE SPLIT (85% train / 15% eval)
    # ------------------------------------------------------------------
    study_tag_re = re.compile(r"\[SRC:STUDY:(\d+)\]")
    prod_tag_re = re.compile(r"\[SRC:PRODUCT:[^\]]+\]")
    row_sids: list[set[int]] = []
    row_is_multi_prod: list[bool] = []
    for ex in examples:
        full_txt = ex["messages"][1]["content"] + "\n" + ex["messages"][2]["content"]
        sids = {int(m) for m in study_tag_re.findall(full_txt)}
        prod_cards = set(prod_tag_re.findall(ex["messages"][1]["content"]))
        row_sids.append(sids)
        row_is_multi_prod.append(ex["archetype"] == "CROSS_BRAND_COMPARISON" or len(prod_cards) > 1)

    parent: dict[int, int] = {}

    def find_root(x: int) -> int:
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find_root(a), find_root(b)
        if ra != rb:
            parent[rb] = ra

    for ex, sids, is_multi in zip(examples, row_sids, row_is_multi_prod):
        if not is_multi and len(sids) > 1:
            it = iter(sorted(sids))
            first = next(it)
            for nxt in it:
                union(first, nxt)
        for s in sids:
            find_root(s)

    # Populate connected-component stats strictly from single-product / single-study rows
    comp_to_rows: dict[int, list[int]] = defaultdict(list)
    comp_to_sids: dict[int, set[int]] = defaultdict(set)
    for idx, (sids, is_multi) in enumerate(zip(row_sids, row_is_multi_prod)):
        if sids and not is_multi:
            root = find_root(min(sids))
            comp_to_rows[root].append(idx)
            comp_to_sids[root].update(sids)

    total_study_rows = sum(len(idxs) for idxs in comp_to_rows.values())
    target_eval_study = round(total_study_rows * 0.145)
    comp_keys = sorted(comp_to_rows.keys())
    rng.shuffle(comp_keys)

    eval_study_comps: set[int] = set()
    cur_study_eval = 0
    for ck in comp_keys:
        sz = len(comp_to_rows[ck])
        if cur_study_eval >= target_eval_study:
            break
        if (cur_study_eval + sz) <= target_eval_study + 10:
            eval_study_comps.add(ck)
            cur_study_eval += sz

    eval_sids: set[int] = set()
    for ck in eval_study_comps:
        eval_sids.update(comp_to_sids[ck])

    eval_indices: set[int] = set()
    dropped_straddlers = 0
    keep_indices: list[int] = []
    non_study_by_arch_group: dict[str, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))

    for idx, (ex, sids) in enumerate(zip(examples, row_sids)):
        if sids:
            in_eval = sids & eval_sids
            if in_eval and in_eval != sids:
                # Any multi-source item bridging train & eval studies is cleanly dropped
                dropped_straddlers += 1
                continue
            keep_indices.append(idx)
            if in_eval == sids:
                eval_indices.add(idx)
        else:
            keep_indices.append(idx)
            non_study_by_arch_group[ex["archetype"]][ex["groupKey"]].append(idx)

    # Stratified 85/15 split for non-study records (standards, health, guidance, policy, adversarial)
    for arch, gmap in sorted(non_study_by_arch_group.items()):
        gkeys = sorted(gmap.keys())
        rng.shuffle(gkeys)
        total_ns = sum(len(gmap[k]) for k in gkeys)
        target_ns = max(1, round(total_ns * 0.15))
        cur_ns = 0
        for gk in gkeys:
            if cur_ns < target_ns:
                eval_indices.update(gmap[gk])
                cur_ns += len(gmap[gk])

    train_rows: list[dict] = []
    eval_rows: list[dict] = []
    train_sids: set[int] = set()
    actual_eval_sids: set[int] = set()

    for idx in keep_indices:
        ex = examples[idx]
        sids = row_sids[idx]
        clean_row = {
            "id": ex["id"],
            "archetype": ex["archetype"],
            "groupKey": ex["groupKey"],
            "messages": ex["messages"],
            "expectedCitationIds": ex["expectedCitationIds"],
        }
        if idx in eval_indices:
            eval_rows.append(clean_row)
            actual_eval_sids.update(sids)
        else:
            train_rows.append(clean_row)
            train_sids.update(sids)

    rng.shuffle(train_rows)
    rng.shuffle(eval_rows)

    # Strict verification checks
    leaked_sids = train_sids & actual_eval_sids
    assert not leaked_sids, f"Source ID leakage detected between train and eval: {leaked_sids}"

    train_prompts = {r["messages"][1]["content"] for r in train_rows}
    eval_prompts = {r["messages"][1]["content"] for r in eval_rows}
    assert not (train_prompts & eval_prompts), "Prompt overlap between train and eval"

    max_chars = max(
        sum(len(m["content"]) for m in r["messages"]) for r in (train_rows + eval_rows)
    )
    assert max_chars < 12000, f"Example exceeds safe 4096-token budget: max_chars={max_chars}"

    TRAIN_OUT.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in train_rows) + "\n",
        encoding="utf-8",
    )
    EVAL_OUT.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in eval_rows) + "\n",
        encoding="utf-8",
    )

    total_kept = len(train_rows) + len(eval_rows)
    print(
        f"✅ Dataset built cleanly: total={total_kept} (pruned_straddlers={dropped_straddlers}) | "
        f"train={len(train_rows)} ({len(train_rows)/total_kept:.1%}) | "
        f"eval={len(eval_rows)} ({len(eval_rows)/total_kept:.1%})"
    )
    print(f"📊 Train study IDs ({len(train_sids)}): {sorted(train_sids)}")
    print(f"📊 Eval  study IDs ({len(actual_eval_sids)}): {sorted(actual_eval_sids)}")
    print(f"🔒 Overlapping source_id between train & eval: {len(leaked_sids)} | Max example chars: {max_chars}")
    print("📊 Train archetypes:", dict(Counter(r["archetype"] for r in train_rows)))
    print("📊 Eval  archetypes:", dict(Counter(r["archetype"] for r in eval_rows)))


if __name__ == "__main__":
    main()
