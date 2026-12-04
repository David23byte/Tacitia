import { z } from "zod";

export const TranscriptSourceSchema = z.enum([
  "claude_code_jsonl",
  "codex_jsonl",
  "claude_ai_markdown",
  "claude_ai_json",
  "tca_jsonl",
  "pasted_text",
  "demo_fixture",
]);
export type TranscriptSource = z.infer<typeof TranscriptSourceSchema>;

export const TurnSchema = z.object({
  index: z.number().int().nonnegative(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  timestamp: z.string().optional(),
  hasToolUse: z.boolean().optional(),
});
export type Turn = z.infer<typeof TurnSchema>;

export const EditEventSchema = z.object({
  id: z.string().min(1),
  turnIndex: z.number().int().nonnegative(),
  filePath: z.string().min(1),
  toolName: z.string().min(1).default("Edit"),
  oldSnippet: z.string(),
  newSnippet: z.string(),
});
export type EditEvent = z.infer<typeof EditEventSchema>;

export const FileTouchSummarySchema = z.object({
  filePath: z.string().min(1),
  editCount: z.number().int().nonnegative(),
});
export type FileTouchSummary = z.infer<typeof FileTouchSummarySchema>;

export const NormalizedTranscriptSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  source: TranscriptSourceSchema,
  sourcePath: z.string().optional(),
  model: z.string().optional(),
  createdAt: z.string(),
  turns: z.array(TurnSchema),
  /** Deterministically extracted, secret-redacted file edits (kept off-LLM; cited by ID). */
  edits: z.array(EditEventSchema).optional(),
  filesTouched: z.array(FileTouchSummarySchema).optional(),
  /**
   * Present when raw unlabeled Claude.ai/web text was pasted without explicit
   * speaker headers; analyzed in a single pass by a configured LLM.
   */
  unlabeledRawText: z.string().optional(),
  redactedSecretCount: z.number().int().nonnegative().default(0),
});
export type NormalizedTranscript = z.infer<typeof NormalizedTranscriptSchema>;

export const RestraintVerdictSchema = z.enum([
  "analyze",
  "silent_subagent",
  "silent_smooth",
  "silent_non_coding",
  "defer_acute_frustration",
]);
export type RestraintVerdict = z.infer<typeof RestraintVerdictSchema>;

export const FrictionSignalsSchema = z.object({
  turnCount: z.number().int().nonnegative(),
  userTurnCount: z.number().int().nonnegative(),
  reworkCount: z.number().int().nonnegative(),
  revertSignals: z.number().int().nonnegative(),
  jargonConfusionCount: z.number().int().nonnegative(),
  buildTestDeployWaits: z.number().int().nonnegative(),
  interruptCount: z.number().int().nonnegative(),
  promptMythSignals: z.number().int().nonnegative(),
  defaultAcceptanceSignals: z.number().int().nonnegative(),
  acuteFrustrationSignals: z.number().int().nonnegative(),
  isUnlabeledRawPaste: z.boolean().default(false),
});
export type FrictionSignals = z.infer<typeof FrictionSignalsSchema>;

export const RestraintDecisionSchema = z.object({
  verdict: RestraintVerdictSchema,
  reason: z.string(),
  suggestedTrigger: z.enum([
    "none",
    "post_rework_or_revert",
    "build_test_deploy_wait",
    "long_agent_run_wait",
    "morning_mirror",
  ]),
  sessionType: z.enum([
    "debugging",
    "ai_agent_engineering",
    "feature_build",
    "refactor_review",
    "infra_deploy_ops",
    "exploration_qa",
    "other",
  ]),
  signals: FrictionSignalsSchema,
});
export type RestraintDecision = z.infer<typeof RestraintDecisionSchema>;

export const MicroUnitKindSchema = z.enum([
  "prediction",
  "vocab_compression",
  "contrastive",
]);
export type MicroUnitKind = z.infer<typeof MicroUnitKindSchema>;

export const MicroUnitSchema = z
  .object({
    id: z.string(),
    kind: MicroUnitKindSchema,
    prompt: z.string(),
    choices: z.array(z.string()).length(3),
    correctIndex: z.number().int().nonnegative(),
    rationale: z.string(),
    pinnableRule: z.string(),
    answeredIndex: z.number().int().nonnegative().optional(),
    answeredAt: z.string().optional(),
    uncertainRevealed: z.boolean().optional(),
  })
  .refine((m) => m.correctIndex < m.choices.length, {
    message: "correctIndex must be within choices bounds",
  });
export type MicroUnit = z.infer<typeof MicroUnitSchema>;

export const ConceptCategorySchema = z.enum([
  "engineering_fundamentals",
  "systems_and_infra",
  "ai_engineering",
  "agent_steering",
  "product_and_design_spec",
]);
export type ConceptCategory = z.infer<typeof ConceptCategorySchema>;

export const CausalCatchSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  sessionTitle: z.string(),
  sessionSource: TranscriptSourceSchema.optional(),
  createdAt: z.string(),
  skillCalibration: z.enum(["novice_builder", "active_builder_mid", "senior_staff"]),
  triggerWindow: z.enum([
    "post_rework_or_revert",
    "build_test_deploy_wait",
    "long_agent_run_wait",
    "morning_mirror",
  ]),
  humanFraming: z.string(),
  aiBehavior: z.string(),
  isAiComplicity: z.boolean(),
  evidenceExcerpt: z.string(),
  conceptSlug: z.string(),
  conceptName: z.string(),
  conceptCategory: ConceptCategorySchema,
  conceptSummary: z.string(),
  leverageQuestion: z.string().optional(),
  /** Verbatim deterministically extracted diff hunk (never LLM-synthesized). */
  citedEdit: EditEventSchema.optional(),
  /** File-touch strip for unspoiled PRIMM prediction before diff reveal. */
  filesTouched: z.array(FileTouchSummarySchema).optional(),
  /** Concise <=2-clause plain-English inline gloss for the cited diff. */
  diffAnnotation: z.string().optional(),
  /** Source-matched 10-second empirical reality check. */
  realityCheck: z.string().optional(),
  /** 7-day ephemeral TTL timestamp after which raw oldSnippet/newSnippet are purged. */
  diffExpiresAt: z.string().optional(),
  /** 14-day ephemeral TTL timestamp after which verbatim evidenceExcerpt is purged. */
  excerptExpiresAt: z.string().optional(),
  microUnit: MicroUnitSchema,
  dismissed: z.boolean().default(false),
});
export type CausalCatch = z.infer<typeof CausalCatchSchema>;

export const ConceptStatusSchema = z.enum([
  "encountered",
  "pinned",
  "internalized",
]);
export type ConceptStatus = z.infer<typeof ConceptStatusSchema>;

export const ConceptRecordSchema = z.object({
  slug: z.string(),
  name: z.string(),
  category: ConceptCategorySchema,
  summary: z.string(),
  pinnableRule: z.string(),
  status: ConceptStatusSchema,
  encounterCount: z.number().int().positive(),
  firstEncounteredAt: z.string(),
  lastSeenAt: z.string(),
  pinnedAt: z.string().optional(),
  internalizedAt: z.string().optional(),
  internalizationEvidence: z.string().optional(),
  /** True when exported/copied to CLAUDE.md or .cursorrules (distinguishes Guarded from Internalized). */
  scaffoldExported: z.boolean().optional(),
  /** Tracks correct predictions to silently fade inline `// ←` diff glosses after >=2 hits. */
  correctPredictions: z.number().int().nonnegative().optional(),
  sourceSessionIds: z.array(z.string()),
});
export type ConceptRecord = z.infer<typeof ConceptRecordSchema>;

export const SessionRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: TranscriptSourceSchema,
  sourcePath: z.string().optional(),
  model: z.string().optional(),
  createdAt: z.string(),
  analyzedAt: z.string(),
  turnCount: z.number().int().nonnegative(),
  userTurnCount: z.number().int().nonnegative(),
  reworkCount: z.number().int().nonnegative(),
  redactedSecretCount: z.number().int().nonnegative(),
  restraint: RestraintDecisionSchema,
  catchIds: z.array(z.string()),
  analysisProvider: z.enum([
    "anthropic",
    "openai",
    "gemini",
    "replay_fixture",
    "restraint_only",
  ]),
});
export type SessionRecord = z.infer<typeof SessionRecordSchema>;

export const ThenNowReplaySchema = z.object({
  id: z.string(),
  conceptSlug: z.string(),
  conceptName: z.string(),
  thenDate: z.string(),
  thenPrompt: z.string(),
  thenOutcome: z.string(),
  nowDate: z.string(),
  nowPrompt: z.string(),
  nowOutcome: z.string(),
});
export type ThenNowReplay = z.infer<typeof ThenNowReplaySchema>;

export const ReworkTrendPointSchema = z.object({
  label: z.string(),
  avgReworkTurns: z.number().nonnegative(),
  sessionsAnalyzed: z.number().int().nonnegative(),
  silenceRatePct: z.number().min(0).max(100),
});
export type ReworkTrendPoint = z.infer<typeof ReworkTrendPointSchema>;

export const RetiredPatternSchema = z.object({
  id: z.string(),
  name: z.string(),
  earlierCount: z.number().int().nonnegative(),
  recentCount: z.number().int().nonnegative(),
  statusNote: z.string(),
});
export type RetiredPattern = z.infer<typeof RetiredPatternSchema>;

export const ScanWatermarkSchema = z.object({
  filePath: z.string(),
  sessionId: z.string(),
  mtimeMs: z.number().nonnegative(),
  contentHash: z.string(),
  scannedAt: z.string(),
});
export type ScanWatermark = z.infer<typeof ScanWatermarkSchema>;

export const TacitiaStateSchema = z.object({
  version: z.literal(1),
  mode: z.enum(["demo_replay", "personal"]),
  sessions: z.array(SessionRecordSchema),
  catches: z.array(CausalCatchSchema),
  concepts: z.array(ConceptRecordSchema),
  reworkTrend: z.array(ReworkTrendPointSchema),
  thenNowReplays: z.array(ThenNowReplaySchema),
  retiredPatterns: z.array(RetiredPatternSchema),
  watermarks: z.array(ScanWatermarkSchema).default([]),
  updatedAt: z.string(),
});
export type TacitiaState = z.infer<typeof TacitiaStateSchema>;
