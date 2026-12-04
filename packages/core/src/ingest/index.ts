import path from "node:path";
import type { NormalizedTranscript } from "../types.js";
import { parseClaudeCodeJsonl } from "./claudeCode.js";
import { parseCodexJsonl } from "./codex.js";
import { parseJsonTranscripts } from "./json.js";
import { parseMarkdownTranscript } from "./markdown.js";

export { redactSecrets } from "./redact.js";
export { parseClaudeCodeJsonl } from "./claudeCode.js";
export { parseCodexJsonl } from "./codex.js";
export { parseMarkdownTranscript } from "./markdown.js";
export { parseJsonTranscripts } from "./json.js";
export {
  discoverClaudeCodeSessions,
  discoverLocalSessions,
  getDefaultClaudeProjectsDir,
  getDefaultCodexSessionsDir,
  loadClaudeCodeSessionFile,
  loadLocalSessionFile,
  type LocalSessionSummary,
} from "./scanner.js";

/**
 * Auto-detects format (Claude Code JSONL, Codex JSONL, TCA-002/Claude.ai JSON, or Markdown/Text)
 * and returns one or more normalized, secret-redacted transcripts.
 */
export function ingestRawContent(
  raw: string,
  options: { fileName?: string; title?: string } = {}
): NormalizedTranscript[] {
  const ext = options.fileName ? path.extname(options.fileName).toLowerCase() : "";
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (ext === ".jsonl" || (trimmed.startsWith("{") && trimmed.includes("\n{"))) {
    const firstLine = trimmed.split(/\r?\n/)[0];
    try {
      const obj = JSON.parse(firstLine) as Record<string, unknown>;
      // TCA-002 format has `conversation_id` + `messages` array on each line
      if (Array.isArray(obj.messages) && typeof obj.conversation_id === "string") {
        return parseJsonTranscripts(trimmed, {
          filePath: options.fileName,
          title: options.title,
        });
      }
      // Codex CLI JSONL has `session_meta`, `response_item`, or `event_msg`
      if (obj.type === "session_meta" || obj.type === "response_item" || obj.type === "event_msg") {
        return [
          parseCodexJsonl(trimmed, {
            filePath: options.fileName,
            title: options.title,
          }),
        ];
      }
      // Claude Code JSONL has per-event lines with `type` or `message`
      return [
        parseClaudeCodeJsonl(trimmed, {
          filePath: options.fileName,
          title: options.title,
        }),
      ];
    } catch {
      // Fall through to markdown
    }
  }

  if (ext === ".json" || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = parseJsonTranscripts(trimmed, {
      filePath: options.fileName,
      title: options.title,
    });
    if (parsed.length > 0) return parsed;
  }

  return [
    parseMarkdownTranscript(raw, {
      filePath: options.fileName,
      title: options.title,
      source: options.fileName ? "claude_ai_markdown" : "pasted_text",
    }),
  ];
}
