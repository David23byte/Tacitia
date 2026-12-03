import type {
  FrictionSignals,
  NormalizedTranscript,
  RestraintDecision,
} from "../types.js";

const SUBAGENT_RE =
  /\[SUGGESTION MODE:|Your task is to create a detailed summary of the conversation so far|<command-message>compact<\/command-message>/i;

const CODE_CONTEXT_RE =
  /\b(function|const |import |export |class |def |async |await |sql|migration|api|endpoint|react|typescript|python|golang|rust|git |branch|commit|test|pytest|vitest|playwright|build|deploy|html|css|component|database|schema|prompt|agent|tool call|docker|server|localhost|browser|website|ui|ux|repo|file)\b/i;

const REWORK_RE =
  /\b(still (?:broken|failing|getting|shows|seeing|doesn't|not)|didn't work|doesn't work|not working|same error|failed again|not what i|wrong|undo|revert|broken again|regression|crashes)\b/i;

const REVERT_RE =
  /\b(undo|revert|reverted|rolled back|roll back|start over|rebuilt)\b/i;

const JARGON_RE =
  /\b(what do you mean|i don't understand|don't understand|what is a |what does .* mean|confused|why is this happening)\b/i;

const BUILD_WAIT_RE =
  /\b(regression suites? (?:are )?(?:still )?running|still waiting on|running tests|pytest|go test|vitest|playwright|typecheck|compiling|docker build|github actions|waiting for .* to finish)\b/i;

const INTERRUPT_RE = /\[Request interrupted by user\]/i;

const PROMPT_MYTH_RE =
  /\b(or go to jail|don't make any mistakes|act like a .* of \d+ years|take a deep breath|i will tip you)\b/i;

const ACUTE_FRUSTRATION_RE =
  /\b(stop talking nonsense|bullshit|fucking|fuck you|idiot|stupid ai|useless|garbage|wtf)\b/i;

const TERSE_APPROVAL_RE =
  /^(?:yes|yeah|yep|ok|okay|proceed|go|do it|option [a1]|sure|sounds good|approved?)\.?!?$/i;

const ARCHITECTURAL_CHOICE_RE =
  /\b(two options|options:|trade-?offs?:|which one do you want|want me to just do|architecture|migration|database|schema|recommended)\b/i;

function classifySessionType(allText: string): RestraintDecision["sessionType"] {
  const lower = allText.toLowerCase();
  if (/\b(tool call|subagent|system prompt|llm|hot context|structured output|reward hack|eval|mcp|agent loop)\b/.test(lower)) {
    return "ai_agent_engineering";
  }
  if (/\b(error|bug|crash|regression|403|500|broken|still failing|root cause|stack trace|console error)\b/.test(lower)) {
    return "debugging";
  }
  if (/\b(dockerfile|kubernetes|ci |github actions|ulimit|proxy|ssh|deploy)\b/.test(lower)) {
    return "infra_deploy_ops";
  }
  if (/\b(refactor|code review|pr #|cleanup|deduplicate|critique)\b/.test(lower)) {
    return "refactor_review";
  }
  if (/\b(implement|build|website|add a |create a |landing page|portal|form|button)\b/.test(lower)) {
    return "feature_build";
  }
  if (/\b(how does|explain|what is|trace how|research)\b/.test(lower)) {
    return "exploration_qa";
  }
  return "other";
}

/**
 * Deterministic Restraint Gate built from the 110-transcript empirical study.
 * Runs 100% locally using general structural & turn-pattern signals (zero corpus-fitted strings).
 */
export function evaluateRestraintGate(transcript: NormalizedTranscript): RestraintDecision {
  const isUnlabeledRawPaste = Boolean(transcript.unlabeledRawText && transcript.turns.length === 0);

  if (isUnlabeledRawPaste) {
    const raw = transcript.unlabeledRawText ?? "";
    const paragraphs = raw.split(/\r?\n\s*\r?\n/).filter((p) => p.trim().length > 0);
    const sessionType = classifySessionType(raw);
    const signals: FrictionSignals = {
      turnCount: paragraphs.length,
      userTurnCount: Math.max(1, Math.floor(paragraphs.length / 2)),
      reworkCount: (raw.match(new RegExp(REWORK_RE.source, "gi")) ?? []).length,
      revertSignals: (raw.match(new RegExp(REVERT_RE.source, "gi")) ?? []).length,
      jargonConfusionCount: (raw.match(new RegExp(JARGON_RE.source, "gi")) ?? []).length,
      buildTestDeployWaits: (raw.match(new RegExp(BUILD_WAIT_RE.source, "gi")) ?? []).length,
      interruptCount: (raw.match(new RegExp(INTERRUPT_RE.source, "gi")) ?? []).length,
      promptMythSignals: (raw.match(new RegExp(PROMPT_MYTH_RE.source, "gi")) ?? []).length,
      defaultAcceptanceSignals: 0,
      acuteFrustrationSignals: (raw.match(new RegExp(ACUTE_FRUSTRATION_RE.source, "gi")) ?? []).length,
      isUnlabeledRawPaste: true,
    };

    if (!CODE_CONTEXT_RE.test(raw) && raw.length < 400) {
      return {
        verdict: "silent_non_coding",
        reason: "Short non-development snippet with no software or AI building context.",
        suggestedTrigger: "none",
        sessionType: "other",
        signals,
      };
    }

    if (signals.acuteFrustrationSignals > 0 && sessionType === "infra_deploy_ops") {
      return {
        verdict: "defer_acute_frustration",
        reason: "Detected acute frustration during an active outage loop. Suppressed live coaching per cooling-off guardrail.",
        suggestedTrigger: "morning_mirror",
        sessionType,
        signals,
      };
    }

    const rawScore =
      signals.reworkCount * 2 +
      signals.revertSignals * 2 +
      signals.jargonConfusionCount * 3 +
      signals.promptMythSignals * 3 +
      signals.buildTestDeployWaits;

    if (paragraphs.length < 3 || rawScore < 2) {
      return {
        verdict: "silent_smooth",
        reason: "Smooth, low-friction pasted session with no clear rework or conceptual gap. Staying silent preserves trust.",
        suggestedTrigger: "none",
        sessionType,
        signals,
      };
    }

    return {
      verdict: "analyze",
      reason: "Unlabeled transcript shows multi-turn friction signals; queued for single-pass LLM speaker & causal analysis.",
      suggestedTrigger: signals.revertSignals > 0 || signals.reworkCount >= 2 ? "post_rework_or_revert" : "morning_mirror",
      sessionType,
      signals,
    };
  }

  const turns = transcript.turns;
  const userTurns = turns.filter((t) => t.role === "user");
  const assistantTurns = turns.filter((t) => t.role === "assistant");
  const allUserText = userTurns.map((t) => t.content).join("\n");
  const allAssistantText = assistantTurns.map((t) => t.content).join("\n");
  const allText = `${allUserText}\n${allAssistantText}`;

  let defaultAcceptanceSignals = 0;
  for (let i = 1; i < turns.length; i += 1) {
    const prev = turns[i - 1];
    const curr = turns[i];
    if (
      prev.role === "assistant" &&
      curr.role === "user" &&
      ARCHITECTURAL_CHOICE_RE.test(prev.content) &&
      TERSE_APPROVAL_RE.test(curr.content.trim())
    ) {
      defaultAcceptanceSignals += 1;
    }
  }

  const signals: FrictionSignals = {
    turnCount: turns.length,
    userTurnCount: userTurns.length,
    reworkCount: userTurns.slice(1).filter((t) => REWORK_RE.test(t.content)).length,
    revertSignals: turns.filter((t) => REVERT_RE.test(t.content)).length,
    jargonConfusionCount: userTurns.filter((t) => JARGON_RE.test(t.content)).length,
    buildTestDeployWaits: assistantTurns.filter((t) => BUILD_WAIT_RE.test(t.content)).length,
    interruptCount: userTurns.filter((t) => INTERRUPT_RE.test(t.content)).length,
    promptMythSignals: userTurns.filter((t) => PROMPT_MYTH_RE.test(t.content)).length,
    defaultAcceptanceSignals,
    acuteFrustrationSignals: userTurns.filter((t) => ACUTE_FRUSTRATION_RE.test(t.content)).length,
    isUnlabeledRawPaste: false,
  };

  const sessionType = classifySessionType(allText);

  // 1. Automated subagent / compaction filter
  const firstUser = userTurns[0]?.content ?? "";
  if (
    SUBAGENT_RE.test(firstUser) ||
    (transcript.model && /haiku/i.test(transcript.model) && userTurns.length <= 3 && signals.reworkCount === 0)
  ) {
    return {
      verdict: "silent_subagent",
      reason: "Detected automated background subagent or context-compaction session with no human learning loop.",
      suggestedTrigger: "none",
      sessionType,
      signals,
    };
  }

  // 2. Non-coding domain filter
  if (!CODE_CONTEXT_RE.test(allText)) {
    return {
      verdict: "silent_non_coding",
      reason: "Session is outside software or AI development scope.",
      suggestedTrigger: "none",
      sessionType: "other",
      signals,
    };
  }

  // 3. Acute frustration / outage cooling-off rule
  if (signals.acuteFrustrationSignals > 0 && (sessionType === "infra_deploy_ops" || signals.interruptCount >= 2)) {
    return {
      verdict: "defer_acute_frustration",
      reason:
        "Detected acute frustration during an active tooling/outage loop. Suppressed live coaching per cooling-off guardrail.",
      suggestedTrigger: "morning_mirror",
      sessionType,
      signals,
    };
  }

  // 4. Composite coaching worthiness (enforces ~70%+ silence discipline on smooth runs)
  const frictionScore =
    signals.reworkCount * 2 +
    signals.revertSignals * 2 +
    signals.jargonConfusionCount * 3 +
    signals.promptMythSignals * 3 +
    signals.defaultAcceptanceSignals * 2 +
    signals.interruptCount;

  if (turns.length < 3 || (frictionScore < 2 && signals.buildTestDeployWaits < 2)) {
    return {
      verdict: "silent_smooth",
      reason:
        "Smooth, low-friction execution with no clear conceptual gap, rework loop, or steering friction. Staying silent preserves trust.",
      suggestedTrigger: "none",
      sessionType,
      signals,
    };
  }

  let suggestedTrigger: RestraintDecision["suggestedTrigger"] = "morning_mirror";
  if (signals.revertSignals > 0 || signals.reworkCount >= 2) {
    suggestedTrigger = "post_rework_or_revert";
  } else if (signals.buildTestDeployWaits > 0) {
    suggestedTrigger = "build_test_deploy_wait";
  } else if (turns.length >= 20) {
    suggestedTrigger = "long_agent_run_wait";
  }

  const reasons: string[] = [];
  if (signals.reworkCount > 0) reasons.push(`${signals.reworkCount} rework turn(s)`);
  if (signals.revertSignals > 0) reasons.push(`${signals.revertSignals} revert/undo signal(s)`);
  if (signals.jargonConfusionCount > 0) reasons.push(`${signals.jargonConfusionCount} conceptual confusion turn(s)`);
  if (signals.promptMythSignals > 0) reasons.push("prompt-theater/myth signal");
  if (signals.defaultAcceptanceSignals > 0) reasons.push("terse approval of an architectural fork");
  if (signals.buildTestDeployWaits > 0) reasons.push("natural build/test wait window");

  return {
    verdict: "analyze",
    reason: `High-signal coaching opportunity: ${reasons.join(", ")}.`,
    suggestedTrigger,
    sessionType,
    signals,
  };
}
