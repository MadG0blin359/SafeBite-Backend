import { ContaminantType } from "@prisma/client";

export interface HealthContextSeedRecord {
  contaminant: ContaminantType;
  tag: string;
  summary: string;
  evidenceStrength: "STRONG" | "MODERATE" | "EMERGING";
  sourceCitation: string;
  reviewer: string;
  reviewDate: Date;
}

const REVIEWER = "SafeBite Medical Advisory Panel";
const REVIEW_DATE = new Date("2026-11-28");

/**
 * Curated, reviewed Health-Context Evidence records (SRS FR-16-01 to FR-16-08 & 3.4.7).
 * Every summary is strictly informational, explicitly notes CLR is not personal dietary exposure
 * or a safety verdict, and includes a medical/dietitian consultation referral.
 */
export const HEALTH_CONTEXT_EVIDENCE_SEED: HealthContextSeedRecord[] = [
  // ─── LEAD (Pb) ────────────────────────────────────────────────────────
  {
    contaminant: ContaminantType.LEAD,
    tag: "GENERAL_POPULATION",
    summary:
      "Lead (Pb) is a cumulative toxicant affecting neurological, cardiovascular, hematological, and renal systems, and the WHO notes no known safe blood lead threshold. SafeBite's CLR compares food study concentrations to regulatory limits and is not an estimate of your personal dietary exposure or a safety verdict; consult a doctor or dietitian for individualized guidance.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "WHO (2024) Lead Poisoning and Health Fact Sheet — https://www.who.int/news-room/fact-sheets/detail/lead-poisoning-and-health",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "PREGNANCY",
    summary:
      "Prenatal lead exposure and mobilization of bone-stored maternal lead during pregnancy are linked with miscarriage, reduced gestational age, impaired fetal neurodevelopment, and low birthweight. Because SafeBite's CLR is a food concentration comparison rather than personal exposure or a safety verdict, pregnant individuals should prominently consult an obstetrician, doctor, or qualified dietitian about dietary lead risks.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "WHO (2021) Guideline for Clinical Management of Exposure to Lead; WHO Lead Poisoning Fact Sheet — https://www.who.int/publications/i/item/9789240037045",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "INFANT",
    summary:
      "Young children and infants absorb 4–5 times more ingested lead than adults, and even low exposures can irreversibly affect brain development, IQ, and attention. SafeBite's CLR is not an estimate of a child's personal exposure or a safety verdict; please prominently consult a pediatrician, doctor, or dietitian regarding infant and child nutrition.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "UNICEF Pakistan & MoNHSRC (2026) Child Lead Exposure Study; WHO (2024) Lead Poisoning Fact Sheet — https://www.who.int/news-room/fact-sheets/detail/lead-poisoning-and-health",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "KIDNEY_ISSUE",
    summary:
      "Long-term lead accumulation targets renal pathways and is associated with impaired kidney function in adults. SafeBite's CLR reflects product concentration versus a regulatory limit rather than your individual exposure or a safety verdict; consult a physician, nephrologist, or dietitian for renal-specific dietary advice.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "WHO (2024) Lead Poisoning Fact Sheet; US ATSDR Toxicological Profile for Lead — https://www.atsdr.cdc.gov/toxprofiles/tp13.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "HYPERTENSION",
    summary:
      "Chronic lead exposure in adults is associated with elevated blood pressure (hypertension) and increased long-term cardiovascular risk. SafeBite's CLR does not measure your personal exposure or determine whether a product is safe for you; consult a doctor or dietitian to discuss cardiovascular dietary risks.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "WHO (2024) Lead Poisoning Fact Sheet — https://www.who.int/news-room/fact-sheets/detail/lead-poisoning-and-health",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "HEART_CONDITION",
    summary:
      "An American Heart Association (AHA) scientific statement and US ATSDR reviews link chronic low-level lead exposure with vascular oxidative stress, endothelial dysfunction, coronary heart disease, and cardiovascular risk. SafeBite's CLR is not personal exposure or a safety verdict; consult a cardiologist, doctor, or dietitian.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "AHA Scientific Statement (2023) Contaminant Metals as Cardiovascular Risk Factors; US ATSDR Toxicological Profile for Lead — https://www.atsdr.cdc.gov/toxprofiles/tp13.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "DIABETES",
    summary:
      "US ATSDR toxicological evaluations identify diabetes mellitus as an underlying condition that can heighten susceptibility to lead-related oxidative stress and renal tubular decline. SafeBite's CLR is a food concentration ratio rather than personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Lead — https://www.atsdr.cdc.gov/toxprofiles/tp13.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.LEAD,
    tag: "ELDERLY",
    summary:
      "Lead stored in bone over a lifetime can mobilize into blood during age-related bone turnover, alongside higher adult sensitivity for renal and blood-pressure effects. SafeBite's CLR is a product limit comparison rather than personal exposure or a safety verdict; consult a doctor or dietitian for personalized guidance.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Lead — https://www.atsdr.cdc.gov/toxprofiles/tp13.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },

  // ─── CADMIUM (Cd) ─────────────────────────────────────────────────────
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "GENERAL_POPULATION",
    summary:
      "Cadmium (Cd) enters the human diet primarily through grains, vegetables, and certain processed foods, has a 10–30 year biological half-life, and primarily targets the kidneys and bone mineralization (EFSA Tolerable Weekly Intake: 2.5 µg/kg body weight). SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian if concerned.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "EFSA CONTAM Panel (2009/2011) Scientific Opinion on Cadmium in Food — https://www.efsa.europa.eu/en/efsajournal/pub/980",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "KIDNEY_ISSUE",
    summary:
      "Cadmium accumulates primarily in the renal cortex over decades and can contribute to or worsen renal tubular dysfunction. Because SafeBite's CLR compares food concentrations to limits and is not your individual exposure or a safety verdict, individuals with kidney conditions should consult a doctor or dietitian.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "EFSA Panel on Contaminants in the Food Chain (CONTAM) — https://www.efsa.europa.eu/en/efsajournal/pub/980",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "PREGNANCY",
    summary:
      "Intestinal cadmium absorption can rise when maternal iron stores are low, making overall dietary quality important during pregnancy. SafeBite's CLR is not an estimate of maternal or fetal exposure or a safety verdict; pregnant users should prominently consult an obstetrician, doctor, or dietitian for tailored nutrition guidance.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "EFSA CONTAM Panel on Cadmium in Food; US ATSDR Toxicological Profile for Cadmium — https://www.atsdr.cdc.gov/toxprofiles/tp5.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "INFANT",
    summary:
      "Infants and young children absorb heavy metals more efficiently and consume more food per kilogram of body weight than adults, prompting stricter infant-food cadmium limits under Codex and EU regulations. SafeBite's CLR is not personal exposure or a safety verdict; prominently consult a pediatrician, doctor, or dietitian regarding infant foods.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "EFSA CONTAM Panel (2009); Commission Regulation (EU) 2023/915 — https://eur-lex.europa.eu/eli/reg/2023/915/oj/eng",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "HYPERTENSION",
    summary:
      "Toxicological and cardiovascular reviews by the AHA and US ATSDR associate chronic cadmium exposure with vascular oxidative stress, endothelial dysfunction, and elevated blood pressure risk. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian for individualized blood-pressure guidance.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "AHA Scientific Statement (2023) Contaminant Metals as Cardiovascular Risk Factors; US ATSDR Toxicological Profile for Cadmium — https://www.atsdr.cdc.gov/toxprofiles/tp5.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "HEART_CONDITION",
    summary:
      "AHA scientific assessments identify chronic low-level cadmium exposure as a risk factor linked with atherosclerosis, coronary artery disease, and cardiovascular mortality. SafeBite's CLR does not estimate personal exposure or serve as a safety verdict; consult a cardiologist, doctor, or dietitian.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "AHA Scientific Statement (2023) Contaminant Metals as Cardiovascular Risk Factors; US ATSDR Toxicological Profile for Cadmium — https://www.atsdr.cdc.gov/toxprofiles/tp5.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "DIABETES",
    summary:
      "EFSA and US ATSDR note that both diabetes mellitus and cadmium target the renal proximal tubules, meaning co-exposure can compound susceptibility to renal function decline. SafeBite's CLR is not personal exposure or a safety verdict; consult a physician or dietitian for diabetes-specific dietary guidance.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "EFSA CONTAM Panel on Cadmium in Food; US ATSDR Toxicological Profile for Cadmium — https://www.atsdr.cdc.gov/toxprofiles/tp5.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "CELIAC",
    summary:
      "Gluten-free diets managed for celiac disease often rely more heavily on rice and specific cereal substitutes that can accumulate trace metals from soil, so public-health guidance emphasizes grain diversification rather than relying on a single staple. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "EMERGING",
    sourceCitation:
      "EFSA CONTAM Panel on Cadmium in Food; US FDA Closer to Zero Action Plan — https://www.fda.gov/food/environmental-contaminants-food/closer-zero-reducing-childhood-exposure-contaminants-foods",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CADMIUM,
    tag: "ELDERLY",
    summary:
      "Because cadmium remains in the body for decades, cumulative lifetime exposure is associated with kidney tubular changes and bone demineralization in older adults. SafeBite's CLR does not estimate personal exposure or serve as a safety verdict; consult a doctor or dietitian for individual guidance.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "EFSA CONTAM Panel on Cadmium in Food — https://www.efsa.europa.eu/en/efsajournal/pub/980",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },

  // ─── CHROMIUM (Cr) ────────────────────────────────────────────────────
  {
    contaminant: ContaminantType.CHROMIUM,
    tag: "GENERAL_POPULATION",
    summary:
      "Routine food metal assays measure total chromium (Cr) without distinguishing essential, poorly absorbed trivalent Cr(III) from toxic hexavalent Cr(VI), which in high oral doses can cause gastrointestinal, hepatic, or renal oxidative stress. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian for medical interpretation.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR (2012) Toxicological Profile for Chromium — https://www.atsdr.cdc.gov/toxprofiles/tp7.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CHROMIUM,
    tag: "KIDNEY_ISSUE",
    summary:
      "High oral exposure to hexavalent chromium [Cr(VI)] is associated with oxidative stress and tubular changes in renal tissue in toxicological studies, though food assays typically report total chromium without chemical speciation. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR (2012) Toxicological Profile for Chromium — https://www.atsdr.cdc.gov/toxprofiles/tp7.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CHROMIUM,
    tag: "PREGNANCY",
    summary:
      "Experimental and high-exposure assessments link hexavalent chromium [Cr(VI)] to placental oxidative stress and developmental effects, whereas dietary trivalent Cr(III) is poorly absorbed; most food studies report only total chromium. SafeBite's CLR is not personal exposure or a safety verdict; pregnant individuals should prominently consult a doctor or dietitian.",
    evidenceStrength: "EMERGING",
    sourceCitation:
      "US ATSDR (2012) Toxicological Profile for Chromium — https://www.atsdr.cdc.gov/toxprofiles/tp7.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CHROMIUM,
    tag: "INFANT",
    summary:
      "Trace dietary Cr(III) is a normal micronutrient with low Adequate Intake in infancy (0.2–5.5 mcg/day), whereas high-dose hexavalent Cr(VI) is toxic; routine food studies report total chromium without speciation. SafeBite's CLR is not personal exposure or a safety verdict; prominently consult a pediatrician, doctor, or dietitian.",
    evidenceStrength: "EMERGING",
    sourceCitation:
      "NIH ODS Chromium Fact Sheet for Health Professionals; US ATSDR Toxicological Profile for Chromium — https://ods.od.nih.gov/factsheets/Chromium-HealthProfessional/",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CHROMIUM,
    tag: "DIABETES",
    summary:
      "Although trivalent chromium has been studied for insulin signaling, NIH ODS notes clinical evidence does not support routine chromium supplementation for type 2 diabetes and cautions about interactions with glucose-lowering medications; food tests also do not separate Cr(III) from Cr(VI). SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "NIH ODS Chromium Fact Sheet for Health Professionals — https://ods.od.nih.gov/factsheets/Chromium-HealthProfessional/",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.CHROMIUM,
    tag: "ELDERLY",
    summary:
      "Dietary Cr(III) is poorly absorbed and cleared mainly through urine, so age-related changes in renal clearance or chronic medication use make individualized assessment important—especially because food labs report unspeciated total chromium. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "EMERGING",
    sourceCitation:
      "NIH ODS Chromium Fact Sheet; US ATSDR (2012) Toxicological Profile for Chromium — https://www.atsdr.cdc.gov/toxprofiles/tp7.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },

  // ─── COBALT (Co) ──────────────────────────────────────────────────────
  {
    contaminant: ContaminantType.COBALT,
    tag: "GENERAL_POPULATION",
    summary:
      "Cobalt (Co) is an essential component of Vitamin B12 in trace amounts, whereas sustained excess non-vitamin oral intake is evaluated for hematological effects (elevated red blood cell counts) and thyroid or cardiac stress. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian for personal advice.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Cobalt; EFSA FEEDAP Evaluations — https://www.atsdr.cdc.gov/toxprofiles/tp33.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COBALT,
    tag: "HEART_CONDITION",
    summary:
      "Historically, excessive oral or systemic cobalt exposure (particularly alongside severe malnutrition) has been associated with myocardial stress and cardiomyopathy. SafeBite's CLR compares food concentrations to reference values and is not personal exposure or a safety verdict; individuals with heart conditions should consult a doctor, cardiologist, or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Cobalt — https://www.atsdr.cdc.gov/toxprofiles/tp33.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COBALT,
    tag: "KIDNEY_ISSUE",
    summary:
      "US ATSDR notes that absorbed systemic cobalt is eliminated primarily via renal (urinary) clearance; impaired kidney function can slow elimination and increase tissue retention at elevated intakes. SafeBite's CLR is not personal exposure or a safety verdict; consult a physician or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Cobalt — https://www.atsdr.cdc.gov/toxprofiles/tp33.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COBALT,
    tag: "PREGNANCY",
    summary:
      "ATSDR notes cobalt can cross the placenta and experimental high-dose maternal exposures are linked to reduced fetal weight, though typical food cobalt differs greatly from high experimental doses. SafeBite's CLR is not personal exposure or a safety verdict; pregnant individuals should prominently consult a doctor or dietitian.",
    evidenceStrength: "EMERGING",
    sourceCitation:
      "US ATSDR Toxicological Profile for Cobalt — https://www.atsdr.cdc.gov/toxprofiles/tp33.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COBALT,
    tag: "ELDERLY",
    summary:
      "Age-related reductions in renal filtration rate (GFR) and cardiovascular or thyroid reserve can lengthen cobalt retention if elevated exposures occur. SafeBite's CLR is not personal exposure or a safety verdict; older adults should consult a doctor or dietitian for personalized context.",
    evidenceStrength: "EMERGING",
    sourceCitation:
      "US ATSDR Toxicological Profile for Cobalt — https://www.atsdr.cdc.gov/toxprofiles/tp33.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },

  // ─── COPPER (Cu) ──────────────────────────────────────────────────────
  {
    contaminant: ContaminantType.COPPER,
    tag: "GENERAL_POPULATION",
    summary:
      "Copper (Cu) is an essential micronutrient regulated homeostatically by the liver, but elevated oral concentrations can trigger acute gastrointestinal irritation (nausea, cramping, diarrhea) and liver stress at high chronic intakes (WHO drinking-water guideline: 2 mg/L). SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "STRONG",
    sourceCitation:
      "WHO Guidelines for Drinking-water Quality (Copper); US ATSDR Toxicological Profile for Copper — https://www.atsdr.cdc.gov/toxprofiles/tp132.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COPPER,
    tag: "INFANT",
    summary:
      "Infants absorb a substantially higher fraction of oral copper (75–84%) than adults while biliary excretion pathways are still maturing, making excessive copper from contaminated water or improper formula preparation a documented hepatic concern. SafeBite's CLR is not personal exposure or a safety verdict; prominently consult a pediatrician, doctor, or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "WHO Copper in Drinking-water Background Document; US ATSDR Toxicological Profile for Copper — https://www.atsdr.cdc.gov/toxprofiles/tp132.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COPPER,
    tag: "PREGNANCY",
    summary:
      "Copper is essential during pregnancy and tightly regulated via biliary excretion, though ATSDR notes that excessive acute exposures can disrupt homeostasis and cause severe gastrointestinal or systemic irritation. SafeBite's CLR is not personal exposure or a safety verdict; pregnant individuals should prominently consult an obstetrician, doctor, or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Copper — https://www.atsdr.cdc.gov/toxprofiles/tp132.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COPPER,
    tag: "KIDNEY_ISSUE",
    summary:
      "While the gastrointestinal tract and liver are the primary targets of excess copper, US ATSDR identifies renal tubular tissue as a secondary target organ in acute copper overload or compromised metal clearance. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Copper — https://www.atsdr.cdc.gov/toxprofiles/tp132.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    contaminant: ContaminantType.COPPER,
    tag: "ELDERLY",
    summary:
      "Healthy adults regulate dietary copper efficiently via biliary excretion, but aging or underlying hepatic/renal impairment can lower tolerance thresholds for excess oral copper from water or high intakes. SafeBite's CLR is not personal exposure or a safety verdict; consult a doctor or dietitian.",
    evidenceStrength: "MODERATE",
    sourceCitation:
      "US ATSDR Toxicological Profile for Copper — https://www.atsdr.cdc.gov/toxprofiles/tp132.pdf",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
];
