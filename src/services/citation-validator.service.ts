export type CitationSourceType = "PRODUCT" | "STUDY" | "STANDARD" | "HEALTH" | "POLICY";

export interface ResolvedCitation {
  tag: string;
  sourceType: CitationSourceType;
  title: string;
  year: number | null;
  doi: string | null;
  url: string | null;
}

export interface CitationValidationResult {
  answer: string;
  citations: ResolvedCitation[];
  strippedTags: string[];
}

const CITATION_TAG_REGEX = /\[SRC:[A-Z0-9_]+:[^\]]+\]/g;

/**
 * Verifies every `[SRC:...]` tag emitted by the LLM against the retrieved context map (`FR-11-08`, `NFR-A-02`).
 * Any ungrounded or hallucinated tag is stripped before returning the simplified frontend citation list.
 */
export const citationValidatorService = {
  validateAndResolve(
    rawAnswer: string,
    allowedCitations: Map<string, ResolvedCitation>
  ): CitationValidationResult {
    const seenValid = new Map<string, ResolvedCitation>();
    const strippedSet = new Set<string>();

    const cleanedAnswer = rawAnswer
      .replace(CITATION_TAG_REGEX, (tag) => {
        const entry = allowedCitations.get(tag);
        if (!entry) {
          strippedSet.add(tag);
          return "";
        }
        if (!seenValid.has(tag)) {
          seenValid.set(tag, entry);
        }
        return tag;
      })
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ ([.,;:!?])/g, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return {
      answer: cleanedAnswer,
      citations: Array.from(seenValid.values()),
      strippedTags: Array.from(strippedSet),
    };
  },
};
