export interface ExposureGuidanceSeedRecord {
  clrBand: string;
  guidanceText: string;
  sourceCitation: string;
  reviewer: string;
  reviewDate: Date;
}

const REVIEWER = "SafeBite Nutrition Working Group";
const REVIEW_DATE = new Date("2026-11-28");

/**
 * Curated Exposure-Reduction Guidance records covering all CLR bands
 * plus non-conclusive statuses (SRS FR-17-01 to FR-17-04 & Section 3.4.8).
 * Band intensity is strictly a presentation rule, not a toxicological threshold (FR-17-02),
 * and never implies that exercise, sweating, supplements, detox products, or diets
 * remove heavy metals from the body (FR-17-03).
 */
export const EXPOSURE_REDUCTION_GUIDANCE_SEED: ExposureGuidanceSeedRecord[] = [
  {
    clrBand: "BELOW_LIMIT",
    guidanceText:
      "Reported heavy metal concentrations for tested contaminants are below the applicable regulatory limits (CLR < 0.80). Maintain a varied, balanced diet across multiple food brands and staples. SafeBite compares published concentrations to limits and does not estimate personal exposure or guarantee product safety.",
    sourceCitation:
      "Codex Alimentarius Commission (CXS 193-1995) General Principles for Contaminants in Food",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    clrBand: "CLOSE_TO_LIMIT",
    guidanceText:
      "Reported concentrations approach the applicable regulatory limit (0.80 <= CLR < 1.00). Consider reducing consumption frequency or portion size, avoiding routine use for infants and during pregnancy, rotating toward lower-contamination alternatives in this category, and consulting a doctor or dietitian if concerned.",
    sourceCitation:
      "WHO / FAO General Precautionary Dietary Exposure Guidance; Codex Alimentarius",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    clrBand: "AT_LIMIT",
    guidanceText:
      "Reported concentration reaches the applicable regulatory limit (CLR = 1.00). Consider reducing how often and how much of this product is consumed, avoiding it for infants and during pregnancy, choosing lower-contamination alternatives, and consulting a doctor or dietitian if concerned.",
    sourceCitation:
      "PSQCA & WHO Food Contaminant Precautionary Advisory",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    clrBand: "ABOVE_LIMIT",
    guidanceText:
      "Reported concentration exceeds the applicable regulatory limit (CLR > 1.00). Avoid regular consumption, avoid giving this product to infants or consuming it during pregnancy, select safer category alternatives with lower reported levels, and consult a doctor or dietitian if concerned.",
    sourceCitation:
      "PSQCA Statutory Compliance Framework & WHO Health Advisory",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
  {
    clrBand: "INSUFFICIENT_DATA",
    guidanceText:
      "For results labeled 'Not Tested', 'No Applicable Limit Found', or 'Not Comparable', no exposure-reduction conclusion is possible from the available evidence. Missing or non-comparable study measurements are never assumed to be zero.",
    sourceCitation:
      "SafeBite SRS v4.1 Precautionary Reporting Policy (FR-17-04, GR-01)",
    reviewer: REVIEWER,
    reviewDate: REVIEW_DATE,
  },
];
