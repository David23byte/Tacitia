import crypto from "node:crypto";
import type { NormalizedTranscript, Turn } from "../types.js";
import { redactSecrets } from "./redact.js";

function mapMessagesToTurns(messages: Array<Record<string, unknown>>): {
  turns: Turn[];
  redactedCount: number;
} {
  const turns: Turn[] = [];
  let redactedCount = 0;

  for (const msg of messages) {
    const rawRole = msg.role ?? msg.sender;
    let role: "user" | "assistant" | null = null;
    if (rawRole === "user" || rawRole === "human") role = "user";
    if (rawRole === "assistant" || rawRole === "model") role = "assistant";
    if (!role) continue;

    let content = "";
    if (typeof msg.content === "string") {
      content = msg.content.trim();
    } else if (typeof msg.text === "string") {
      content = msg.text.trim();
    } else if (Array.isArray(msg.content)) {
      content = msg.content
        .map((part) => (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string"
          ? ((part as Record<string, unknown>).text as string)
          : ""))
        .filter(Boolean)
        .join("\n")
        .trim();
    }

    if (!content) continue;
    const redacted = redactSecrets(content);
    redactedCount += redacted.redactedCount;
    turns.push({
      index: turns.length,
      role,
      content: redacted.text,
      timestamp: typeof msg.created_at === "string" ? msg.created_at : undefined,
    });
  }

  return { turns, redactedCount };
}

/**
 * Parses either:
 *  - TCA-002 JSONL records (`{ conversation_id, messages, sources }`)
 *  - Claude.ai Export Data `conversations.json` (`[{ uuid, name, chat_messages }]`)
 *  - Generic `{ title, messages: [{ role, content }] }` JSON
 */
export function parseJsonTranscripts(
  raw: string,
  options: { filePath?: string; title?: string } = {}
): NormalizedTranscript[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // Try whole-document JSON first
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const results: NormalizedTranscript[] = [];

    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const rawMsgs = Array.isArray(rec.chat_messages)
        ? (rec.chat_messages as Array<Record<string, unknown>>)
        : Array.isArray(rec.messages)
          ? (rec.messages as Array<Record<string, unknown>>)
          : null;
      if (!rawMsgs || rawMsgs.length === 0) continue;

      const { turns, redactedCount } = mapMessagesToTurns(rawMsgs);
      if (turns.length === 0) continue;

      const isClaudeExport = Array.isArray(rec.chat_messages);
      const isTca = typeof rec.conversation_id === "string" && Array.isArray(rec.sources);
      const firstSrc =
        Array.isArray(rec.sources) && rec.sources[0] && typeof rec.sources[0] === "object"
          ? (rec.sources[0] as Record<string, unknown>)
          : undefined;

      // C12: hash all turns, not just the first 3 — transcripts sharing
      // the first 3 turns used to collide.
      const hash = crypto
        .createHash("sha256")
        .update(JSON.stringify(turns))
        .digest("hex")
        .slice(0, 12);

      const id =
        (typeof rec.conversation_id === "string" && rec.conversation_id) ||
        (typeof rec.uuid === "string" && rec.uuid) ||
        (typeof rec.id === "string" && rec.id) ||
        `json-${hash}`;

      const firstUser = turns.find((t) => t.role === "user")?.content ?? "";
      const title =
        options.title ||
        (typeof rec.name === "string" && rec.name.trim()) ||
        (typeof rec.title === "string" && rec.title.trim()) ||
        firstUser.replace(/\s+/g, " ").slice(0, 72) ||
        `Session ${hash}`;

      results.push({
        id,
        title,
        source: isTca ? "tca_jsonl" : isClaudeExport ? "claude_ai_json" : "claude_ai_json",
        sourcePath: options.filePath,
        model:
          (typeof rec.model === "string" && rec.model) ||
          (firstSrc && typeof firstSrc.model === "string" ? firstSrc.model : undefined),
        createdAt:
          (typeof rec.created_at === "string" && rec.created_at) ||
          new Date().toISOString(),
        turns,
        redactedSecretCount: redactedCount,
      });
    }

    if (results.length > 0) return results;
  } catch {
    // Fall through to JSONL parsing
  }

  // JSONL fallback (e.g., TCA-002 multi-line JSONL)
  const results: NormalizedTranscript[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const sub = parseJsonTranscripts(line, options);
      results.push(...sub);
    } catch {
      continue;
    }
  }
  return results;
}
