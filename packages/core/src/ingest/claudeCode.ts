import crypto from "node:crypto";
import path from "node:path";
import type { NormalizedTranscript, Turn } from "../types.js";
import { redactSecrets } from "./redact.js";

function extractTextFromContent(content: unknown): { text: string; hasToolUse: boolean } {
  if (typeof content === "string") {
    return { text: content.trim(), hasToolUse: false };
  }
  if (!Array.isArray(content)) {
    return { text: "", hasToolUse: false };
  }

  const parts: string[] = [];
  let hasToolUse = false;

  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const rec = block as Record<string, unknown>;
    if (rec.type === "text" && typeof rec.text === "string") {
      parts.push(rec.text.trim());
    } else if (rec.type === "tool_use") {
      hasToolUse = true;
      const toolName = typeof rec.name === "string" ? rec.name : "tool";
      parts.push(`[tool_use: ${toolName}]`);
    } else if (rec.type === "tool_result") {
      hasToolUse = true;
    }
  }

  return { text: parts.filter(Boolean).join("\n"), hasToolUse };
}

export function parseClaudeCodeJsonl(
  raw: string,
  options: { filePath?: string; title?: string } = {}
): NormalizedTranscript {
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const turns: Turn[] = [];
  let model: string | undefined;
  let firstTimestamp: string | undefined;
  let sessionId: string | undefined;
  let totalRedacted = 0;

  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (!sessionId && typeof parsed.sessionId === "string") {
      sessionId = parsed.sessionId;
    }
    if (!firstTimestamp && typeof parsed.timestamp === "string") {
      firstTimestamp = parsed.timestamp;
    }

    const msg =
      parsed.message && typeof parsed.message === "object"
        ? (parsed.message as Record<string, unknown>)
        : parsed;

    const rawRole = msg.role ?? parsed.type;
    if (rawRole !== "user" && rawRole !== "assistant") continue;

    if (!model && typeof msg.model === "string") {
      model = msg.model;
    }

    const { text, hasToolUse } = extractTextFromContent(msg.content);
    if (!text) continue;

    // Skip pure tool-result echo turns in Claude Code logs
    if (rawRole === "user" && text.startsWith("[tool_use:")) continue;

    const redacted = redactSecrets(text);
    totalRedacted += redacted.redactedCount;

    turns.push({
      index: turns.length,
      role: rawRole,
      content: redacted.text,
      timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : undefined,
      hasToolUse,
    });
  }

  const hash = crypto.createHash("sha256").update(raw.slice(0, 4096)).digest("hex").slice(0, 12);
  const id = sessionId || `cc-${hash}`;
  const firstUser = turns.find((t) => t.role === "user")?.content ?? "";
  const derivedTitle =
    options.title ||
    (firstUser ? firstUser.replace(/\s+/g, " ").slice(0, 72) : "") ||
    (options.filePath ? path.basename(options.filePath, path.extname(options.filePath)) : `Claude Code Session ${hash}`);

  return {
    id,
    title: derivedTitle,
    source: "claude_code_jsonl",
    sourcePath: options.filePath,
    model,
    createdAt: firstTimestamp ?? new Date().toISOString(),
    turns,
    redactedSecretCount: totalRedacted,
  };
}
