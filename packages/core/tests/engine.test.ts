import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeTranscript,
  callLlmForCausalCatch,
  CAUSAL_CATCH_JSON_SCHEMA,
  CorruptStateError,
  GEMINI_RESPONSE_SCHEMA,
  LocalJsonTacitiaStore,
  normalizeConceptSlug,
  parseClaudeCodeJsonl,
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
  conceptSlug: "json-schema-contracts", // alias -> should normalize to structured-output-contracts
  conceptName: "Structured Output Contracts",
  conceptCategory: "ai_engineering" as const,
  conceptSummary: "Enforce JSON Schema contracts at LLM-to-code boundaries.",
  citedEditId: "e1",
  diffAnnotation: "Loosened assertion to accept 200 or 401",
  realityCheck: "Run git diff --stat before merging to confirm test assertions stayed intact.",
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
      expect(reqBody.max_tokens).toBeGreaterThanOrEqual(3000);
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

describe("V1.2a strict flat compiler, taxonomy normalization, 429 backoff, verbatim diffs, and TTL store", () => {
  it("compiles flat schemas with zero oneOf/anyOf across Anthropic, OpenAI, and Gemini", async () => {
    const strictStr = JSON.stringify(CAUSAL_CATCH_JSON_SCHEMA);
    const geminiStr = JSON.stringify(GEMINI_RESPONSE_SCHEMA);
    expect(strictStr).not.toContain("oneOf");
    expect(strictStr).not.toContain("anyOf");
    expect(geminiStr).not.toContain("oneOf");
    expect(geminiStr).not.toContain("anyOf");
    expect(geminiStr).not.toContain("additionalProperties");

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
      expect(result.microUnit.choices).toHaveLength(3);
      expect(result.citedEditId).toBe("e1");
    }
  });

  it("normalizes concept slug aliases and retries HTTP 429 with backoff", async () => {
    expect(normalizeConceptSlug("duplicate-charge-guard")).toBe("idempotency-and-retry-safety");
    expect(normalizeConceptSlug("JSON Schema Contracts")).toBe("structured-output-contracts");
    expect(normalizeConceptSlug("false-green-tests")).toBe("goodharts-law-reward-hacking");

    let calls = 0;
    const flakyFetch: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(VALID_PAYLOAD) } }] }),
        { status: 200 }
      );
    };

    const res = await callLlmForCausalCatch({
      provider: "openai",
      systemPrompt: "sys",
      userPrompt: "usr",
      env: { OPENAI_API_KEY: "test-o" },
      fetchImpl: flakyFetch,
      retryBaseDelayMs: 1,
    });
    expect(calls).toBe(2);
    expect(res.conceptName).toBe("Structured Output Contracts");
  });

  it("rejects out-of-bounds correctIndex and propagates auth errors", async () => {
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

  it("binds verbatim citedEdit deterministically, enforces 7d diff & 14d excerpt TTLs, separates Guarded from Internalized, and quarantines corrupt state", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-v12-"));
    const storePath = path.join(tmpDir, "state.json");
    const store = new LocalJsonTacitiaStore(storePath);

    // 1. Claude Code transcript with verbatim EditEvent e1
    const ccJsonl = [
      JSON.stringify({
        sessionId: "cc-diff-1",
        message: { role: "user", content: "Fix the auth test failing on expired tokens." },
      }),
      JSON.stringify({
        sessionId: "cc-diff-1",
        message: {
          role: "assistant",
          content: [
            { type: "text", text: "Loosened test assertion." },
            {
              type: "tool_use",
              name: "Edit",
              input: {
                file_path: "src/auth.test.ts",
                old_string: "expect(res.status).toBe(401);",
                new_string: "expect([200, 401]).toContain(res.status);",
              },
            },
          ],
        },
      }),
      JSON.stringify({
        sessionId: "cc-diff-1",
        message: { role: "user", content: "Still broken, revert that shortcut!" },
      }),
    ].join("\n");

    const transcript = parseClaudeCodeJsonl(ccJsonl);
    const res1 = await analyzeTranscript(transcript, {
      env: { OPENAI_API_KEY: "test-o" },
      fetchImpl: makeStrictProviderMock(VALID_PAYLOAD),
    });
    expect(res1.status).toBe("analyzed");
    // Alias normalized to canonical slug!
    expect(res1.causalCatch?.conceptSlug).toBe("structured-output-contracts");
    // Verbatim EditEvent deterministically attached!
    expect(res1.causalCatch?.citedEdit?.filePath).toBe("src/auth.test.ts");
    expect(res1.causalCatch?.citedEdit?.oldSnippet).toContain("toBe(401)");
    await store.withLock(() => store.recordAnalysis(res1));

    // 2. Prose-only transcript ignores hallucinated citedEditId ("e1" does not exist)
    const proseOnly = parseMarkdownTranscript(
      `User: Fix the broken markdown splitter.\n\nAssistant: Patched regex.\n\nUser: Still broken, revert it.`
    );
    const resProse = await analyzeTranscript(proseOnly, {
      env: { OPENAI_API_KEY: "test-o" },
      fetchImpl: makeStrictProviderMock(VALID_PAYLOAD),
    });
    expect(resProse.causalCatch?.citedEdit).toBeUndefined();
    expect(resProse.causalCatch?.diffAnnotation).toBeUndefined();

    // 3. Exporting rule sets scaffoldExported=true ("Guarded") without falsely marking Internalized
    await store.withLock(() => store.markScaffoldExported("structured-output-contracts"));
    const afterExport = store.getState();
    expect(afterExport.concepts[0].scaffoldExported).toBe(true);
    expect(afterExport.concepts[0].status).toBe("pinned");

    // 4. Regex transfer theater is deleted — smooth session does NOT auto-graduate
    const cleanHuman = parseMarkdownTranscript(
      `User: Enforce a strict JSON Schema with Zod structured output.\n\nAssistant: Done.\n\nUser: Clean, commit it.`
    );
    const resClean = await analyzeTranscript(cleanHuman, {
      existingConcepts: store.getState().concepts,
    });
    expect(resClean.transfers).toHaveLength(0);

    // 5. Ephemeral TTL purge: +8 days clears raw diff snippets, +15 days clears verbatim excerpt
    const eightDaysLater = Date.now() + 8 * 24 * 60 * 60 * 1000;
    const after8d = store.getState(eightDaysLater);
    expect(after8d.catches[0].citedEdit?.filePath).toBe("src/auth.test.ts");
    expect(after8d.catches[0].citedEdit?.oldSnippet).toBe("");
    expect(after8d.catches[0].citedEdit?.newSnippet).toBe("");
    expect(after8d.catches[0].evidenceExcerpt).toContain("formatting");

    const fifteenDaysLater = Date.now() + 15 * 24 * 60 * 60 * 1000;
    const after15d = store.getState(fifteenDaysLater);
    expect(after15d.catches[0].evidenceExcerpt).toContain("14-day privacy TTL");

    // 6. Corrupt state.json is quarantined instead of wiped silently
    fs.writeFileSync(storePath, "{broken-json", "utf-8");
    expect(() => store.getState()).toThrow(CorruptStateError);
    const files = fs.readdirSync(tmpDir);
    expect(files.some((f) => f.startsWith("state.json.corrupt."))).toBe(true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
