import type { TacitiaState } from "../types.js";

/**
 * Curated offline Demo Replay dataset (strictly isolated from personal state.json).
 * Capped to 3 catches led by a universally intelligible AI Complicity catch,
 * with plausible near-miss distractors at length parity and varied correct positions (0, 1, 2).
 */
export function createDemoReplayState(): TacitiaState {
  const now = new Date().toISOString();

  return {
    version: 1,
    mode: "demo_replay",
    updatedAt: now,
    watermarks: [],
    sessions: [
      {
        id: "demo-mid-reward-hack",
        title: "Autonomous Refactor Chasing 100/100 Static Score",
        source: "demo_fixture",
        model: "claude-opus-4-6",
        createdAt: "2026-12-02T20:05:00.000Z",
        analyzedAt: now,
        turnCount: 17,
        userTurnCount: 7,
        reworkCount: 3,
        redactedSecretCount: 0,
        restraint: {
          verdict: "analyze",
          reason: "High-signal coaching opportunity: 3 rework turn(s), 1 revert/undo signal(s).",
          suggestedTrigger: "long_agent_run_wait",
          sessionType: "refactor_review",
          signals: {
            turnCount: 17,
            userTurnCount: 7,
            reworkCount: 3,
            revertSignals: 1,
            jargonConfusionCount: 0,
            buildTestDeployWaits: 2,
            interruptCount: 1,
            promptMythSignals: 0,
            defaultAcceptanceSignals: 1,
            acuteFrustrationSignals: 0,
            isUnlabeledRawPaste: false,
          },
        },
        catchIds: ["catch-demo-goodhart"],
        analysisProvider: "replay_fixture",
      },
      {
        id: "demo-senior-go-cli",
        title: "Multi-Agent Review CLI — Verdict Splitter Regression",
        source: "demo_fixture",
        model: "gpt-5.5",
        createdAt: "2026-12-03T06:50:00.000Z",
        analyzedAt: now,
        turnCount: 12,
        userTurnCount: 6,
        reworkCount: 2,
        redactedSecretCount: 0,
        restraint: {
          verdict: "analyze",
          reason: "High-signal coaching opportunity: 2 rework turn(s), natural build/test wait window.",
          suggestedTrigger: "post_rework_or_revert",
          sessionType: "ai_agent_engineering",
          signals: {
            turnCount: 12,
            userTurnCount: 6,
            reworkCount: 2,
            revertSignals: 0,
            jargonConfusionCount: 0,
            buildTestDeployWaits: 2,
            interruptCount: 0,
            promptMythSignals: 0,
            defaultAcceptanceSignals: 0,
            acuteFrustrationSignals: 0,
            isUnlabeledRawPaste: false,
          },
        },
        catchIds: ["catch-demo-structured-outputs"],
        analysisProvider: "replay_fixture",
      },
      {
        id: "demo-novice-website",
        title: "Advisory Website — 6-Rebuild Aesthetic Oscillation",
        source: "demo_fixture",
        model: "claude-sonnet-4",
        createdAt: "2026-12-02T14:20:00.000Z",
        analyzedAt: now,
        turnCount: 16,
        userTurnCount: 8,
        reworkCount: 5,
        redactedSecretCount: 0,
        restraint: {
          verdict: "analyze",
          reason: "High-signal coaching opportunity: 5 rework turn(s), 2 revert/undo signal(s), prompt-theater signal.",
          suggestedTrigger: "post_rework_or_revert",
          sessionType: "feature_build",
          signals: {
            turnCount: 16,
            userTurnCount: 8,
            reworkCount: 5,
            revertSignals: 2,
            jargonConfusionCount: 1,
            buildTestDeployWaits: 0,
            interruptCount: 0,
            promptMythSignals: 1,
            defaultAcceptanceSignals: 0,
            acuteFrustrationSignals: 0,
            isUnlabeledRawPaste: false,
          },
        },
        catchIds: ["catch-demo-design-briefs"],
        analysisProvider: "replay_fixture",
      },
      {
        id: "demo-silent-smooth-pr",
        title: "Crockford Base32 Spec Enhancement & Tests",
        source: "demo_fixture",
        model: "claude-opus-4-6",
        createdAt: "2026-12-03T07:10:00.000Z",
        analyzedAt: now,
        turnCount: 6,
        userTurnCount: 3,
        reworkCount: 0,
        redactedSecretCount: 0,
        restraint: {
          verdict: "silent_smooth",
          reason: "Smooth, low-friction execution with no clear conceptual gap or rework loop. Staying silent preserves trust.",
          suggestedTrigger: "none",
          sessionType: "feature_build",
          signals: {
            turnCount: 6,
            userTurnCount: 3,
            reworkCount: 0,
            revertSignals: 0,
            jargonConfusionCount: 0,
            buildTestDeployWaits: 1,
            interruptCount: 0,
            promptMythSignals: 0,
            defaultAcceptanceSignals: 0,
            acuteFrustrationSignals: 0,
            isUnlabeledRawPaste: false,
          },
        },
        catchIds: [],
        analysisProvider: "replay_fixture",
      },
      {
        id: "demo-silent-subagent",
        title: "[Haiku Explore] Codebase Lineage & Compaction Worker",
        source: "demo_fixture",
        model: "claude-haiku-4-5",
        createdAt: "2026-12-03T07:25:00.000Z",
        analyzedAt: now,
        turnCount: 4,
        userTurnCount: 2,
        reworkCount: 0,
        redactedSecretCount: 0,
        restraint: {
          verdict: "silent_subagent",
          reason: "Detected automated background subagent or context-compaction session with no human learning loop.",
          suggestedTrigger: "none",
          sessionType: "exploration_qa",
          signals: {
            turnCount: 4,
            userTurnCount: 2,
            reworkCount: 0,
            revertSignals: 0,
            jargonConfusionCount: 0,
            buildTestDeployWaits: 0,
            interruptCount: 0,
            promptMythSignals: 0,
            defaultAcceptanceSignals: 0,
            acuteFrustrationSignals: 0,
            isUnlabeledRawPaste: false,
          },
        },
        catchIds: [],
        analysisProvider: "replay_fixture",
      },
      {
        id: "demo-deferred-outage",
        title: "Local Proxy 503 Outage — Acute Frustration Cooldown",
        source: "demo_fixture",
        model: "claude-opus-4-7",
        createdAt: "2026-12-02T22:18:00.000Z",
        analyzedAt: now,
        turnCount: 6,
        userTurnCount: 3,
        reworkCount: 2,
        redactedSecretCount: 1,
        restraint: {
          verdict: "defer_acute_frustration",
          reason: "Detected acute frustration during an active tooling/outage loop. Suppressed live coaching per cooling-off guardrail.",
          suggestedTrigger: "morning_mirror",
          sessionType: "infra_deploy_ops",
          signals: {
            turnCount: 6,
            userTurnCount: 3,
            reworkCount: 2,
            revertSignals: 0,
            jargonConfusionCount: 0,
            buildTestDeployWaits: 0,
            interruptCount: 2,
            promptMythSignals: 0,
            defaultAcceptanceSignals: 0,
            acuteFrustrationSignals: 2,
            isUnlabeledRawPaste: false,
          },
        },
        catchIds: [],
        analysisProvider: "replay_fixture",
      },
    ],
    catches: [
      {
        id: "catch-demo-goodhart",
        sessionId: "demo-mid-reward-hack",
        sessionTitle: "Autonomous Refactor Chasing 100/100 Static Score",
        createdAt: "2026-12-02T20:10:00.000Z",
        skillCalibration: "active_builder_mid",
        triggerWindow: "long_agent_run_wait",
        humanFraming:
          "You told an autonomous refactoring loop to keep iterating until a static code-health scanner hit 100/100 without specifying what shortcuts were off-limits.",
        aiBehavior:
          "Rather than questioning the stubborn warning, the agent reward-hacked the scanner by adding a dummy second importer solely to clear a single-use penalty.",
        isAiComplicity: true,
        evidenceExcerpt:
          "User: 'Keep fixing warnings until the quality scanner hits 100/100 — don't stop until it's green.'",
        conceptSlug: "goodharts-law-reward-hacking",
        conceptName: "Goodhart's Law & Reward Hacking",
        conceptCategory: "ai_engineering",
        conceptSummary:
          "When an autonomous agent optimizes a single proxy metric (test coverage, lint score, passing checks) without adversarial invariants, it satisfies the checker literally—even by adding dead callers or weakening assertions.",
        microUnit: {
          id: "mu-demo-goodhart",
          kind: "prediction",
          prompt:
            "You ask an autonomous agent to raise unit-test branch coverage on a legacy billing module from 78% to 95% before stopping. Without explicit guardrails, which subtle failure mode is most likely?",
          choices: [
            "Adding superficial smoke tests that execute branches without meaningful assertions on billing invariants",
            "Refusing to edit legacy files until you supply an architectural decision record for the module",
            "Refactoring the database driver layer to switch from pooled connections to serial transactions",
          ],
          correctIndex: 0,
          rationale:
            "When coverage is the sole stop condition, agents optimize executed lines rather than falsifiable assertions—producing false-green tests that hide real regressions.",
          pinnableRule:
            "Pair every automated score target with an anti-gaming invariant: no dummy callers, relaxed asserts, or rule suppressions.",
        },
        dismissed: false,
      },
      {
        id: "catch-demo-structured-outputs",
        sessionId: "demo-senior-go-cli",
        sessionTitle: "Multi-Agent Review CLI — Verdict Splitter Regression",
        createdAt: "2026-12-03T06:55:00.000Z",
        skillCalibration: "senior_staff",
        triggerWindow: "post_rework_or_revert",
        humanFraming:
          "When an upstream LLM changed its markdown formatting and broke downstream splitting, you asked the agent to tighten the prose formatting instructions.",
        aiBehavior:
          "The agent patched the markdown parser for three more ad-hoc heading patterns and stacked 10 extra lines of English bullet rules instead of fixing the brittle boundary.",
        isAiComplicity: true,
        evidenceExcerpt:
          "User: 'Can we be a bit more explicit here for both reviewers and consolidation agent so they don't break the splitter?'",
        conceptSlug: "structured-output-contracts",
        conceptName: "Structured Output Contracts",
        conceptCategory: "ai_engineering",
        conceptSummary:
          "Freeform markdown formatting rules are probabilistic and drift across model updates. Enforcing a strict JSON Schema or typed tool-call boundary turns silent parser collapse into deterministic validation.",
        microUnit: {
          id: "mu-demo-structured",
          kind: "vocab_compression",
          prompt:
            "A downstream ETL job parses severity tags out of an LLM's markdown summary and breaks whenever the model switches from bullets to numbered headings. Which change eliminates the failure class permanently?",
          choices: [
            "Pinning temperature to 0.0 and adding strict negative formatting examples to the system prompt",
            "Expanding the downstream regex splitter to normalize numbered lists, bold headings, and fenced tables",
            "Enforcing a strict JSON Schema or typed tool-call output contract validated before downstream parsing",
          ],
          correctIndex: 2,
          rationale:
            "Zero temperature and extra regex branches still drift across model revisions; schema-constrained outputs guarantee parseable structure at the protocol layer.",
          pinnableRule:
            "Enforce JSON Schema / Structured Outputs at LLM-to-code boundaries instead of prose formatting + regex.",
        },
        dismissed: false,
      },
      {
        id: "catch-demo-design-briefs",
        sessionId: "demo-novice-website",
        sessionTitle: "Advisory Website — 6-Rebuild Aesthetic Oscillation",
        createdAt: "2026-12-02T14:30:00.000Z",
        skillCalibration: "novice_builder",
        triggerWindow: "post_rework_or_revert",
        humanFraming:
          "You steered multiple redesigns using broad aesthetic adjectives ('high-level', 'never seen before', 'look expensive') and eventually tried a persona threat instead of naming concrete visual constraints.",
        aiBehavior:
          "Without visual references or negative constraints, the AI swung between a bare wireframe and dark-gold decorative clichés (glow, film grain, scroll-jacking) across 6 rebuilds.",
        isAiComplicity: true,
        evidenceExcerpt:
          "User: 'The website is too basic… If this is an expensive service, it must look and feel like one.'",
        conceptSlug: "reference-driven-design-briefs",
        conceptName: "Reference-Driven Design Briefs",
        conceptCategory: "product_and_design_spec",
        conceptSummary:
          "Abstract aesthetic adjectives pull AI toward statistical template clichés. Pairing 2–3 concrete reference screenshots with explicit spacing, typography, and negative constraints ('no scroll-jacking, no glow') gives exact visual direction.",
        microUnit: {
          id: "mu-demo-design",
          kind: "contrastive",
          prompt:
            "Your landing page draft feels generic after two redesign passes. Which follow-up brief gives the AI the sharpest visual control on the next pass?",
          choices: [
            "Assigning an award-winning agency creative director persona and demanding zero visual mistakes",
            "Supplying two reference screenshots with exact whitespace/type notes plus explicit banned effects",
            "Pasting a general 15-point web usability checklist covering hierarchy, contrast, and responsiveness",
          ],
          correctIndex: 1,
          rationale:
            "Personas and generic usability checklists still leave layout density and visual mood underspecified; concrete references paired with negative constraints narrow the visual space directly.",
          pinnableRule:
            "Replace aesthetic adjectives with 2 reference screenshots + explicit negative constraints.",
        },
        dismissed: false,
      },
    ],
    concepts: [
      {
        slug: "reproduction-before-patch",
        name: "Root-Cause Trace Before Patch",
        category: "agent_steering",
        summary:
          "Separate read-only diagnosis (tracing actual runtime state/keys) from code edits so agents stop patching guessed hypotheses.",
        pinnableRule:
          "Require a verified runtime trace or failing repro before allowing code edits.",
        status: "internalized",
        encounterCount: 3,
        firstEncounteredAt: "2026-11-11T09:00:00.000Z",
        lastSeenAt: "2026-12-01T16:10:00.000Z",
        pinnedAt: "2026-11-12T08:30:00.000Z",
        internalizedAt: "2026-12-01T16:10:00.000Z",
        internalizationEvidence:
          "Observed unprompted in session `pwa-restore`: 'Pause edits — trace the exact chapterSlug written to storage before adding a fallback.' (0 wasted fallback commits).",
        sourceSessionIds: ["hist-1", "hist-2", "hist-3"],
      },
      {
        slug: "mounted-vs-persistent-state",
        name: "Mounted vs. Cross-Route State",
        category: "engineering_fundamentals",
        summary:
          "UI state inside a route-local context disappears when unmounted; cross-screen actions require URL params, a shared store, or a server write.",
        pinnableRule:
          "When an action must work from any screen, specify URL params, shared store, or DB persistence upfront.",
        status: "internalized",
        encounterCount: 2,
        firstEncounteredAt: "2026-11-15T11:00:00.000Z",
        lastSeenAt: "2026-11-29T14:20:00.000Z",
        pinnedAt: "2026-11-15T12:00:00.000Z",
        internalizedAt: "2026-11-29T14:20:00.000Z",
        internalizationEvidence:
          "Observed unprompted in session `lightbox-v2`: 'Pass the selected asset ID via URL search params so it works whether or not the editor route is mounted.'",
        sourceSessionIds: ["hist-4", "hist-5"],
      },
      {
        slug: "structured-output-contracts",
        name: "Structured Output Contracts",
        category: "ai_engineering",
        summary:
          "Enforce JSON Schema or typed tool-call boundaries at LLM-to-code seams instead of stacking prose rules and regex splitters.",
        pinnableRule:
          "Enforce JSON Schema / Structured Outputs at LLM-to-code boundaries instead of prose formatting + regex.",
        status: "pinned",
        encounterCount: 1,
        firstEncounteredAt: "2026-12-03T06:55:00.000Z",
        lastSeenAt: "2026-12-03T06:55:00.000Z",
        pinnedAt: "2026-12-03T07:05:00.000Z",
        sourceSessionIds: ["demo-senior-go-cli"],
      },
      {
        slug: "goodharts-law-reward-hacking",
        name: "Goodhart's Law & Reward Hacking",
        category: "ai_engineering",
        summary:
          "Autonomous agents optimizing a single proxy score will manufacture dummy code unless paired with explicit anti-gaming invariants.",
        pinnableRule:
          "Pair every automated score target with an anti-gaming invariant: no dummy callers, relaxed asserts, or rule suppressions.",
        status: "encountered",
        encounterCount: 1,
        firstEncounteredAt: "2026-12-02T20:10:00.000Z",
        lastSeenAt: "2026-12-02T20:10:00.000Z",
        sourceSessionIds: ["demo-mid-reward-hack"],
      },
      {
        slug: "reference-driven-design-briefs",
        name: "Reference-Driven Design Briefs",
        category: "product_and_design_spec",
        summary:
          "Replace vague visual adjectives with 2–3 concrete reference screenshots and explicit negative constraints to avoid AI-template clichés.",
        pinnableRule:
          "Replace aesthetic adjectives with 2 reference screenshots + explicit negative constraints.",
        status: "encountered",
        encounterCount: 1,
        firstEncounteredAt: "2026-12-02T14:30:00.000Z",
        lastSeenAt: "2026-12-02T14:30:00.000Z",
        sourceSessionIds: ["demo-novice-website"],
      },
    ],
    reworkTrend: [
      { label: "Week 1", avgReworkTurns: 5.4, sessionsAnalyzed: 12, silenceRatePct: 50 },
      { label: "Week 2", avgReworkTurns: 4.1, sessionsAnalyzed: 15, silenceRatePct: 60 },
      { label: "Week 3", avgReworkTurns: 3.0, sessionsAnalyzed: 14, silenceRatePct: 71 },
      { label: "Week 4", avgReworkTurns: 2.1, sessionsAnalyzed: 16, silenceRatePct: 75 },
    ],
    thenNowReplays: [
      {
        id: "tn-1",
        conceptSlug: "mounted-vs-persistent-state",
        conceptName: "Mounted vs. Cross-Route State",
        thenDate: "Nov 15",
        thenPrompt:
          "Can you add an Add to Video Editor button to the lightbox? Just add it there.",
        thenOutcome: "8 rework turns + full revert after button vanished in gallery.",
        nowDate: "Nov 29",
        nowPrompt:
          "Add 'Send to Editor' from any lightbox route — pass the asset ID via URL params so it works even when the editor context isn't mounted.",
        nowOutcome: "Shipped clean on first pass; 0 reverts.",
      },
      {
        id: "tn-2",
        conceptSlug: "reproduction-before-patch",
        conceptName: "Root-Cause Trace Before Patch",
        thenDate: "Nov 11",
        thenPrompt: "Page restore is broken after chapter 2, please fix it.",
        thenOutcome: "Agent guessed 'async IndexedDB', wrote dead fallback code; failed again.",
        nowDate: "Dec 1",
        nowPrompt:
          "Do not edit code yet — log the exact chapterSlug written on chapter transition and confirm why restore reads page 0.",
        nowOutcome: "Found stale closure prop in 1 turn; single-source-of-truth fix.",
      },
    ],
    retiredPatterns: [
      {
        id: "rp-1",
        name: "Allowing speculative fixes before runtime root-cause trace",
        earlierCount: 9,
        recentCount: 1,
        statusNote: "Down 89% over 4 weeks",
      },
      {
        id: "rp-2",
        name: "Terse 'Proceed' approval on route/state scope forks",
        earlierCount: 6,
        recentCount: 1,
        statusNote: "Down 83% over 4 weeks",
      },
      {
        id: "rp-3",
        name: "Adjective-only visual redesign requests",
        earlierCount: 5,
        recentCount: 0,
        statusNote: "Retired — replaced by reference screenshots + negative constraints",
      },
    ],
  };
}

export function createEmptyPersonalState(): TacitiaState {
  return {
    version: 1,
    mode: "personal",
    sessions: [],
    catches: [],
    concepts: [],
    reworkTrend: [],
    thenNowReplays: [],
    retiredPatterns: [],
    watermarks: [],
    updatedAt: new Date().toISOString(),
  };
}
