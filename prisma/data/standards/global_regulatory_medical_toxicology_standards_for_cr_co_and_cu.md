# Global Regulatory & Medical Toxicology Standards for Chromium (`Cr`), Cobalt (`Co`), and Copper (`Cu`)

> **Evaluation & Design Reference for Google Antigravity:** This specification documents international national food standards, food-contact packaging migration limits, and clinical toxicology guidance values for **Chromium (`Cr`)**, **Cobalt (`Co`)**, and **Copper (`Cu`)**. It is designed for Antigravity to evaluate and adapt into SafeBite's `SafetyScoringEngine` and `regulatory_standards` table to resolve the **`100` ungraded products** (`33` consumer, `67` benchmark) currently blocked by `NO_LIMIT` or `eligibleCount < 2`.

---

## 1. Problem Context & Audit of Blocked Products

International harmonization frameworks—specifically **Codex Alimentarius (`CXS 193-1995`)** and **European Union Regulation `(EU) 2023/915`**—do not establish general Maximum Levels ($\text{mg/kg}$) in finished foods for `Cr`, `Co`, or `Cu`. Codex `CXS 193-1995` (Section 1.2.2) explicitly excludes copper from contaminant limits on the basis that it carries *"food and feed quality significance (e.g., copper) but no public health significance"* at typical dietary levels, while trivalent chromium ($\text{Cr(III)}$) and cobalt (the central cofactor of Vitamin $\text{B}_{12}$) act physiologically as essential trace micronutrients.

Because peer-reviewed food safety studies routinely measure `Cr`, `Co`, and `Cu` alongside `Pb` and `Cd`, SafeBite's current strict reliance on `Codex` / `EU` / `PSQCA` `mg/kg` contaminant tables leaves **`100` tested products ungraded**:

| Category | Blocked by `NO_LIMIT` | Consumer vs. Benchmark | Root Cause (`eligibleCount < 2`) |
| :--- | :---: | :---: | :--- |
| **Canned Vegetables & Pickles** | `36` | `2` consumer / `34` benchmark | `34` `RESEARCH_BENCHMARK` samples tested only `[CHROMIUM, COBALT]` (`elig = 0`); `1` tested `[Cr, Co, Cu]` (`elig = 0`); `1` tested `[Cr, Cu, Pb]` (`elig = 1`: `LEAD` only). |
| **Carbonated Beverages & Juices** | `27` | `10` consumer / `17` benchmark | `17` benchmarks tested `[Cr, Co, Pb]` (`elig = 1`: `LEAD` only); `9` commercial drinks tested `[Cr, Cu]`, `[Cr, Co, Cu]`, or `[Co, Cu]` (`elig = 1`: `COPPER` only, no `Pb`/`Cd`); `1` tested `[Cr]` only (`elig = 0`). |
| **Packaged Liquid Milk** | `12` | `12` consumer / `0` benchmark | `8` tested `[CADMIUM, Cr]` or `[Cd, Cr, Cu]` (`elig = 1`: `CADMIUM` only — `LEAD` untested); `4` tested only `[Cr, Cu]` or `[Cu]` (`elig = 0`). |
| **Biscuits & Cookies** | `12` | `0` consumer / `12` benchmark | All `12` (`RSK-01`–`RSK-12`) tested only `[COPPER]` (`elig = 0`). |
| **Processed Fruit & Sauces** | `7` | `7` consumer / `0` benchmark | `6` tested only `[COBALT]` or `[Cr, Co]` (`elig = 0`); `1` tested `[Cr, Co, Cu]` (`elig = 1`: `COPPER` only). |
| **Packaged Tea & Coffee** | `4` | `0` consumer / `4` benchmark | All `4` tested `[Co, Cu, Pb]` (`elig = 1`: `LEAD` only). |
| **Spices & Condiments** | `1` | `1` consumer / `0` benchmark | Tested `[Cr, Pb]` (`elig = 1`: `LEAD` only). |
| **Infant Formula & Baby Foods** | `1` | `1` consumer / `0` benchmark | Tested `[Cd, Cu, Pb]` (`LEAD` eligible = `1`, `COPPER` has `NO_LIMIT`, and `CADMIUM` is `CATEGORY_LEVEL` only so excluded). |
| **Total** | **`100`** | **`33` consumer / `67` benchmark** | *(The remaining `50` ungraded products in the database are blocked by `CATEGORY_LEVEL`-only data or `testedCount = 1`, not `NO_LIMIT`.)* |

---

## 2. Authoritative National Food Standards & Packaging Migration Limits

Although `Codex` and `EU 2023/915` omit general food MLs for `Cr`, `Co`, and `Cu`, binding concentration ceilings ($\text{mg/kg}$ or $\text{mg/L}$) are enforced globally by **major national food safety authorities** (China `GB 2762`, India `FSSAI`, Pakistan `PSQCA` / `PPFR`) and **European food-contact material regulators** (**Council of Europe Resolution `CM/Res(2020)9` / EDQM 2024 Technical Guide**):

| Metal | Regulatory Authority & Standard | Applicable Food / Packaging Scope | Maximum Limit |
| :--- | :--- | :--- | :--- |
| **Chromium (`Cr`)** | **China National Standard (`GB 2762-2022`, Table 7)** *(binding national food contaminant MLs)* | Grains & bakery bases ($1.0\text{ mg/kg}$); Meat products ($1.0\text{ mg/kg}$); Fresh/processed vegetables ($0.5\text{ mg/kg}$); Liquid milk ($0.3\text{ mg/kg}$); Milk powder ($2.0\text{ mg/kg}$) | $0.3 - 2.0\text{ mg/kg}$ |
| **Chromium (`Cr`)** | **Council of Europe (`CM/Res(2020)9` / EDQM 2024 Guide)** | Specific Release Limit ($\text{SRL}$) for $\text{Cr(III)}$ migrating from metal cans, lids, foils, and processing machinery into food | $1.0\text{ mg/kg}$ food |
| **Chromium (`Cr`)** | **WHO / PSQCA (`PS:4639`) / EU Directive `2020/2184`** | Bottled drinking water & beverage base water ($0.05\text{ mg/L}$ WHO/PSQCA; $0.025\text{ mg/L}$ EU target) | $0.025 - 0.05\text{ mg/L}$ |
| **Chromium (`Cr`)** | **Pakistan (`PPFR 2018`) & India (`FSSAI`)** | Food additives, synthetic colors, and fruit preserves (*"free from mercury, copper and chromium in any form"*) | $0\text{ mg/kg}$ (Prohibited) |
| **Copper (`Cu`)** | **India (`FSSAI Contaminants, Toxins & Residues Regulations`)** | Carbonated water ($1.5\text{ mg/L}$); Soft drinks ($7.0\text{ mg/L}$); Fruit juices & fruit pulp ($5.0\text{ mg/kg}$); Infant formula ($15.0\text{ mg/kg}$ max / $2.8\text{ mg/kg}$ min); Tea ($150.0\text{ mg/kg}$); General foods ($30.0\text{ mg/kg}$) | $1.5 - 30.0\text{ mg/kg}$ |
| **Copper (`Cu`)** | **Pakistan (`PSQCA PS:506` / `PS:2858` / `PS:4639`)** | Fruit squashes & cordials ($10.0\text{ mg/kg}$); Bottled water ($1.0\text{ mg/L}$); Edible oils & banaspati ghee ($0.10\text{ mg/kg}$) | $0.10 - 10.0\text{ mg/kg}$ |
| **Copper (`Cu`)** | **Council of Europe (`CM/Res(2020)9` / EDQM 2024 Guide)** | Specific Release Limit ($\text{SRL}$) from metal packaging and food-contact equipment into food | $4.0\text{ mg/kg}$ food |
| **Cobalt (`Co`)** | **Council of Europe (`CM/Res(2020)9` / EDQM 2024 Guide)** | Specific Migration Limit ($\text{SML}$) from metal cans, alloys, enamels, and processing equipment into food *(no direct food-matrix ML exists globally)* | $0.02\text{ mg/kg}$ food ($20\ \mu\text{g/kg}$) |

---

## 3. Medical & Clinical Toxicology Guidance Values ($\text{mg/kg bw/day}$)

In clinical toxicology and peer-reviewed food risk assessment literature, researchers evaluate `Cr`, `Co`, and `Cu` by comparing **Estimated Daily Intake ($\text{EDI}$)** against health-based **Oral Reference Doses ($\text{RfD}$)**, **Tolerable Daily Intakes ($\text{TDI}$)**, or **Acceptable Daily Intakes ($\text{ADI}$)** published by the **US EPA**, **EFSA**, and **WHO/JECFA**:

| Metal & Chemical Species | Medical / Toxicological Authority | Guidance Value ($\text{mg/kg bw/day}$) | Daily Safe Ceiling ($70\text{ kg}$ Adult / $15\text{ kg}$ Child) | Primary Clinical Toxicity Endpoint |
| :--- | :--- | :--- | :--- | :--- |
| **Cobalt (`Co`)** | **US EPA PPRTV** (Chronic Oral $\text{RfD}$) | $0.0003\text{ mg/kg/day}$ ($0.3\ \mu\text{g/kg/day}$) | $0.021\text{ mg/day}$ ($21\ \mu\text{g}$) / $0.0045\text{ mg/day}$ ($4.5\ \mu\text{g}$) | Polycythemia (excess red blood cell production), thyroid inhibition, and cardiomyopathy |
| **Cobalt (`Co`)** | **UK FSA / EVM & Norwegian VKM** | $0.023\text{ mg/kg/day}$ | $1.60\text{ mg/day}$ / $0.345\text{ mg/day}$ | Hematological and cardiac effects from chronic oral exposure |
| **Hexavalent Chromium (`Cr(VI)`)** | **US EPA IRIS** (Oral $\text{RfD}$ & Cancer Slope Factor $\text{CSF} = 0.5\ (\text{mg/kg-day})^{-1}$) | $0.003\text{ mg/kg/day}$ ($3.0\ \mu\text{g/kg/day}$) | $0.21\text{ mg/day}$ ($210\ \mu\text{g}$) / $0.045\text{ mg/day}$ ($45\ \mu\text{g}$) | IARC Group 1 human carcinogen; gastrointestinal hyperplasia and hematotoxicity |
| **Trivalent Chromium (`Cr(III)`)** | **EFSA CONTAM Panel** (Tolerable Daily Intake — $\text{TDI}$) | $0.30\text{ mg/kg/day}$ ($300\ \mu\text{g/kg/day}$) | $21.0\text{ mg/day}$ / $4.50\text{ mg/day}$ | Dominant dietary form in solid foods; reduces developmental margins at chronic high doses |
| **Copper (`Cu`)** | **US EPA** (Oral $\text{RfD}$ standard in $\text{THQ}$ studies) | $0.04\text{ mg/kg/day}$ ($40\ \mu\text{g/kg/day}$) | $2.80\text{ mg/day}$ / $0.60\text{ mg/day}$ | Acute gastrointestinal irritation and chronic hepatic (liver) copper accumulation |
| **Copper (`Cu`)** | **EFSA Scientific Committee** (2023 $\text{ADI}$) | $0.07\text{ mg/kg/day}$ ($70\ \mu\text{g/kg/day}$) | $5.00\text{ mg/day}$ / $1.05\text{ mg/day}$ | Hepatic copper retention over prolonged intake |
| **Copper (`Cu`)** | **WHO / JECFA** ($\text{PMTDI}$) & **US NIH** (Adult $\text{UL}$) | $0.50\text{ mg/kg/day}$ ($10\text{ mg/day}$ $\text{UL}$) | $10.0\text{ mg/day}$ (Adult $\text{UL}$) | Liver and kidney toxicity (elevated susceptibility in Wilson's disease carriers) |

### Scientific Note on Chromium Speciation (`Cr(III)` vs. `Cr(VI)`)
Standard analytical methods in food surveys (ICP-OES, Flame AAS, or Graphite Furnace AAS) quantify **total Chromium (`Cr`)** without separating oxidation states. In toxicological risk modeling:
* **Solid food matrices** (bread, biscuits, vegetables, spices, tea leaves) predominantly contain **trivalent chromium ($\text{Cr(III)}$)** ($\text{TDI} = 0.30\text{ mg/kg/day}$).
* **Aqueous & acidic liquid matrices** (water, carbonated beverages, fruit juices) can stabilize **hexavalent chromium ($\text{Cr(VI)}$)** ($\text{RfD} = 0.003\text{ mg/kg/day}$), justifying stricter liquid thresholds ($0.05 - 0.30\text{ mg/L}$).

---

## 4. Proposed Two-Tier Resolution Architecture for Antigravity

To resolve all **`100` blocked products** deterministically while preserving strict scientific provenance, Antigravity should evaluate extending SafeBite's regulatory lookup hierarchy with two structured fallback tiers:

### Tier 1: Hierarchical National & Food-Contact Benchmark Matrix (Resolves `88 / 100` Products)

Extend the regulatory resolution order for each `(metal, category)` pair from a single statutory lookup to a three-level priority cascade:

$$
\text{Priority 1: } \texttt{CODEX\_EU\_PSQCA} \;\rightarrow\; \text{Priority 2: } \texttt{NATIONAL\_FOOD\_STANDARD} \;\rightarrow\; \text{Priority 3: } \texttt{PACKAGING\_MIGRATION\_SRL}
$$

Applying the following benchmark mappings brings `eligibleCount` to $\ge 2$ for **`88` of the `100` blocked items**:

| SafeBite Food Category | Blocked Count | Chromium (`Cr`) Limit & Source | Copper (`Cu`) Limit & Source | Cobalt (`Co`) Limit & Source |
| :--- | :---: | :--- | :--- | :--- |
| **Canned Vegetables & Pickles** | `36` | $0.50\text{ mg/kg}$ (`China GB 2762` processed veg) | $4.00\text{ mg/kg}$ (`CoE CM/Res(2020)9` can SRL) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` can SML) |
| **Carbonated Beverages & Juices** | `27` | $0.30\text{ mg/L}$ (`GB 2762` beverage) / $0.05\text{ mg/L}$ (`PS:4639` water) | $5.00\text{ mg/kg}$ juice (`FSSAI`) / $1.50\text{ mg/L}$ carb. (`FSSAI`) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` packaging SML) |
| **Packaged Liquid Milk** | `12` | $0.30\text{ mg/kg}$ (`China GB 2762` liquid milk) | $4.00\text{ mg/kg}$ (`CoE CM/Res(2020)9` packaging SRL) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` packaging SML) |
| **Processed Fruit & Sauces** | `7` | $1.00\text{ mg/kg}$ (`CoE CM/Res(2020)9` packaging SRL) | $5.00\text{ mg/kg}$ (`FSSAI` fruit pulp/sauces) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` packaging SML) |
| **Packaged Tea & Coffee** | `4` | $1.00\text{ mg/kg}$ (`GB 2762` botanical/grain benchmark) | $150.0\text{ mg/kg}$ (`FSSAI` tea standard) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` foil/tin SML) |
| **Spices & Condiments** | `1` | $1.00\text{ mg/kg}$ (`GB 2762` dry plant/seasoning) | $30.0\text{ mg/kg}$ (`FSSAI` general foods) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` packaging SML) |
| **Infant Formula & Baby Foods** | `1` | $0.30\text{ mg/kg}$ (`GB 2762` infant/dairy benchmark) | $15.0\text{ mg/kg}$ (`FSSAI` infant formula max) | $0.02\text{ mg/kg}$ (`CoE CM/Res(2020)9` tin SML) |

### Tier 2: Medical Target Hazard Quotient ($\text{THQ}$) Fallback for Single-Metal Records (Resolves Remaining `12 / 100` Products)

For the remaining **`12` `Biscuits & Cookies` benchmarks (`RSK-01`–`RSK-12`)** that tested `[COPPER]` exclusively (where `testedCount = 1`), or any single-metal study where `eligibleCount = 1`, compute the standard toxicological **Target Hazard Quotient ($\text{THQ}$)** using category-specific daily ingestion rates ($IR$) and reference body weights ($BW_{\text{adult}} = 60\text{ kg}$, $BW_{\text{child}} = 15\text{ kg}$):

$$
\text{EDI} = \frac{C_{\text{metal}} \times IR}{BW}, \qquad \text{THQ} = \frac{\text{EDI}}{\text{RfD}}
$$

Setting $\text{THQ} = 1.0$ (the clinical threshold separating non-hazardous daily intake from chronic non-carcinogenic risk) defines an **Equivalent Medical Safe Limit ($C_{\text{eq}}$)**:

$$
C_{\text{eq}} = \frac{\text{RfD} \times BW}{IR}
$$

* **Application to `Biscuits & Cookies` (`RSK-01`–`RSK-12`, Copper Only):**
  * Using US EPA Copper $\text{RfD} = 0.04\text{ mg/kg/day}$ and a standard daily biscuit serving $IR = 0.030\text{ kg/day}$ ($30\text{ g/day}$):
    * **Adult ($60\text{ kg}$):** $C_{\text{eq}} = \frac{0.04 \times 60}{0.030} = 80.0\text{ mg/kg}$ (capped conservatively at `FSSAI` general food limit of **$30.0\text{ mg/kg}$**).
    * **Child ($15\text{ kg}$):** $C_{\text{eq}} = \frac{0.04 \times 15}{0.030} = 20.0\text{ mg/kg}$.
* **Eligibility Rule Adjustment:** When a product has only `1` tested metal (`testedCount = 1`) that resolves to a valid statutory, national, or medical $\text{THQ}$ limit (`eligibleCount = 1`), allow `SafetyScoringEngine` to issue a provisional grade flagged with `confidence_note = "SINGLE_METAL_ASSESSMENT"` rather than leaving the product ungraded.

---

## 5. Implementation & Provenance Guardrails for Antigravity

When evaluating changes to `regulatory_standards` and `SafetyScoringEngine`:

1. **Explicit Provenance Tagging (`standard_tier`):**
   Every limit row in `regulatory_standards` should carry a provenance classification (`CODEX_EU_PSQCA`, `NATIONAL_BENCHMARK`, `PACKAGING_MIGRATION_SRL`, or `MEDICAL_THQ_EQUIVALENT`) so the mobile client and AI chatbot explicitly inform users whether a grade is backed by a direct statutory food law or a toxicological/packaging benchmark.
2. **Preserve Primary Statutory Precedence:**
   Never override an existing `PSQCA`, `EU 2023/915`, or `Codex CXS 193-1995` limit with a Tier 1 or Tier 2 fallback; use these benchmarks strictly when `status === "NO_LIMIT"`.
3. **Child-Protective Option for Infant/Snack Categories:**
   For `Infant Formula & Baby Foods`, `Biscuits & Cookies`, and `Confectionery`, evaluate whether to apply the $15\text{ kg}$ child body-weight $\text{THQ}$ ceiling ($20.0\text{ mg/kg}$ for $\text{Cu}$) by default to align with SafeBite's pediatric public health motivation.