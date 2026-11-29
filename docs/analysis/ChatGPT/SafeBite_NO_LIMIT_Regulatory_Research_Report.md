# SafeBite NO_LIMIT Regulatory Standards Research Report

**Research cut-off:** 29 November 2026  
**Input roadmap:** `NO_LIMIT_PRODUCTS_STANDARDS_ROADMAP.md` (v2.3.0 gap snapshot)  
**Dataset:** 32 category–contaminant gaps; exact category IDs copied from the supplied gap summary.

## Executive result

- 32 gaps were evaluated against the requested authorities PSQCA, Codex and EU Regulation 2023/915.
- The machine-readable output contains 96 authority-by-gap records (32 × 3) and 3 clearly separated advisory/comparator records.
- **No numerical statutory ML for chromium, cobalt or copper was verified in the reviewed Codex CXS 193 / specified commodity-standard texts.** Copper is expressly outside the CXS 193 public-health contaminant remit when it has only food/feed quality significance.
- **No EU 2023/915 ML for chromium, cobalt or copper was identified** in the current consolidated Annex I. The regulation’s honey entry is for lead; it is not a cadmium limit.
- The PSQCA public text contains some clear matrix-specific negative findings, but many workbook categories are mixed or have product standards whose complete contaminant clauses were not accessible/reviewed. Those stay `UNVERIFIED_IN_PUBLIC_TEXT` rather than being forced to `NO_STATUTORY_ML`.

## Status by authority

| Authority | Status | Records |
|---|---|---:|
| PSQCA | NO_STATUTORY_ML | 3 |
| PSQCA | UNVERIFIED_IN_PUBLIC_TEXT | 29 |
| Codex | NO_STATUTORY_ML | 32 |
| EU | NO_STATUTORY_ML | 32 |

## Confirmed PSQCA findings

1. **Packaged liquid milk, PS 5344-2022:** Table II lists lead, arsenic, cadmium, melamine and aflatoxin M1. It does not list copper or chromium. The table’s cadmium entry (1.0 ppm) is not a copper/chromium limit.
2. **Biscuits, PS 383 / SARS 0006-2023:** Table 1 lists lead (2.0 mg/kg) and arsenic (1.1 mg/kg). It does not list copper.
3. **Carbonated beverages, PS 1654-2019:** Table 1 lists mercury, cadmium, arsenic and lead; it does not list chromium or cobalt. This finding is restricted to carbonated beverages, not fruit juices.
4. **Pickles, PS 520-2013:** §5.2 directs covered products to Codex contaminant maximum levels rather than giving a standalone numerical Cr/Co/Cu ML. The category also contains canned vegetables for which PS 505-2007 requires separate review.
5. **Infant formula, PS 1688-2008:** §5.2 refers to Codex maximum levels; the explicit contaminant table lists lead at 0.02 mg/kg in the ready-to-use product. Copper/chromium nutrient specifications elsewhere in the standard are not contaminant MLs.
6. **Honey, PS 1934-2012:** the inspected text contains composition/quality requirements but no cadmium/cobalt ML. The document cover says 2nd Revision while the PSQCA file listing calls it 3rd Revision; preserve this discrepancy until PSQCA confirms the canonical version.
7. **Tea and spices:** PS 493-2012’s black-tea chemical table covers quality characteristics rather than heavy-metal MLs. PS 1742-2022 is specifically for chilli powder; it cannot stand for all spices/condiments.

## Codex and EU interpretation

- CXS 193-1995’s cadmium table includes product-specific MLs for some commodities (e.g., pulses, polished rice and wheat), but these are **cadmium** limits and cannot fill a chromium/cobalt/copper gap.
- CXS 193-1995 has no chromium or cobalt ML entries. Its scope clause explicitly excludes copper where it has only food/feed quality significance and no public-health significance.
- CXS 260-2007 (pickled fruits and vegetables) and CXS 247-2005 (fruit juices and nectars) refer to Codex contaminant MLs; they do not provide separate numeric Cr/Co/Cu limits in the reviewed text.
- CXS 12-1981 points honey to Codex heavy-metal MLs. CXS 193 has a honey row under its **lead** table (0.1 mg/kg), but no honey row in the **cadmium** table.
- The EU record is the consolidated Commission Regulation (EU) 2023/915, version 007.001, 19 August 2026. Annex I has a cadmium section but no cadmium honey entry; lead for honey is a different contaminant. No Cr/Co/Cu food ML was identified in the regulation.

## Advisory values kept separate

The advisory CSV/JSON contains only values with a clearly identified, product-specific matrix:

- FSSAI Copper: tea 150 mg/kg; coffee beans / dried or roasted chicory grouped at 30 mg/kg. Other FSSAI copper beverage entries were found but do not correspond to a copper NO_LIMIT row in this category and are not included as a gap-specific advisory record.
- WHO total chromium: 0.05 mg/L for drinking-water only. This is a health-based water guideline, not a food ML and not applicable to juice or carbonated soft drinks.

These values are not eligible for ingestion into the current SafeBite `StandardAuthority` enum. No cobalt value from SanPiN/EFSA was included because an authoritative, directly applicable numeric food ML was not verified.

## Implementation instructions

1. Keep every `NO_STATUTORY_ML` record with a null numeric limit. Do not store zero.
2. Keep every `UNVERIFIED_IN_PUBLIC_TEXT` record blocked from numeric grading; do not silently convert to no-limit or invent a number.
3. Split mixed category rows into product submatrices before grading. Particularly: carbonated drinks vs juices; canned vegetables vs pickles; black/green tea vs coffee; honey vs other sweeteners; chilli powder vs other spices; baby formula vs complementary baby foods.
4. Never compare an `mg/L` liquid result with an `mg/kg` solid limit without a validated density/conversion and matching matrix/basis. FSSAI’s water and soft-drink entries are explicitly volume-based; tea/coffee rows are mass-based.
5. Do not use nutrient values (e.g. copper/chromium nutrient minima or guidance upper levels in infant formula) as contaminant MLs.

## Files

- `SafeBite_NO_LIMIT_Regulatory_Research_Results.json` — required two-array JSON output.
- `SafeBite_NO_LIMIT_Regulatory_Research_Results.csv` — flattened 96 authority-by-gap records.
- `SafeBite_NO_LIMIT_Advisory_Values.csv` — FSSAI and WHO values, kept outside the current statutory-authority enum.

## Limitations

This is a public-text regulatory verification pass. The PSQCA product-standard collection is not uniformly indexed as complete text; absence of a searchable public clause is not proof that no provincial regulation, notified SRO, non-public PSQCA text, or later amendment exists. Accordingly, broad/mixed categories remain unverified where exact matrix coverage was not established. Obtain and review controlled/canonical PSQCA copies and the relevant provincial rules/gazettes before converting unresolved items into statutory database rules.
