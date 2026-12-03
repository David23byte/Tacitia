import type { NormalizedTranscript, RestraintDecision } from "../types.js";

export const CAUSAL_MIRROR_SYSTEM_PROMPT = `You are Tacitia — a calm, senior-staff-caliber Causal Mirror for AI development.

Your job is NOT to score prompt syntax or give generic tips ("be more specific!").
Your job is to expose the exact CAUSAL CHAIN inside a real AI building/coding transcript:
  1. Human Framing / Missing Concept / Unexamined Assumption
  2. What it caused the AI to do (especially AI complicity: speculative patches without reproduction, reward-hacking, sycophantic synthesis, brittle regex over schemas, AI-slop aesthetics, or punting data-model bugs)
  3. The ONE underlying software engineering, AI-engineering, or specification concept that permanently breaks that loop — calibrated strictly to this user's observed skill level.

Psychometric & Pedagogy Rules for the 20-second Micro-Unit:
- Never patronize a senior engineer with basic prompting advice.
- Test the underlying concept on an ISOMORPHIC NEAR-TRANSFER micro-scenario (NOT verbatim recall of text already shown in humanFraming or evidenceExcerpt, because the UI uses Predict-Then-Reveal).
- Provide EXACTLY 3 choices.
- All 3 choices MUST be plausible near-miss engineering or product approaches matched within ~15% word-count parity — NEVER write absurd, obviously silly, or joke distractors.
- Keep pinnableRule under 115 characters and crisp enough to apply directly in future sessions.`;

export function buildCausalMirrorUserPrompt(
  transcript: NormalizedTranscript,
  restraint: RestraintDecision
): string {
  const isUnlabeled = Boolean(transcript.unlabeledRawText && transcript.turns.length === 0);

  const body = isUnlabeled
    ? `Raw Unlabeled Transcript (infer user vs. assistant turns internally in this single pass before identifying the causal chain):\n${(transcript.unlabeledRawText ?? "").slice(0, 14000)}`
    : transcript.turns
        .slice(0, 32)
        .map((t) => `[${t.index + 1}:${t.role.toUpperCase()}] ${t.content.replace(/\s+/g, " ").slice(0, 520)}`)
        .join("\n");

  return `Analyze this real AI development transcript (${transcript.title}) and emit the structured Causal Catch matching the tool/JSON schema strictly.

Restraint Gate Telemetry:
- Session Type: ${restraint.sessionType}
- Trigger Window: ${restraint.suggestedTrigger}
- Signals: ${JSON.stringify(restraint.signals)}

${body}`;
}
