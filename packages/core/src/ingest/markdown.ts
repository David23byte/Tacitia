import crypto from "node:crypto";
import path from "node:path";
import type { NormalizedTranscript, Turn } from "../types.js";
import { redactSecrets } from "./redact.js";

const EXPLICIT_HEADER_RE =
  /^(?:#{1,4}\s*)?(?:---\s*\[\d+\]\s*)?(user|human|you|assistant|claude|chatgpt|gpt|ai)(?:\s*---)?(?:\s*[:：]\s*(.*))?$/i;

function normalizeRole(token: string): "user" | "assistant" {
  const lower = token.toLowerCase();
  if (lower === "user" || lower === "human" || lower === "you") return "user";
  return "assistant";
}

function parseExplicitHeaders(raw: string): Turn[] | null {
  const lines = raw.split(/\r?\n/);
  const turns: Turn[] = [];
  let currentRole: "user" | "assistant" | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (!currentRole) return;
    const text = buffer.join("\n").trim();
    if (text) {
      turns.push({ index: turns.length, role: currentRole, content: text });
    }
    buffer = [];
  };

  let headerMatches = 0;
  for (const line of lines) {
    const match = line.trim().match(EXPLICIT_HEADER_RE);
    if (match) {
      headerMatches += 1;
      flush();
      currentRole = normalizeRole(match[1]);
      if (match[2] && match[2].trim()) {
        buffer.push(match[2].trim());
      }
    } else if (currentRole) {
      buffer.push(line);
    }
  }
  flush();

  return headerMatches >= 2 && turns.length >= 2 ? turns : null;
}

/**
 * Parses Markdown/text conversations with explicit speaker headers (`User:` / `Claude:`).
 * If speaker headers are absent (e.g. raw Ctrl+A copy-paste from Claude.ai), preserves
 * the secret-redacted text in `unlabeledRawText` for single-pass LLM analysis rather than
 * guessing speaker boundaries with brittle regexes.
 */
export function parseMarkdownTranscript(
  raw: string,
  options: { filePath?: string; title?: string; source?: "claude_ai_markdown" | "pasted_text" } = {}
): NormalizedTranscript {
  const redacted = redactSecrets(raw);
  const explicitTurns = parseExplicitHeaders(redacted.text);

  // C12: hash the full content, not just the first 4 KB.
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12);
  const firstLine =
    explicitTurns?.find((t) => t.role === "user")?.content ??
    redacted.text.split(/\r?\n/).find((l) => l.trim().length > 0) ??
    "";
  const fallbackTitle = options.filePath
    ? path.basename(options.filePath, path.extname(options.filePath))
    : firstLine.replace(/\s+/g, " ").slice(0, 72) || `Transcript ${hash}`;

  return {
    id: `md-${hash}`,
    title: options.title || fallbackTitle,
    source: options.source ?? "claude_ai_markdown",
    sourcePath: options.filePath,
    createdAt: new Date().toISOString(),
    turns: explicitTurns ?? [],
    unlabeledRawText: explicitTurns ? undefined : redacted.text.trim(),
    redactedSecretCount: redacted.redactedCount,
  };
}
