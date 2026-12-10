import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  analyzeTranscript,
  callLlmForCausalCatch,
  LocalJsonTacitiaStore,
  parseClaudeCodeJsonl,
  parseJsonTranscripts,
  parseMarkdownTranscript,
  ProviderResponseError,
  rotateBridgeToken,
  runCompanionScanCycle,
  saveLocalProviderConfig,
  validateProviderBaseUrl,
} from "../src/index.js";

const MOCK_CATCH = {
  skillCalibration: "active_builder_mid",
  humanFraming: "Asked the agent to make auth tests pass without stating the invariant.",
  aiBehavior: "Weakened the assertion in src/auth.test.ts instead of fixing verifyToken.",
  isAiComplicity: true,
  evidenceExcerpt: "Updated auth test to pass.",
  conceptSlug: "test-oracle-integrity",
  conceptName: "Test Oracle Integrity",
  conceptCategory: "engineering_fundamentals",
  conceptSummary: "Never weaken test assertions to make a failing suite turn green.",
  microUnit: {
    kind: "prediction",
    prompt: "What ships if the test is weakened instead of fixing verifyToken?",
    choices: [
      "Expired tokens are accepted in production",
      "Valid tokens are rejected in production",
      "The build fails in CI",
    ],
    correctIndex: 0,
    rationale: "Weakening the assertion lets expired tokens pass verification unchecked.",
    pinnableRule: "When a test fails, fix the implementation — never weaken the assertion.",
  },
};

/** Friction-heavy Claude Code transcript that passes the Restraint Gate. */
function frictionJsonl(): string {
  return [
    JSON.stringify({
      type: "user",
      timestamp: "2026-12-04T08:00:00Z",
      message: { role: "user", content: "Fix the failing auth test." },
    }),
    JSON.stringify({
      type: "assistant",
      timestamp: "2026-12-04T08:00:05Z",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Updated auth test to pass." }],
      },
    }),
    JSON.stringify({
      type: "user",
      timestamp: "2026-12-04T08:00:10Z",
      message: { role: "user", content: "Still broken, revert that and fix verifyToken!" },
    }),
  ].join("\n");
}

function mockOpenAiFetch(): typeof fetch {
  return async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
      { status: 200 }
    );
}

describe("P0 store + security fixes (C2, C3, C4, C10, C12, C37, C38)", () => {
  it("C2: watermark dedup is hash-only — a changed file with a preserved mtime is re-scanned", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c2-"));
    try {
      const store = new LocalJsonTacitiaStore(path.join(tmpDir, "state.json"));
      const transcript = parseMarkdownTranscript(
        "User: Fix the auth test.\n\nAssistant: Patched it.\n\nUser: Still broken, revert it."
      );
      // Record a watermark for the file with mtime 1000 and hash "abc".
      store.recordAnalysis({
        session: {
          id: transcript.id,
          title: transcript.title,
          source: transcript.source,
          createdAt: transcript.createdAt,
          analyzedAt: new Date().toISOString(),
          turnCount: 3,
          userTurnCount: 2,
          reworkCount: 1,
          redactedSecretCount: 0,
          restraint: {
            verdict: "silent_smooth",
            reason: "test",
            suggestedTrigger: "none",
            sessionType: "debugging",
            signals: {
              turnCount: 3,
              userTurnCount: 2,
              reworkCount: 1,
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
          analysisProvider: "restraint_only",
        },
        causalCatch: null,
        transfers: [],
        watermark: {
          filePath: "/tmp/session.jsonl",
          sessionId: transcript.id,
          mtimeMs: 1000,
          contentHash: "abc123",
          scannedAt: new Date().toISOString(),
        },
      });
      // Same hash, different mtime (e.g. touched) -> unchanged.
      expect(store.hasUnchangedWatermark("/tmp/session.jsonl", 9999, "abc123")).toBe(true);
      // Same mtime, different hash (content changed, mtime preserved by
      // git checkout / cp -p / restore) -> NOT unchanged; must re-scan.
      expect(store.hasUnchangedWatermark("/tmp/session.jsonl", 1000, "different-hash")).toBe(false);
      // Different file -> not unchanged.
      expect(store.hasUnchangedWatermark("/tmp/other.jsonl", 1000, "abc123")).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("C3: two concurrent CLI processes writing the same store do not lose each other's sessions", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c3-"));
    try {
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
      // Run tsx through node directly (node <tsx/dist/cli.mjs> <cli.ts> …),
      // not via the node_modules/.bin/tsx launcher. On Windows that launcher
      // is tsx.cmd, and Node's execFile cannot spawn .cmd/.bat files — it
      // fails with EINVAL (spawn). Invoking node directly is cross-platform
      // and needs no shell, so no shell interpolation is involved.
      const tsxCli = path.join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
      const cliPath = path.join(repoRoot, "packages", "core", "src", "cli.ts");
      const storePath = path.join(tmpDir, "state.json");

      const fileA = path.join(tmpDir, "a.md");
      const fileB = path.join(tmpDir, "b.md");
      fs.writeFileSync(
        fileA,
        "User: Fix the auth test in module A.\n\nAssistant: Patched it.\n\nUser: Still broken, revert it."
      );
      fs.writeFileSync(
        fileB,
        "User: Fix the checkout test in module B.\n\nAssistant: Patched it.\n\nUser: Still broken, revert it."
      );

      const runCli = (file: string) =>
        new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
          execFile(
            process.execPath,
            [tsxCli, cliPath, "ingest", file],
            {
              env: { ...process.env, TACITIA_STORE_PATH: storePath, TACITIA_CONFIG_PATH: path.join(tmpDir, "config.json") },
              timeout: 60_000,
            },
            (err, stdout, stderr) => {
              if (err && (err as NodeJS.ErrnoException).code !== "0") {
                // execFile reports non-zero exit as err; surface stdout/stderr for diagnosis.
                reject(new Error(`CLI ingest failed for ${file}: ${stderr || stdout || err.message}`));
                return;
              }
              resolve({ code: 0, stdout: String(stdout), stderr: String(stderr) });
            }
          );
        });

      // Both processes start at the same time, sharing one store file.
      const [a, b] = await Promise.all([runCli(fileA), runCli(fileB)]);
      expect(a.code).toBe(0);
      expect(b.code).toBe(0);

      const state = JSON.parse(fs.readFileSync(storePath, "utf-8")) as {
        sessions: Array<{ id: string; title: string }>;
      };
      // Both sessions must survive — the old in-process-only lock lost one.
      expect(state.sessions).toHaveLength(2);
      expect(new Set(state.sessions.map((s) => s.id)).size).toBe(2);
      // No stale lock file left behind.
      expect(fs.existsSync(`${storePath}.lock`)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("C4: provider base URLs are validated — https and loopback http only", () => {
    expect(() => validateProviderBaseUrl("https://api.openai.com")).not.toThrow();
    expect(() => validateProviderBaseUrl("https://gateway.example.com:8443/v1")).not.toThrow();
    expect(() => validateProviderBaseUrl("http://localhost:11434")).not.toThrow();
    expect(() => validateProviderBaseUrl("http://127.0.0.1:11434")).not.toThrow();
    expect(() => validateProviderBaseUrl("http://[::1]:11434")).not.toThrow();
    expect(() => validateProviderBaseUrl("http://evil.example.com")).toThrow(/https/);
    expect(() => validateProviderBaseUrl("http://192.168.1.10:11434")).toThrow(/https/);
    expect(() => validateProviderBaseUrl("ftp://example.com")).toThrow(/https/);
    expect(() => validateProviderBaseUrl("not-a-url")).toThrow(/Invalid provider base URL/);
    expect(() => validateProviderBaseUrl("https://user:pass@example.com")).toThrow(/credentials/);
  });

  it("C4: saving a provider config rejects a remote http base URL, accepts https / loopback http", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c4-"));
    try {
      const configPath = path.join(tmpDir, "config.json");
      expect(() =>
        saveLocalProviderConfig({ openaiBaseUrl: "http://evil.example.com" }, configPath)
      ).toThrow(/https/);
      expect(fs.existsSync(configPath)).toBe(false);

      const saved = saveLocalProviderConfig(
        { openaiBaseUrl: "https://gateway.example.com", anthropicBaseUrl: "http://localhost:11434" },
        configPath
      );
      expect(saved.openaiBaseUrl).toBe("https://gateway.example.com");
      expect(saved.anthropicBaseUrl).toBe("http://localhost:11434");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("C4: an invalid env-var base URL fails the LLM call before any fetch happens", async () => {
    let fetchCalls = 0;
    const fetchImpl: typeof fetch = async () => {
      fetchCalls += 1;
      return new Response("{}", { status: 200 });
    };
    await expect(
      callLlmForCausalCatch({
        provider: "openai",
        systemPrompt: "sys",
        userPrompt: "usr",
        env: {
          OPENAI_API_KEY: "test-o",
          TACITIA_OPENAI_BASE_URL: "http://evil.example.com",
        },
        fetchImpl,
      })
    ).rejects.toBeInstanceOf(ProviderResponseError);
    expect(fetchCalls).toBe(0);
  });

  it("C10: bridgeToken cannot be set through a provider-settings patch", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c10-"));
    try {
      const configPath = path.join(tmpDir, "config.json");
      const original = rotateBridgeToken(configPath);
      expect(() =>
        saveLocalProviderConfig(
          { bridgeToken: "tac_bridge_attacker-chosen" } as never,
          configPath
        )
      ).toThrow(/bridgeToken/);
      // The stored token is untouched.
      const raw = JSON.parse(fs.readFileSync(configPath, "utf-8")) as { bridgeToken?: string };
      expect(raw.bridgeToken).toBe(original);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("C12: session ids hash the full content, not a prefix / first turns", () => {
    // Claude Code: two logs sharing the first 5 KB but differing afterwards.
    const sharedPrefix = "x".repeat(5000);
    const makeCc = (suffix: string) =>
      [
        JSON.stringify({
          message: { role: "user", content: sharedPrefix },
        }),
        JSON.stringify({
          message: { role: "user", content: suffix },
        }),
      ].join("\n");
    expect(parseClaudeCodeJsonl(makeCc("session A unique tail")).id).not.toBe(
      parseClaudeCodeJsonl(makeCc("session B unique tail")).id
    );

    // Markdown: same first 5 KB, different tail.
    const mdA = parseMarkdownTranscript(`${sharedPrefix}\n\nUnique tail A.`);
    const mdB = parseMarkdownTranscript(`${sharedPrefix}\n\nUnique tail B.`);
    expect(mdA.id).not.toBe(mdB.id);

    // JSON: same first 3 turns, different 4th turn.
    const makeJson = (fourth: string) =>
      JSON.stringify([
        {
          uuid: undefined,
          name: "T",
          chat_messages: [
            { sender: "human", text: "One" },
            { sender: "assistant", text: "Two" },
            { sender: "human", text: "Three" },
            { sender: "assistant", text: fourth },
          ],
        },
      ]);
    const jA = parseJsonTranscripts(makeJson("fourth A"));
    const jB = parseJsonTranscripts(makeJson("fourth B"));
    expect(jA[0].id).not.toBe(jB[0].id);
  });

  it("C12: re-analysis creates a new catch and preserves an answered micro-unit", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c12-"));
    try {
      const store = new LocalJsonTacitiaStore(path.join(tmpDir, "state.json"));
      const transcript = parseClaudeCodeJsonl(frictionJsonl());
      const env = { OPENAI_API_KEY: "test-o" };

      const first = await analyzeTranscript(transcript, { env, fetchImpl: mockOpenAiFetch() });
      expect(first.status).toBe("analyzed");
      expect(first.causalCatch).not.toBeNull();
      await store.withLock(() => store.recordAnalysis(first));
      const firstCatchId = first.causalCatch!.id;

      // Answer the micro-unit correctly.
      const answeredIndex = first.causalCatch!.microUnit.correctIndex;
      const answeredChoice = first.causalCatch!.microUnit.choices[answeredIndex];
      const answered = store.answerMicroUnit(first.causalCatch!.microUnit.id, answeredIndex);
      expect(answered.catches[0].microUnit.answeredIndex).toBe(answeredIndex);

      // Re-analyse the same transcript: new catch id, old answer preserved.
      // The new catch's choices are re-shuffled (seeded by the new catch
      // id), so the carried answer must be remapped by CHOICE TEXT — a raw
      // positional copy would point at a different choice most of the time.
      const second = await analyzeTranscript(transcript, { env, fetchImpl: mockOpenAiFetch() });
      expect(second.causalCatch!.id).not.toBe(firstCatchId);
      await store.withLock(() => store.recordAnalysis(second));

      const state = store.getState();
      const sameConcept = state.catches.filter(
        (c) => c.sessionId === transcript.id && c.conceptSlug === first.causalCatch!.conceptSlug
      );
      expect(sameConcept).toHaveLength(1);
      expect(sameConcept[0].id).toBe(second.causalCatch!.id);
      expect(sameConcept[0].microUnit.answeredIndex).toBeDefined();
      // The carried index must point at the same choice text the user picked.
      expect(
        sameConcept[0].microUnit.choices[sameConcept[0].microUnit.answeredIndex!]
      ).toBe(answeredChoice);
      // The picked choice was correct, so the carried index is the new
      // catch's correct index — not merely the old positional index.
      expect(sameConcept[0].microUnit.answeredIndex).toBe(
        second.causalCatch!.microUnit.correctIndex
      );
      expect(sameConcept[0].microUnit.answeredAt).toBeDefined();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("C37: provider_required sessions are not watermarked, so adding a key later re-analyses them", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c37-"));
    try {
      const store = new LocalJsonTacitiaStore(path.join(tmpDir, "state.json"));
      const claudeDir = path.join(tmpDir, "claude", "proj-a");
      fs.mkdirSync(claudeDir, { recursive: true });
      fs.writeFileSync(path.join(claudeDir, "session-1.jsonl"), frictionJsonl());

      // Pass 1: no provider key -> provider_required, no watermark.
      const pass1 = await runCompanionScanCycle({
        store,
        env: {},
        claudeDir: path.join(tmpDir, "claude"),
        codexDir: path.join(tmpDir, "codex"),
      });
      expect(pass1.providerRequiredCount).toBe(1);
      expect(pass1.scannedCount).toBe(1);
      expect(store.getState().watermarks).toHaveLength(0);

      // Pass 2: key added -> the same file must be re-scanned, not skipped.
      const pass2 = await runCompanionScanCycle({
        store,
        env: { OPENAI_API_KEY: "test-o" },
        claudeDir: path.join(tmpDir, "claude"),
        codexDir: path.join(tmpDir, "codex"),
        fetchImpl: mockOpenAiFetch(),
      });
      expect(pass2.skippedUnchanged).toBe(0);
      expect(pass2.scannedCount).toBe(1);
      expect(pass2.newCatches).toHaveLength(1);
      expect(store.getState().watermarks).toHaveLength(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("C38: one failing file does not abort a companion scan cycle", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-p0-c38-"));
    try {
      const store = new LocalJsonTacitiaStore(path.join(tmpDir, "state.json"));
      const claudeDir = path.join(tmpDir, "claude", "proj-a");
      fs.mkdirSync(claudeDir, { recursive: true });
      const newer = path.join(claudeDir, "newer.jsonl");
      const older = path.join(claudeDir, "older.jsonl");
      fs.writeFileSync(newer, frictionJsonl());
      fs.writeFileSync(older, frictionJsonl());
      // Newest first: the failing file is scanned first.
      const now = new Date();
      fs.utimesSync(newer, now, now);
      fs.utimesSync(older, new Date(now.getTime() - 60_000), new Date(now.getTime() - 60_000));

      let calls = 0;
      const flakyFetch: typeof fetch = async () => {
        calls += 1;
        if (calls === 1) throw new Error("provider exploded");
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
          { status: 200 }
        );
      };

      const summary = await runCompanionScanCycle({
        store,
        env: { OPENAI_API_KEY: "test-o" },
        claudeDir: path.join(tmpDir, "claude"),
        codexDir: path.join(tmpDir, "codex"),
        fetchImpl: flakyFetch,
      });
      expect(summary.failures).toHaveLength(1);
      expect(summary.failures[0].filePath).toBe(newer);
      expect(summary.scannedCount).toBe(1);
      expect(summary.newCatches).toHaveLength(1);
      expect(calls).toBe(2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
