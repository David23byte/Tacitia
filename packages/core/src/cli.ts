#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { analyzeTranscript } from "./analysis/analyzer.js";
import {
  discoverClaudeCodeSessions,
  ingestRawContent,
  loadClaudeCodeSessionFile,
} from "./ingest/index.js";
import {
  getDefaultTacitiaStorePath,
  resolveEffectiveProviderEnv,
} from "./storage/config.js";
import { LocalJsonTacitiaStore } from "./storage/store.js";

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const store = new LocalJsonTacitiaStore(getDefaultTacitiaStorePath());
  const effectiveEnv = resolveEffectiveProviderEnv();

  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(`Tacitia CLI (store: ${getDefaultTacitiaStorePath()})
Usage:
  tacitia scan [limit]       Scan ~/.claude/projects (watermarked, skips unchanged logs)
  tacitia ingest <file>      Ingest a .jsonl, .md, or .json transcript
`);
    return;
  }

  if (cmd === "scan") {
    const limit = Number(args[1] || "10");
    const discovered = discoverClaudeCodeSessions(undefined, limit);
    if (discovered.length === 0) {
      console.log("No local Claude Code sessions found in ~/.claude/projects.");
      return;
    }

    let analyzed = 0;
    let silent = 0;
    let skipped = 0;
    let providerNeeded = 0;

    for (const item of discovered) {
      const stat = fs.statSync(item.filePath);
      const raw = fs.readFileSync(item.filePath, "utf-8");
      const contentHash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);

      if (store.hasUnchangedWatermark(item.filePath, stat.mtimeMs, contentHash)) {
        skipped += 1;
        continue;
      }

      const transcript = loadClaudeCodeSessionFile(item.filePath);
      const result = await analyzeTranscript(transcript, {
        env: effectiveEnv,
        existingConcepts: store.getState().concepts,
      });

      await store.withLock(() =>
        store.recordAnalysis({
          ...result,
          watermark: {
            filePath: item.filePath,
            sessionId: transcript.id,
            mtimeMs: stat.mtimeMs,
            contentHash,
            scannedAt: new Date().toISOString(),
          },
        })
      );

      if (result.status === "analyzed" && result.causalCatch) {
        analyzed += 1;
        console.log(`[CATCH] ${transcript.title} -> ${result.causalCatch.conceptName}`);
      } else if (result.status === "provider_required") {
        providerNeeded += 1;
        console.log(`[NEEDS_KEY] ${transcript.title} -> ${result.session.restraint.reason}`);
      } else {
        silent += 1;
        console.log(`[SILENT:${result.session.restraint.verdict}] ${transcript.title}`);
      }
    }

    console.log(
      `\nDone. ${analyzed} catches, ${silent} silent, ${skipped} unchanged skipped${
        providerNeeded > 0 ? `, ${providerNeeded} waiting on LLM API key` : ""
      }.`
    );
    return;
  }

  if (cmd === "ingest") {
    const target = args[1];
    if (!target || !fs.existsSync(target)) {
      console.error("Provide a valid transcript file path.");
      process.exitCode = 1;
      return;
    }
    const raw = fs.readFileSync(target, "utf-8");
    const transcripts = ingestRawContent(raw, { fileName: path.basename(target) });
    for (const t of transcripts) {
      const result = await analyzeTranscript(t, {
        env: effectiveEnv,
        existingConcepts: store.getState().concepts,
      });
      await store.withLock(() => store.recordAnalysis(result));
      if (result.status === "analyzed" && result.causalCatch) {
        console.log(`[CATCH] ${t.title} -> ${result.causalCatch.conceptName}`);
      } else if (result.status === "provider_required") {
        console.log(`[NEEDS_KEY] ${t.title} -> ${result.notice}`);
      } else {
        console.log(`[SILENT:${result.session.restraint.verdict}] ${t.title}`);
      }
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
