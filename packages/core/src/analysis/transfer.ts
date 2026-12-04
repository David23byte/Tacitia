import type { ConceptRecord, NormalizedTranscript, RestraintDecision } from "../types.js";

export interface TransferMatch {
  conceptSlug: string;
  evidenceQuote: string;
  sessionId: string;
}

/**
 * V1.2a: Deleted hardcoded 6-slug regex keyword transfer theater to prevent false
 * graduation (especially when `scaffoldExported` CLAUDE.md rules mask human recall).
 * Concepts graduate explicitly via user confirmation until V2 diff-backed verification lands.
 */
export function detectBehavioralTransfer(
  _transcript: NormalizedTranscript,
  _restraint: RestraintDecision,
  _existingConcepts: ConceptRecord[]
): TransferMatch[] {
  return [];
}
