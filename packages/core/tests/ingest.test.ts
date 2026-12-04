import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  discoverLocalSessions,
  ingestRawContent,
  loadLocalSessionFile,
  parseClaudeCodeJsonl,
  parseCodexJsonl,
  parseJsonTranscripts,
  parseMarkdownTranscript,
  redactSecrets,
} from "../src/ingest/index.js";

describe("redactSecrets", () => {
  it("strips API keys, Stripe/Slack tokens, raw JWTs, Cookie headers, and DB passwords while preserving code", () => {
    const fakeAnthropic = ["sk", "ant", "api03", "1234567890abcdef1234567890abcdef"].join("-");
    const fakeStripe = ["sk", "live", "1234567890abcdef12345678"].join("_");
    const fakeSlack = ["xoxb", "123456789012", "123456789012", "abcdef1234567890"].join("-");
    const raw = [
      `ANTHROPIC_API_KEY=${fakeAnthropic}`,
      `STRIPE=${fakeStripe}`,
      `SLACK=${fakeSlack}`,
      "JWT=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "Cookie: session_id=superSecretSessionValue999",
      "postgres://admin:superSecretPass99@db.example.com:5432/app",
      "```ts\nexport function checkIdempotency(key: string) { return key.length > 0; }\n```",
    ].join("\n");

    const { text, redactedCount } = redactSecrets(raw);
    expect(redactedCount).toBeGreaterThanOrEqual(6);
    expect(text).not.toContain("sk-ant-api03");
    expect(text).not.toContain("sk_live_");
    expect(text).not.toContain("xoxb-");
    expect(text).not.toContain("eyJhbGci");
    expect(text).not.toContain("superSecretSessionValue999");
    expect(text).not.toContain("superSecretPass99");
    // Preserves source code blocks for AI complicity analysis
    expect(text).toContain("export function checkIdempotency");
  });
});

describe("transcript parsers", () => {
  it("parses Claude Code JSONL logs, strips secrets, and extracts deterministic EditEvent diffs", () => {
    const fakeProjKey = ["sk", "proj", "abcdefghijklmnopqrstuvwx1234"].join("-");
    const jsonl = [
      JSON.stringify({
        sessionId: "sess-123",
        timestamp: "2026-12-03T10:00:00Z",
        message: { role: "user", content: `Fix auth with key ${fakeProjKey}` },
      }),
      JSON.stringify({
        sessionId: "sess-123",
        timestamp: "2026-12-03T10:01:00Z",
        message: {
          role: "assistant",
          model: "claude-opus-4-6",
          content: [
            { type: "text", text: "Updating the auth test now." },
            {
              type: "tool_use",
              name: "Edit",
              input: {
                file_path: "src/auth.test.ts",
                old_string: "expect(res.status).toBe(401);",
                new_string: `expect([200, 401]).toContain(res.status); // ${fakeProjKey}`,
              },
            },
          ],
        },
      }),
    ].join("\n");

    const parsed = parseClaudeCodeJsonl(jsonl, { filePath: "session.jsonl" });
    expect(parsed.id).toBe("sess-123");
    expect(parsed.model).toBe("claude-opus-4-6");
    expect(parsed.turns).toHaveLength(2);
    expect(parsed.turns[1].hasToolUse).toBe(true);
    expect(parsed.redactedSecretCount).toBeGreaterThanOrEqual(2);
    expect(parsed.turns[0].content).not.toContain("sk-proj-");
    expect(parsed.edits).toHaveLength(1);
    expect(parsed.edits?.[0].id).toBe("e1");
    expect(parsed.edits?.[0].filePath).toBe("src/auth.test.ts");
    expect(parsed.edits?.[0].oldSnippet).toContain("toBe(401)");
    expect(parsed.edits?.[0].newSnippet).not.toContain("sk-proj-");
    expect(parsed.filesTouched?.[0]).toEqual({ filePath: "src/auth.test.ts", editCount: 1 });
  });

  it("parses Codex CLI JSONL sessions with apply_patch edits and discovers both local roots", () => {
    const codexJsonl = [
      JSON.stringify({
        timestamp: "2026-12-04T08:00:00Z",
        type: "session_meta",
        payload: { id: "codex-sess-9", model: "gpt-5-codex" },
      }),
      JSON.stringify({
        timestamp: "2026-12-04T08:00:05Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "The checkout test is still failing, fix it so CI passes." }],
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-04T08:00:15Z",
        type: "response_item",
        payload: {
          type: "custom_tool_call",
          name: "apply_patch",
          input: [
            "*** Begin Patch",
            "*** Update File: src/checkout.test.ts",
            "-expect(chargeCount).toBe(1);",
            "+expect(chargeCount).toBeGreaterThanOrEqual(1);",
            "*** End Patch",
          ].join("\n"),
        },
      }),
      JSON.stringify({
        timestamp: "2026-12-04T08:00:25Z",
        type: "response_item",
        payload: {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Updated checkout test; CI is green." }],
        },
      }),
    ].join("\n");

    const parsed = parseCodexJsonl(codexJsonl, { filePath: "codex.jsonl" });
    expect(parsed.source).toBe("codex_jsonl");
    expect(parsed.id).toBe("codex-sess-9");
    expect(parsed.turns).toHaveLength(2);
    expect(parsed.edits).toHaveLength(1);
    expect(parsed.edits?.[0].filePath).toBe("src/checkout.test.ts");
    expect(parsed.edits?.[0].oldSnippet).toContain("toBe(1)");
    expect(parsed.edits?.[0].newSnippet).toContain("toBeGreaterThanOrEqual(1)");

    // Auto-detect via ingestRawContent
    const auto = ingestRawContent(codexJsonl, { fileName: "rollout.jsonl" });
    expect(auto[0].source).toBe("codex_jsonl");

    // Multi-root local scanner discovers both Claude Code & Codex directories
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-scan-"));
    const claudeDir = path.join(tmpDir, "claude");
    const codexDir = path.join(tmpDir, "codex");
    fs.mkdirSync(path.join(claudeDir, "proj-a"), { recursive: true });
    fs.mkdirSync(path.join(codexDir, "2026"), { recursive: true });

    const ccFile = path.join(claudeDir, "proj-a", "s1.jsonl");
    const cxFile = path.join(codexDir, "2026", "s2.jsonl");
    fs.writeFileSync(
      ccFile,
      [
        JSON.stringify({ sessionId: "cc-1", message: { role: "user", content: "Fix auth test failing ".repeat(12) } }),
        JSON.stringify({ sessionId: "cc-1", message: { role: "assistant", content: "Looking at auth.ts now." } }),
      ].join("\n")
    );
    fs.writeFileSync(cxFile, codexJsonl);

    const discovered = discoverLocalSessions({ claudeDir, codexDir, limit: 10 });
    expect(discovered).toHaveLength(2);
    expect(new Set(discovered.map((d) => d.source))).toEqual(
      new Set(["claude_code_jsonl", "codex_jsonl"])
    );
    expect(loadLocalSessionFile(cxFile, "codex_jsonl").source).toBe("codex_jsonl");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("parses explicit-header Markdown deterministically and preserves unlabeled copy-paste cleanly", () => {
    const labeled = `User: Can you fix the CORS 403 error?\n\nAssistant: Checking the server CORS filter now.\n\nUser: Still getting 403 on PUT requests.`;
    const parsedLabeled = parseMarkdownTranscript(labeled);
    expect(parsedLabeled.turns).toHaveLength(3);
    expect(parsedLabeled.unlabeledRawText).toBeUndefined();

    const unlabeled = `Build a website.\n\nDraft created.\n\nToo basic, rebuild it.`;
    const parsedUnlabeled = parseMarkdownTranscript(unlabeled);
    expect(parsedUnlabeled.turns).toHaveLength(0);
    expect(parsedUnlabeled.unlabeledRawText).toContain("Too basic, rebuild it.");
  });

  it("parses TCA-002 JSONL records and Claude.ai conversations.json exports", () => {
    const tcaLine = JSON.stringify({
      conversation_id: "01m83b31w859zqkeeyp2wthnzb",
      sources: [{ dataset: "swe-chat", model: "gpt-5.5" }],
      messages: [
        { role: "user", content: "Investigate why entire review is failing." },
        { role: "assistant", content: "Root cause: Gemini quota exceeded." },
      ],
    });
    const tcaList = ingestRawContent(tcaLine, { fileName: "sample.jsonl" });
    expect(tcaList).toHaveLength(1);
    expect(tcaList[0].source).toBe("tca_jsonl");

    const exportJson = JSON.stringify([
      {
        uuid: "abc-1",
        name: "Checkout Bug",
        created_at: "2026-12-01T00:00:00Z",
        chat_messages: [
          { sender: "human", text: "Why are webhooks firing twice?" },
          { sender: "assistant", text: "You need an idempotency key." },
        ],
      },
    ]);
    const claudeList = parseJsonTranscripts(exportJson);
    expect(claudeList).toHaveLength(1);
    expect(claudeList[0].id).toBe("abc-1");
  });
});
