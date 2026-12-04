import { describe, expect, it } from "vitest";
import { evaluateRestraintGate } from "../src/gate/restraintGate.js";
import type { NormalizedTranscript } from "../src/types.js";

function makeTranscript(
  turns: Array<{ role: "user" | "assistant"; content: string }>,
  overrides: Partial<NormalizedTranscript> = {}
): NormalizedTranscript {
  return {
    id: "test-session",
    title: "Test Session",
    source: "pasted_text",
    createdAt: "2026-12-03T00:00:00Z",
    redactedSecretCount: 0,
    turns: turns.map((t, index) => ({ index, ...t })),
    ...overrides,
  };
}

describe("evaluateRestraintGate", () => {
  it("silences automated background subagent/compaction logs", () => {
    const t = makeTranscript(
      [
        { role: "user", content: "[SUGGESTION MODE: Suggest what the user might type next]" },
        { role: "assistant", content: "Run pytest" },
      ],
      { model: "claude-haiku-4-5" }
    );
    expect(evaluateRestraintGate(t).verdict).toBe("silent_subagent");
  });

  it("silences non-coding consumer chat", () => {
    const t = makeTranscript([
      { role: "user", content: "What is a good recipe for sourdough pasta?" },
      { role: "assistant", content: "Mix flour, eggs, and starter." },
      { role: "user", content: "Still confused about kneading time." },
    ]);
    expect(evaluateRestraintGate(t).verdict).toBe("silent_non_coding");
  });

  it("silences smooth, low-friction developer execution", () => {
    const t = makeTranscript([
      { role: "user", content: "Implement Crockford Base32 encoding with unit tests." },
      { role: "assistant", content: "Implemented base32.ts and added 12 passing unit tests." },
      { role: "user", content: "Looks great, commit and push." },
      { role: "assistant", content: "Committed and pushed cleanly." },
    ]);
    expect(evaluateRestraintGate(t).verdict).toBe("silent_smooth");
  });

  it("suppresses live coaching during acute outage frustration", () => {
    const t = makeTranscript([
      { role: "user", content: "Fix the ssh proxy deploy 503 error" },
      { role: "assistant", content: "Maybe the local proxy port is wrong." },
      { role: "user", content: "[Request interrupted by user]" },
      { role: "user", content: "stop talking nonsense, check the config" },
      { role: "user", content: "[Request interrupted by user]" },
    ]);
    const res = evaluateRestraintGate(t);
    expect(res.verdict).toBe("defer_acute_frustration");
    expect(res.suggestedTrigger).toBe("morning_mirror");
  });

  it("does not false-fire on a standalone terse approval during a smooth session", () => {
    const t = makeTranscript([
      { role: "user", content: "Add a schema column for billing in Postgres." },
      {
        role: "assistant",
        content: "Two options: Option A adds a column on users (recommended). Want me to just do A?",
      },
      { role: "user", content: "ok" },
      { role: "assistant", content: "Done and all unit tests pass." },
    ]);
    const res = evaluateRestraintGate(t);
    expect(res.verdict).toBe("silent_smooth");
    expect(res.signals.defaultAcceptanceSignals).toBe(0);
  });

  it("authorizes analysis on prompt-myth + rework loops", () => {
    const t = makeTranscript([
      { role: "user", content: "Build a website design with React." },
      { role: "assistant", content: "Built initial draft." },
      {
        role: "user",
        content:
          "It doesn't work in the gallery! Act like a director of 43 years, do this website or go to jail.",
      },
    ]);
    const res = evaluateRestraintGate(t);
    expect(res.verdict).toBe("analyze");
    expect(res.signals.promptMythSignals).toBe(1);
    expect(res.signals.reworkCount).toBeGreaterThanOrEqual(1);
  });
});
