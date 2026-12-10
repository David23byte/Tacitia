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

/**
 * Extracts file edits from Codex's `apply_patch` unified patch strings:
 *   *** Update File: path/to/file.ts
 *   -old line
 *   +new line
 */
function parseApplyPatchInput(
  patchText: string,
  turnIndex: number,
  startId: number
): { edits: EditEvent[]; redactedCount: number } {
  const edits: EditEvent[] = [];
  let redactedCount = 0;
  let currentFile: string | null = null;
  let oldLines: string[] = [];
  let newLines: string[] = [];

  const flush = () => {
    if (!currentFile || (oldLines.length === 0 && newLines.length === 0)) {
      oldLines = [];
      newLines = [];
      return;
    }
    const rOld = redactSecrets(capSnippet(oldLines.join("\n")));
    const rNew = redactSecrets(capSnippet(newLines.join("\n")));
    redactedCount += rOld.redactedCount + rNew.redactedCount;
    edits.push({
      id: `e${startId + edits.length}`,
      turnIndex,
      filePath: currentFile,
      toolName: "apply_patch",
      oldSnippet: rOld.text,
      newSnippet: rNew.text,
    });
    oldLines = [];
    newLines = [];
  };

  for (const line of patchText.split(/\r?\n/)) {
    const fileMatch = line.match(/^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s+(.+)$/);
    if (fileMatch) {
      flush();
      currentFile = fileMatch[1].trim();
      continue;
    }
    if (!currentFile) continue;
    if (line.startsWith("-") && !line.startsWith("---")) {
      oldLines.push(line.slice(1));
    } else if (line.startsWith("+") && !line.startsWith("+++")) {
      newLines.push(line.slice(1));
    }
  }
  flush();

  return { edits, redactedCount };
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const rec = block as Record<string, unknown>;
    if (typeof rec.text === "string") {
      parts.push(rec.text.trim());
    } else if (typeof rec.input_text === "string") {
      parts.push(rec.input_text.trim());
    }
  }
  return parts.filter(Boolean).join("\n");
}

/**
 * Parses Codex CLI local session logs under `~/.codex/sessions` (`.jsonl`) into
 * Tacitia's shared NormalizedTranscript + deterministic EditEvent[] contract.
 */
export function parseCodexJsonl(
  raw: string,
  options: { filePath?: string; title?: string } = {}
): NormalizedTranscript {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const turns: Turn[] = [];
  const edits: EditEvent[] = [];
  let sessionId: string | undefined;
  let model: string | undefined;
  let firstTimestamp: string | undefined;
  let totalRedacted = 0;

  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (!firstTimestamp && typeof parsed.timestamp === "string") {
      firstTimestamp = parsed.timestamp;
    }

    const type = typeof parsed.type === "string" ? parsed.type : "";
    const payload =
      parsed.payload && typeof parsed.payload === "object"
        ? (parsed.payload as Record<string, unknown>)
        : parsed;

    if (type === "session_meta") {
      if (typeof payload.id === "string") sessionId = payload.id;
      if (typeof payload.model === "string") model = payload.model;
      continue;
    }

    if (type === "turn_context" && !model && typeof payload.model === "string") {
      model = payload.model;
      continue;
    }

    // Codex `response_item` -> message or tool/function call
    if (type === "response_item") {
      const itemType = typeof payload.type === "string" ? payload.type : "";
      if (itemType === "message") {
        const role = payload.role;
        if (role !== "user" && role !== "assistant") continue;
        const text = extractMessageText(payload.content);
        if (!text) continue;
        const redacted = redactSecrets(text);
        totalRedacted += redacted.redactedCount;
        turns.push({
          index: turns.length,
          role,
          content: redacted.text,
          timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : undefined,
        });
      } else if (itemType === "custom_tool_call" || itemType === "function_call") {
        const name = typeof payload.name === "string" ? payload.name : "tool";
        const rawInput =
          typeof payload.input === "string"
            ? payload.input
            : typeof payload.arguments === "string"
              ? payload.arguments
              : "";

        if (name === "apply_patch" && rawInput) {
          let patchStr = rawInput;
          try {
            const maybeJson = JSON.parse(rawInput) as Record<string, unknown>;
            if (typeof maybeJson.patch === "string") patchStr = maybeJson.patch;
            else if (typeof maybeJson.input === "string") patchStr = maybeJson.input;
          } catch {
            // Raw patch string
          }
          const extracted = parseApplyPatchInput(patchStr, turns.length, edits.length + 1);
          edits.push(...extracted.edits);
          totalRedacted += extracted.redactedCount;
        } else if ((name === "edit_file" || name === "write_file" || name === "Edit") && rawInput) {
          try {
            const args = JSON.parse(rawInput) as Record<string, unknown>;
            const fp =
              (typeof args.file_path === "string" && args.file_path) ||
              (typeof args.path === "string" && args.path) ||
              "";
            const oldStr =
              (typeof args.old_string === "string" && args.old_string) ||
              (typeof args.old_str === "string" && args.old_str) ||
              "";
            const newStr =
              (typeof args.new_string === "string" && args.new_string) ||
              (typeof args.new_str === "string" && args.new_str) ||
              (typeof args.content === "string" && args.content) ||
              "";
            if (fp && (oldStr || newStr)) {
              const rOld = redactSecrets(capSnippet(oldStr));
              const rNew = redactSecrets(capSnippet(newStr));
              totalRedacted += rOld.redactedCount + rNew.redactedCount;
              edits.push({
                id: `e${edits.length + 1}`,
                turnIndex: turns.length,
                filePath: fp,
                toolName: name,
                oldSnippet: rOld.text,
                newSnippet: rNew.text,
              });
            }
          } catch {
            // Ignore malformed tool args
          }
        }
      }
      continue;
    }

    // Fallback for Codex `event_msg` (`user_message` / `agent_message`)
    if (type === "event_msg") {
      const sub = typeof payload.type === "string" ? payload.type : "";
      if ((sub === "user_message" || sub === "agent_message") && typeof payload.message === "string") {
        const role = sub === "user_message" ? "user" : "assistant";
        const text = payload.message.trim();
        if (!text) continue;
        // Deduplicate if already captured via response_item
        const prev = turns[turns.length - 1];
        if (prev && prev.role === role && prev.content === text) continue;
        const redacted = redactSecrets(text);
        totalRedacted += redacted.redactedCount;
        turns.push({
          index: turns.length,
          role,
          content: redacted.text,
          timestamp: typeof parsed.timestamp === "string" ? parsed.timestamp : undefined,
        });
      }
    }
  }

  // C12: hash the full content, not just the first 4 KB (same collision as claudeCode).
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12);
  const id = sessionId || `codex-${hash}`;
  const firstUser = turns.find((t) => t.role === "user")?.content ?? "";
  const derivedTitle =
    options.title ||
    (firstUser ? firstUser.replace(/\s+/g, " ").slice(0, 72) : "") ||
    (options.filePath ? path.basename(options.filePath, path.extname(options.filePath)) : `Codex Session ${hash}`);

  return {
    id,
    title: derivedTitle,
    source: "codex_jsonl",
    sourcePath: options.filePath,
    model,
    createdAt: firstTimestamp ?? new Date().toISOString(),
    turns,
    edits: edits.length > 0 ? edits : undefined,
    filesTouched: edits.length > 0 ? summarizeFileTouches(edits) : undefined,
    redactedSecretCount: totalRedacted,
  };
}
