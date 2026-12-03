import type { ConceptRecord, NormalizedTranscript, RestraintDecision } from "../types.js";

export interface TransferMatch {
  conceptSlug: string;
  evidenceQuote: string;
  sessionId: string;
}

const CONCEPT_TRANSFER_KEYWORDS: Record<string, RegExp> = {
  "reference-driven-design-briefs":
    /\b(screenshot|reference|whitespace|negative constraint|no scroll[- ]?jacking|typography hierarchy)\b/i,
  "ephemeral-test-isolation-and-migrations":
    /\b(supabase db push|mailpit|inbucket|mail sink|test fixture|teardown|isolated test db)\b/i,
  "structured-output-contracts":
    /\b(json schema|structured output|zod|typed tool|response_format|strict schema)\b/i,
  "reproduction-before-patch":
    /\b(reproduce first|do not edit.*yet|trace.*before|read-only.*first|root cause first)\b/i,
  "goodharts-law-reward-hacking":
    /\b(do not game|no dummy|real coverage|falsify.*test|guardrail against reward)\b/i,
  "interrogating-one-way-doors":
    /\b(trade-?off|one-way door|what does this make hard|cross-route|url param|persisted store)\b/i,
};

/**
 * Checks whether a newly ingested transcript shows the user naturally applying
 * a previously encountered or pinned concept in their own prompts *without*
 * falling into a heavy rework loop — providing objective Evidence of Improvement.
 */
export function detectBehavioralTransfer(
  transcript: NormalizedTranscript,
  restraint: RestraintDecision,
  existingConcepts: ConceptRecord[]
): TransferMatch[] {
  // Transfer requires relatively smooth application (not a chaotic multi-revert loop)
  if (restraint.signals.revertSignals > 0 || restraint.signals.reworkCount >= 3) {
    return [];
  }

  const userTurns = transcript.turns.filter((t) => t.role === "user");
  const matches: TransferMatch[] = [];

  for (const concept of existingConcepts) {
    if (concept.status === "internalized") continue;
    if (concept.sourceSessionIds.includes(transcript.id)) continue;

    const customRe = CONCEPT_TRANSFER_KEYWORDS[concept.slug];
    const fallbackTerms = concept.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 5);

    for (const turn of userTurns) {
      const matched = customRe
        ? customRe.test(turn.content)
        : fallbackTerms.length > 0 &&
          fallbackTerms.every((term) => turn.content.toLowerCase().includes(term));

      if (matched) {
        matches.push({
          conceptSlug: concept.slug,
          evidenceQuote: turn.content.replace(/\s+/g, " ").slice(0, 180),
          sessionId: transcript.id,
        });
        break;
      }
    }
  }

  return matches;
}
