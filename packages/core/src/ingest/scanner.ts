import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { NormalizedTranscript } from "../types.js";
import { parseClaudeCodeJsonl } from "./claudeCode.js";
import { parseCodexJsonl } from "./codex.js";

export interface LocalSessionSummary {
  filePath: string;
  projectSlug: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  source: "claude_code_jsonl" | "codex_jsonl";
}

export function getDefaultClaudeProjectsDir(): string {
  return path.join(os.homedir(), ".claude", "projects");
}

export function getDefaultCodexSessionsDir(): string {
  return path.join(os.homedir(), ".codex", "sessions");
}

function walkJsonlDir(
  rootDir: string,
  source: "claude_code_jsonl" | "codex_jsonl",
  out: LocalSessionSummary[]
) {
  if (!fs.existsSync(rootDir)) return;

  const walk = (dir: string, projectSlug: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, projectSlug || entry.name);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size < 200) continue;
          out.push({
            filePath: fullPath,
            projectSlug: projectSlug || (source === "codex_jsonl" ? "codex" : "default"),
            fileName: entry.name,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            source,
          });
        } catch {
          continue;
        }
      }
    }
  };

  walk(rootDir, "");
}

export function discoverClaudeCodeSessions(
  projectsDir: string = getDefaultClaudeProjectsDir(),
  limit = 25
): LocalSessionSummary[] {
  const found: LocalSessionSummary[] = [];
  walkJsonlDir(projectsDir, "claude_code_jsonl", found);
  found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return found.slice(0, limit);
}

export function discoverLocalSessions(options: {
  claudeDir?: string;
  codexDir?: string;
  limit?: number;
} = {}): LocalSessionSummary[] {
  const found: LocalSessionSummary[] = [];
  walkJsonlDir(options.claudeDir ?? getDefaultClaudeProjectsDir(), "claude_code_jsonl", found);
  walkJsonlDir(options.codexDir ?? getDefaultCodexSessionsDir(), "codex_jsonl", found);
  found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return found.slice(0, options.limit ?? 25);
}

export function loadClaudeCodeSessionFile(filePath: string): NormalizedTranscript {
  const raw = fs.readFileSync(filePath, "utf-8");
  return parseClaudeCodeJsonl(raw, { filePath });
}

export function loadLocalSessionFile(
  filePath: string,
  source?: "claude_code_jsonl" | "codex_jsonl"
): NormalizedTranscript {
  const raw = fs.readFileSync(filePath, "utf-8");
  if (source === "codex_jsonl") {
    return parseCodexJsonl(raw, { filePath });
  }
  if (source === "claude_code_jsonl") {
    return parseClaudeCodeJsonl(raw, { filePath });
  }
  // Auto-detect from first JSON line
  const firstLine = raw.trim().split(/\r?\n/)[0] ?? "";
  try {
    const obj = JSON.parse(firstLine) as Record<string, unknown>;
    if (obj.type === "session_meta" || obj.type === "response_item" || obj.type === "event_msg") {
      return parseCodexJsonl(raw, { filePath });
    }
  } catch {
    // Fall through to Claude Code parser
  }
  return parseClaudeCodeJsonl(raw, { filePath });
}
