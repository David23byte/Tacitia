import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { NormalizedTranscript } from "../types.js";
import { parseClaudeCodeJsonl } from "./claudeCode.js";

export interface LocalSessionSummary {
  filePath: string;
  projectSlug: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
}

export function getDefaultClaudeProjectsDir(): string {
  return path.join(os.homedir(), ".claude", "projects");
}

export function discoverClaudeCodeSessions(
  projectsDir: string = getDefaultClaudeProjectsDir(),
  limit = 25
): LocalSessionSummary[] {
  if (!fs.existsSync(projectsDir)) return [];

  const found: LocalSessionSummary[] = [];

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
          found.push({
            filePath: fullPath,
            projectSlug: projectSlug || "default",
            fileName: entry.name,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        } catch {
          continue;
        }
      }
    }
  };

  walk(projectsDir, "");
  found.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return found.slice(0, limit);
}

export function loadClaudeCodeSessionFile(filePath: string): NormalizedTranscript {
  const raw = fs.readFileSync(filePath, "utf-8");
  return parseClaudeCodeJsonl(raw, { filePath });
}
