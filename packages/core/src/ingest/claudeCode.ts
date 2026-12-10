import crypto from "node:crypto";
import path from "node:path";
import type { EditEvent, FileTouchSummary, NormalizedTranscript, Turn } from "../types.js";
import { redactSecrets } from "./redact.js";

const MAX_SNIPPET_CHARS = 650;

function capSnippet(text: string): string {
  const trimmed = text.replace(/\r\n/g, "\n").trim();
  if (trimmed.length <= MAX_SNIPPET_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_SNIPPET_CHARS)}\n…`;
}

function summarizeFileTouches(edits: EditEvent[]): FileTouchSummary[] {
  const counts = new Map<string, number>();
  for (const e of edits) {
    counts.set(e.filePath, (counts.get(e.filePath) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([filePath, editCount]) => ({
    filePath,
    editCount,
  }));
}

function extractEditsFromToolBlock(
  rec: Record<string, unknown>,
  turnIndex: number,
  nextId: number
): { edits: EditEvent[]; redactedCount: number } {
  const toolName = typeof rec.name === "string" ? rec.name : "";
  const input =
    rec.input && typeof rec.input === "object"
      ? (rec.input as Record<string, unknown>)
      : null;
  if (!input) return { edits: [], redactedCount: 0 };

  const fp =
    (typeof input.file_path === "string" && input.file_path) ||
    (typeof input.path === "string" && input.path) ||
    "";

  const edits: EditEvent[] = [];
  let redactedCount = 0;

  if (toolName === "Edit" && fp) {
    const oldStr = typeof input.old_string === "string" ? input.old_string : "";
    const newStr = typeof input.new_string === "string" ? input.new_string : "";
    if (oldStr || newStr) {
      const rOld = redactSecrets(capSnippet(oldStr));
      const rNew = redactSecrets(capSnippet(newStr));
      redactedCount += rOld.redactedCount + rNew.redactedCount;
      edits.push({
        id: `e${nextId}`,
        turnIndex,
        filePath: fp,
        toolName: "Edit",
        oldSnippet: rOld.text,
        newSnippet: rNew.text,
      });
    }
  } else if (toolName === "MultiEdit" && fp && Array.isArray(input.edits)) {
    for (const sub of input.edits) {
      if (!sub || typeof sub !== "object") continue;
      const s = sub as Record<string, unknown>;
      const oldStr = typeof s.old_string === "string" ? s.old_string : "";
      const newStr = typeof s.new_string === "string" ? s.new_string : "";
      if (!oldStr && !newStr) continue;
      const rOld = redactSecrets(capSnippet(oldStr));
      const rNew = redactSecrets(capSnippet(newStr));
      redactedCount += rOld.redactedCount + rNew.redactedCount;
      edits.push({
        id: `e${nextId + edits.length}`,
        turnIndex,
        filePath: fp,
        toolName: "MultiEdit",
        oldSnippet: rOld.text,
        newSnippet: rNew.text,
      });
    }
  } else if (toolName === "Write" && fp && typeof input.content === "string") {
    const rNew = redactSecrets(capSnippet(input.content));
    redactedCount += rNew.redactedCount;
    edits.push({
      id: `e${nextId}`,
      turnIndex,
      filePath: fp,
      toolName: "Write",
      oldSnippet: "",
      newSnippet: rNew.text,
    });
  }

  return { edits, redactedCount };
}

function extractTextAndEditsFromContent(
  content: unknown,
  turnIndex: number,
  nextEditId: number
): { text: string; hasToolUse: boolean; edits: EditEvent[]; redactedCount: number } {
  if (typeof content === "string") {
    return { text: content.trim(), hasToolUse: false, edits: [], redactedCount: 0 };
  }
  if (!Array.isArray(content)) {
    return { text: "", hasToolUse: false, edits: [], redactedCount: 0 };
  }

  const parts: string[] = [];
  const edits: EditEvent[] = [];
  let hasToolUse = false;
  let redactedCount = 0;

  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const rec = block as Record<string, unknown>;
    if (rec.type === "text" && typeof rec.text === "string") {
      parts.push(rec.text.trim());
    } else if (rec.type === "tool_use") {
      hasToolUse = true;
      const toolName = typeof rec.name === "string" ? rec.name : "tool";
      const extracted = extractEditsFromToolBlock(rec, turnIndex, nextEditId + edits.length);
      if (extracted.edits.length > 0) {
        edits.push(...extracted.edits);
        redactedCount += extracted.redactedCount;
        const files = Array.from(new Set(extracted.edits.map((e) => e.filePath))).join(", ");
        parts.push(`[tool_use: ${toolName} (${files})]`);
      } else {
        parts.push(`[tool_use: ${toolName}]`);
      }
    } else if (rec.type === "tool_result") {
      hasToolUse = true;
    }
  }

  return { text: parts.filter(Boolean).join("\n"), hasToolUse, edits, redactedCount };
}

export function parseClaudeCodeJsonl(
  raw: string,
  options: { filePath?: string; title?: string } = {}
): NormalizedTranscript {
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const turns: Turn[] = [];
  const edits: EditEvent[] = [];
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

    const extracted = extractTextAndEditsFromContent(msg.content, turns.length, edits.length + 1);
    if (extracted.edits.length > 0) {
      edits.push(...extracted.edits);
      totalRedacted += extracted.redactedCount;
    }
    if (!extracted.text) continue;

    // Skip pure tool-result echo turns in Claude Code logs
    if (rawRole === "user" && extracted.text.startsWith("[tool_use:")) continue;

    const redacted = redactSecrets(extracted.text);
    totalRedacted += redacted.redactedCount;

    turns.push({
      index: turns.length,
      role: rawRole,
      content: redacted.text,
      timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : undefined,
      hasToolUse: extracted.hasToolUse,
    });
  }

  // C12: hash the full content, not just the first 4 KB — two sessions
  // sharing a 4 KB prefix and lacking a sessionId used to collide.
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12);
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
    edits: edits.length > 0 ? edits : undefined,
    filesTouched: edits.length > 0 ? summarizeFileTouches(edits) : undefined,
    redactedSecretCount: totalRedacted,
  };
}
