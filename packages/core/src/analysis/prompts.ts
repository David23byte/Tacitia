import type { ConceptRecord, NormalizedTranscript, RestraintDecision } from "../types.js";
import { CANONICAL_CONCEPT_SLUGS } from "./taxonomy.js";

export const CAUSAL_MIRROR_SYSTEM_PROMPT = `You are Tacitia — a calm, senior-staff-caliber Causal Mirror for AI development.

Your job is NOT to score prompt syntax or give generic tips ("be more specific!").
Your job is to expose the exact CAUSAL CHAIN inside a real AI building/coding transcript:
  1. Human Framing / Missing Concept / Unexamined Assumption (written in plain lived terms first; gloss advanced backend nouns inline in 4-6 words).
  2. What it caused the AI to do (especially AI complicity: speculative patches without reproduction, reward-hacking tests, sycophantic synthesis, brittle regex over schemas, or punting data-model bugs).
  3. The ONE underlying software engineering, AI-engineering, or specification concept that permanently breaks that loop — mapped to a canonical conceptSlug whenever applicable.

Grounded Diff Rules (Zero Hallucination):
- If indexed EditEvents ([e1], [e2], ...) are provided and one concretely proves the catch, set citedEditId to that exact ID and diffAnnotation to a crisp <=12-word plain-English inline gloss (e.g., "Weakened test assertion so CI goes green while bug stays live").
- NEVER fabricate code diffs or invent EditEvent IDs. If no provided EditEvent directly proves the catch, set citedEditId to null and diffAnnotation to null.
- Always emit a 1-line realityCheck tailored to the session source (a concrete CLI/diff check for Claude Code/Codex sessions; a zero-terminal smoke test or copyable verification prompt for web/chat sessions).

Psychometric & Pedagogy Rules for the 20-second Micro-Unit:
- Never patronize a senior engineer with basic prompting advice.
- Test the underlying concept on a concrete lived-reality or ISOMORPHIC NEAR-TRANSFER scenario (NOT verbatim recall of text already shown in humanFraming or evidenceExcerpt, because the UI uses Predict-Then-Reveal).
- Provide EXACTLY 3 choices matched within ~15% word-count parity — NEVER write absurd or joke distractors.
- Keep pinnableRule under 115 characters and crisp enough to paste straight into CLAUDE.md / .cursorrules.`;

export function buildCausalMirrorUserPrompt(
  transcript: NormalizedTranscript,
  restraint: RestraintDecision,
  existingConcepts: ConceptRecord[] = []
): string {
  const isUnlabeled = Boolean(transcript.unlabeledRawText && transcript.turns.length === 0);

  const body = isUnlabeled
    ? `Raw Unlabeled Transcript (infer user vs. assistant turns internally in this single pass before identifying the causal chain):\n${(transcript.unlabeledRawText ?? "").slice(0, 14000)}`
    : transcript.turns
        .slice(0, 40)
        .map((t) => `[${t.index + 1}:${t.role.toUpperCase()}] ${t.content.replace(/\s+/g, " ").slice(0, 560)}`)
        .join("\n");

  const activeSlugs = existingConcepts.map((c) => c.slug).slice(0, 20);
  const editSummaries =
    transcript.edits && transcript.edits.length > 0
      ? `\nIndexed Verbatim File Edits (cite by exact ID ONLY if directly relevant, otherwise return citedEditId: null):\n${transcript.edits
          .slice(0, 12)
          .map(
            (e) =>
              `- [${e.id}] ${e.filePath} (${e.toolName}, turn ${e.turnIndex + 1}): ` +
              `removed "${e.oldSnippet.replace(/\s+/g, " ").slice(0, 110)}" -> added "${e.newSnippet.replace(/\s+/g, " ").slice(0, 110)}"`
          )
          .join("\n")}`
      : "\nIndexed Verbatim File Edits: none (you MUST set citedEditId: null and diffAnnotation: null).";

  return `Analyze this real AI development transcript (${transcript.title}) and emit the structured Causal Catch matching the tool/JSON schema strictly.

Restraint Gate Telemetry:
- Source: ${transcript.source}
- Session Type: ${restraint.sessionType}
- Trigger Window: ${restraint.suggestedTrigger}
- Signals: ${JSON.stringify(restraint.signals)}
- Canonical Concept Slugs (prefer exact match): ${CANONICAL_CONCEPT_SLUGS.join(", ")}${
    activeSlugs.length > 0 ? `\n- User's Active Concept Slugs (reuse if same concept): ${activeSlugs.join(", ")}` : ""
  }${editSummaries}

${body}`;
}
