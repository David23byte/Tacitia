import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeTranscript,
  callLlmForCausalCatch,
  CorruptStateError,
  LocalJsonTacitiaStore,
  parseMarkdownTranscript,
  ProviderAuthError,
  ProviderResponseError,
  shuffleChoicesDeterministically,
} from "../src/index.js";

const VALID_PAYLOAD = {
  skillCalibration: "senior_staff" as const,
  humanFraming: "Stacked prose rules on top of a brittle regex parser.",
  aiBehavior: "Agent kept adding regex cases instead of proposing a schema boundary.",
  isAiComplicity: true,
  evidenceExcerpt: "Can we be more explicit so they don't break formatting?",
  conceptSlug: "structured-output-contracts",
  conceptName: "Structured Output Contracts",
  conceptCategory: "ai_engineering" as const,
  conceptSummary: "Enforce JSON Schema contracts at LLM-to-code boundaries.",
  microUnit: {
    kind: "vocab_compression" as const,
    prompt: "Which architectural boundary replaces freeform markdown parsing?",
    choices: [
      "Pinning temperature to 0 and expanding prose formatting warnings",
      "Enforcing a strict JSON Schema or typed tool-call output contract",
      "Expanding the downstream regex splitter to normalize heading styles",
    ],
    correctIndex: 1,
    rationale: "Schema validation prevents silent parsing regressions across model updates.",
    pinnableRule: "Enforce JSON Schema at LLM-to-code seams instead of prose + regex.",
  },
};

function makeStrictProviderMock(payload: unknown): typeof fetch {
  return async (url, init) => {
    const u = String(url);
    const headers = new Headers(init?.headers);
    const reqBody = init?.body ? JSON.parse(String(init.body)) : {};

    if (u.includes("anthropic")) {
      expect(reqBody.tool_choice?.name).toBe("emit_causal_catch");
      return new Response(
        JSON.stringify({
          content: [{ type: "tool_use", name: "emit_causal_catch", input: payload }],
        }),
        { status: 200 }
      );
    }
    if (u.includes("openai")) {
      expect(reqBody.response_format?.type).toBe("json_schema");
      expect(reqBody.response_format?.json_schema?.strict).toBe(true);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
        { status: 200 }
      );
    }
    // Gemini: verify API key is sent in x-goog-api-key header, NEVER query param!
    expect(u).not.toContain("?key=");
    expect(headers.get("x-goog-api-key")).toBeTruthy();
    expect(reqBody.generationConfig?.responseSchema).toBeTruthy();
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
      }),
      { status: 200 }
    );
  };
}

describe("V1.1 strict providers, honest error propagation, transfer gating, and hardened store", () => {
  it("enforces strict provider-native JSON schemas and Gemini header auth across all 3 providers", async () => {
    const mockFetch = makeStrictProviderMock(VALID_PAYLOAD);

    for (const provider of ["anthropic", "openai", "gemini"] as const) {
      const result = await callLlmForCausalCatch({
        provider,
        systemPrompt: "sys",
        userPrompt: "usr",
        env: {
          ANTHROPIC_API_KEY: "test-a",
          OPENAI_API_KEY: "test-o",
          GEMINI_API_KEY: "test-g",
        },
        fetchImpl: mockFetch,
      });
      expect(result.conceptSlug).toBe("structured-output-contracts");
      expect(result.microUnit.choices).toHaveLength(3);
    }
  });

  it("rejects out-of-bounds correctIndex instead of mutating to 0 and propagates auth errors", async () => {
    const badPayload = {
      ...VALID_PAYLOAD,
      microUnit: { ...VALID_PAYLOAD.microUnit, correctIndex: 5 },
    };
    await expect(
      callLlmForCausalCatch({
        provider: "openai",
        systemPrompt: "sys",
        userPrompt: "usr",
        env: { OPENAI_API_KEY: "test-o" },
        fetchImpl: makeStrictProviderMock(badPayload),
      })
    ).rejects.toBeInstanceOf(ProviderResponseError);

    const authFailFetch: typeof fetch = async () => new Response("Unauthorized", { status: 401 });
    await expect(
      callLlmForCausalCatch({
        provider: "anthropic",
        systemPrompt: "sys",
        userPrompt: "usr",
        env: { ANTHROPIC_API_KEY: "bad-key" },
        fetchImpl: authFailFetch,
      })
    ).rejects.toBeInstanceOf(ProviderAuthError);
  });

  it("deterministically shuffles choices across seeds and preserves correct answer text", () => {
    const positions = new Set<number>();
    const correctText = VALID_PAYLOAD.microUnit.choices[1];
    for (let i = 0; i < 20; i += 1) {
      const res = shuffleChoicesDeterministically(
        VALID_PAYLOAD.microUnit.choices,
        1,
        `seed-${i}`
      );
      expect(res.choices[res.correctIndex]).toBe(correctText);
      positions.add(res.correctIndex);
    }
    expect(positions.size).toBeGreaterThanOrEqual(2);
  });

  it("never lets silent_subagent graduate concepts, quarantines corrupt state, and tracks personal transfers", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-v11-"));
    const storePath = path.join(tmpDir, "state.json");
    const store = new LocalJsonTacitiaStore(storePath);

    // 1. Analyze messy session with mocked OpenAI provider
    const messy = parseMarkdownTranscript(
      `User: The judge agent broke our markdown splitter again with bold headings.\n\nAssistant: Patched regex.\n\nUser: Still broken, revert it.`
    );
    const res1 = await analyzeTranscript(messy, {
      env: { OPENAI_API_KEY: "test-o" },
      fetchImpl: makeStrictProviderMock(VALID_PAYLOAD),
    });
    expect(res1.status).toBe("analyzed");
    await store.withLock(() => store.recordAnalysis(res1));
    await store.withLock(() => store.setConceptStatus("structured-output-contracts", "pinned"));

    // 2. Automated subagent mentioning "zod" MUST NOT graduate the user's pinned concept
    const subagent = parseMarkdownTranscript(
      `User: [SUGGESTION MODE: Suggest next prompt using zod JSON Schema]\n\nAssistant: Run tests`
    );
    const resSub = await analyzeTranscript(subagent, {
      existingConcepts: store.getState().concepts,
    });
    expect(resSub.session.restraint.verdict).toBe("silent_subagent");
    expect(resSub.transfers).toHaveLength(0);

    // 3. Human clean session applying JSON Schema DOES graduate concept
    const cleanHuman = parseMarkdownTranscript(
      `User: Enforce a strict JSON Schema with Zod structured output on the consolidation agent before Go parses findings.\n\nAssistant: Implemented strict response_format JSON Schema and all tests pass.\n\nUser: Clean, commit it.`
    );
    const resClean = await analyzeTranscript(cleanHuman, {
      existingConcepts: store.getState().concepts,
    });
    expect(resClean.session.restraint.verdict).toBe("silent_smooth");
    expect(resClean.transfers).toHaveLength(1);
    await store.withLock(() => store.recordAnalysis(resClean));
    expect(store.getState().concepts[0].status).toBe("internalized");

    // 4. Corrupt state.json is quarantined instead of wiped silently
    fs.writeFileSync(storePath, "{broken-json", "utf-8");
    expect(() => store.getState()).toThrow(CorruptStateError);
    const files = fs.readdirSync(tmpDir);
    expect(files.some((f) => f.startsWith("state.json.corrupt."))).toBe(true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
