import crypto from "node:crypto";
import type {
  CausalCatch,
  ConceptRecord,
  NormalizedTranscript,
  SessionRecord,
} from "../types.js";
import { evaluateRestraintGate } from "../gate/restraintGate.js";
import { buildCausalMirrorUserPrompt, CAUSAL_MIRROR_SYSTEM_PROMPT } from "./prompts.js";
import {
  callLlmForCausalCatch,
  detectProviderStatus,
  NoProviderConfiguredError,
} from "./provider.js";
import { normalizeConceptSlug } from "./taxonomy.js";
import { detectBehavioralTransfer, type TransferMatch } from "./transfer.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

export interface AnalyzeTranscriptOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  existingConcepts?: ConceptRecord[];
  timeoutMs?: number;
  retryBaseDelayMs?: number;
}

export interface AnalyzeTranscriptResult {
  session: SessionRecord;
  causalCatch: CausalCatch | null;
  transfers: TransferMatch[];
  status: "analyzed" | "silent" | "provider_required";
  notice?: string;
}

/**
 * Deterministically shuffles the 3 micro-unit choices using a hash of `seed`
 * and remaps `correctIndex`, preventing LLM positional bias (e.g. always Choice B).
 */
export function shuffleChoicesDeterministically(
  choices: [string, string, string] | string[],
  correctIndex: number,
  seed: string
): { choices: string[]; correctIndex: number } {
  const indexed = choices.map((text, idx) => ({ text, isCorrect: idx === correctIndex }));
  const digest = crypto.createHash("sha256").update(seed).digest();
  // Fisher-Yates over 3 elements using deterministic digest bytes
  for (let i = indexed.length - 1; i > 0; i -= 1) {
    const j = digest[i] % (i + 1);
    const tmp = indexed[i];
    indexed[i] = indexed[j];
    indexed[j] = tmp;
  }
  return {
    choices: indexed.map((item) => item.text),
    correctIndex: indexed.findIndex((item) => item.isCorrect),
  };
}

export async function analyzeTranscript(
  transcript: NormalizedTranscript,
  options: AnalyzeTranscriptOptions = {}
): Promise<AnalyzeTranscriptResult> {
  const restraint = evaluateRestraintGate(transcript);
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  // Strictly gate transfer detection to human coding sessions (never subagents or non-coding logs)
  const isHumanCodingSession =
    restraint.verdict !== "silent_subagent" && restraint.verdict !== "silent_non_coding";
  const transfers = isHumanCodingSession
    ? detectBehavioralTransfer(transcript, restraint, options.existingConcepts ?? [])
    : [];

  // Stay silent unless the Restraint Gate authorizes analysis
  if (restraint.verdict !== "analyze") {
    const session: SessionRecord = {
      id: transcript.id,
      title: transcript.title,
      source: transcript.source,
      sourcePath: transcript.sourcePath,
      model: transcript.model,
      createdAt: transcript.createdAt,
      analyzedAt: now,
      turnCount: restraint.signals.turnCount,
      userTurnCount: restraint.signals.userTurnCount,
      reworkCount: restraint.signals.reworkCount,
      redactedSecretCount: transcript.redactedSecretCount,
      restraint,
      catchIds: [],
      analysisProvider: "restraint_only",
    };

    return {
      session,
      causalCatch: null,
      transfers,
      status: "silent",
      notice: restraint.reason,
    };
  }

  const providerStatus = detectProviderStatus(options.env);
  if (!providerStatus.activeProvider) {
    const session: SessionRecord = {
      id: transcript.id,
      title: transcript.title,
      source: transcript.source,
      sourcePath: transcript.sourcePath,
      model: transcript.model,
      createdAt: transcript.createdAt,
      analyzedAt: now,
      turnCount: restraint.signals.turnCount,
      userTurnCount: restraint.signals.userTurnCount,
      reworkCount: restraint.signals.reworkCount,
      redactedSecretCount: transcript.redactedSecretCount,
      restraint,
      catchIds: [],
      analysisProvider: "restraint_only",
    };

    return {
      session,
      causalCatch: null,
      transfers,
      status: "provider_required",
      notice: new NoProviderConfiguredError().message,
    };
  }

  // Let typed provider errors (auth, timeout, schema failure) propagate explicitly — zero silent masking!
  const payload = await callLlmForCausalCatch({
    provider: providerStatus.activeProvider,
    systemPrompt: CAUSAL_MIRROR_SYSTEM_PROMPT,
    userPrompt: buildCausalMirrorUserPrompt(transcript, restraint, options.existingConcepts ?? []),
    env: options.env,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    retryBaseDelayMs: options.retryBaseDelayMs,
  });

  const normalizedSlug = normalizeConceptSlug(payload.conceptSlug);
  // C12: the catch id is unique per analysis run, not deterministic from
  // transcript + slug. The old deterministic id meant re-analysing the same
  // session with the same concept overwrote the previous catch — including
  // its answered micro-unit history. store.recordAnalysis() now also
  // preserves an answered/dismissed micro-unit when a session + concept is
  // re-analysed, so re-analysis is non-destructive on both layers.
  const catchId = `catch-${crypto
    .createHash("sha256")
    .update(`${transcript.id}:${normalizedSlug}:${now}`)
    .digest("hex")
    .slice(0, 16)}`;
  const microId = `mu-${catchId.slice(6)}`;
  const shuffled = shuffleChoicesDeterministically(
    payload.microUnit.choices,
    payload.microUnit.correctIndex,
    catchId
  );

  // Deterministically bind citedEditId ONLY to a verbatim local EditEvent (zero hallucinated diffs)
  const matchedEdit =
    payload.citedEditId && transcript.edits && transcript.edits.length > 0
      ? transcript.edits.find((e) => e.id === payload.citedEditId)
      : undefined;

  const causalCatch: CausalCatch = {
    id: catchId,
    sessionId: transcript.id,
    sessionTitle: transcript.title,
    sessionSource: transcript.source,
    createdAt: now,
    skillCalibration: payload.skillCalibration,
    triggerWindow:
      restraint.suggestedTrigger === "none" ? "morning_mirror" : restraint.suggestedTrigger,
    humanFraming: payload.humanFraming,
    aiBehavior: payload.aiBehavior,
    isAiComplicity: payload.isAiComplicity,
    evidenceExcerpt: payload.evidenceExcerpt,
    conceptSlug: normalizedSlug,
    conceptName: payload.conceptName,
    conceptCategory: payload.conceptCategory,
    conceptSummary: payload.conceptSummary,
    citedEdit: matchedEdit,
    filesTouched: matchedEdit ? transcript.filesTouched : undefined,
    diffAnnotation: matchedEdit && payload.diffAnnotation ? payload.diffAnnotation : undefined,
    realityCheck: payload.realityCheck,
    diffExpiresAt: matchedEdit ? new Date(nowMs + SEVEN_DAYS_MS).toISOString() : undefined,
    excerptExpiresAt: new Date(nowMs + FOURTEEN_DAYS_MS).toISOString(),
    microUnit: {
      id: microId,
      kind: payload.microUnit.kind,
      prompt: payload.microUnit.prompt,
      choices: shuffled.choices,
      correctIndex: shuffled.correctIndex,
      rationale: payload.microUnit.rationale,
      pinnableRule: payload.microUnit.pinnableRule,
    },
    dismissed: false,
  };

  const session: SessionRecord = {
    id: transcript.id,
    title: transcript.title,
    source: transcript.source,
    sourcePath: transcript.sourcePath,
    model: transcript.model,
    createdAt: transcript.createdAt,
    analyzedAt: now,
    turnCount: restraint.signals.turnCount,
    userTurnCount: restraint.signals.userTurnCount,
    reworkCount: restraint.signals.reworkCount,
    redactedSecretCount: transcript.redactedSecretCount,
    restraint,
    catchIds: [catchId],
    analysisProvider: providerStatus.activeProvider,
  };

  return { session, causalCatch, transfers, status: "analyzed" };
}
