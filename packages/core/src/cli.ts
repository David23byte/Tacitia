#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeTranscript } from "./analysis/analyzer.js";
import {
  generateAutostartConfig,
  runCompanionScanCycle,
  sendQuietOsNotification,
} from "./daemon/companion.js";
import { ingestRawContent } from "./ingest/index.js";
import {
  getDefaultTacitiaStorePath,
  getOrCreateBridgeToken,
  resolveEffectiveProviderEnv,
  rotateBridgeToken,
} from "./storage/config.js";
import { LocalJsonTacitiaStore } from "./storage/store.js";
import { loadAlertsFile, WHISPER_WINDOW_SIZE } from "./storage/alerts.js";
import { buildAlertText } from "./daemon/alerts.js";
import { launchMiniMirror } from "./daemon/miniWindow.js";

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const store = new LocalJsonTacitiaStore(getDefaultTacitiaStorePath());
  const effectiveEnv = resolveEffectiveProviderEnv();

  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(`Tacitia CLI (store: ${getDefaultTacitiaStorePath()})
Usage:
  tacitia scan [limit]             Scan ~/.claude/projects & ~/.codex/sessions (watermarked)
  tacitia morning [limit]          Silent morning check (prints & notifies strictly when catches > 0)
  tacitia ingest <file>            Ingest a .jsonl, .md, or .json transcript
  tacitia test-alert               Open the bottom-right Mini-Mirror now (companion must be running)
  tacitia bridge-token [--rotate]  Print or rotate the Local Chrome Bridge pairing token
  tacitia autostart [--install]    Print (or write) login autostart (Windows / macOS / Linux)
`);
    return;
  }

  if (cmd === "test-alert") {
    const port = Number(process.env.TACITIA_PORT || "4319");
    const base = `http://127.0.0.1:${port}`;
    try {
      const health = await fetch(`${base}/api/health`);
      if (!health.ok) throw new Error(String(health.status));
    } catch {
      console.error(`Tacitia companion isn't running on ${base}. Start it with: npm run companion`);
      process.exitCode = 1;
      return;
    }
    const { settings, runtime } = loadAlertsFile();
    const result = launchMiniMirror({
      url: `${base}/mini?demo=1&size=${settings.size}&style=${settings.style}`,
      width: WHISPER_WINDOW_SIZE.width,
      height: WHISPER_WINDOW_SIZE.height,
      screen: runtime.screen,
    });
    console.log(
      result.method === "app_window"
        ? `Opened the Mini-Mirror with ${result.browser}. Look at the bottom-right corner.`
        : result.method === "default_browser"
          ? "No Edge/Chrome found, so it opened in your default browser instead."
          : `Could not open a window: ${result.error}`
    );
    return;
  }

  if (cmd === "scan" || cmd === "morning") {
    const limit = Number(args[1] || "15");
    const quiet = cmd === "morning";
    const summary = await runCompanionScanCycle({
      store,
      env: effectiveEnv,
      limit,
    });

    if (quiet) {
      if (summary.newCatches.length > 0) {
        // Whisper text only: never put session titles in OS notifications (screen-share safe)
        const text = buildAlertText({ style: "whisper", unreadCount: summary.newCatches.length });
        await sendQuietOsNotification({ title: text.title, body: text.body });
        console.log(`Tacitia Morning Mirror — ${summary.newCatches.length} new catch(es):`);
        for (const c of summary.newCatches) {
          console.log(`  [CATCH] ${c.sessionTitle} -> ${c.conceptName}`);
        }
      }
      return;
    }

    for (const r of summary.results) {
      if (r.status === "analyzed" && r.causalCatch) {
        console.log(`[CATCH] ${r.session.title} -> ${r.causalCatch.conceptName}`);
      } else if (r.status === "provider_required") {
        console.log(`[NEEDS_KEY] ${r.session.title} -> ${r.session.restraint.reason}`);
      } else {
        console.log(`[SILENT:${r.session.restraint.verdict}] ${r.session.title}`);
      }
    }
    console.log(
      `\nDone. ${summary.newCatches.length} catches, ${summary.silentCount} silent, ${summary.skippedUnchanged} unchanged skipped${
        summary.providerRequiredCount > 0
          ? `, ${summary.providerRequiredCount} waiting on LLM API key`
          : ""
      }.`
    );
    return;
  }

  if (cmd === "bridge-token") {
    const rotate = args.includes("--rotate");
    const token = rotate ? rotateBridgeToken() : getOrCreateBridgeToken();
    console.log(token);
    return;
  }

  if (cmd === "autostart") {
    const cliDir = path.dirname(fileURLToPath(import.meta.url));
    const candidateRoot = path.resolve(cliDir, "../../..");
    const repoRoot = fs.existsSync(path.join(candidateRoot, "apps", "web"))
      ? candidateRoot
      : path.resolve(process.cwd());
    const artifact = generateAutostartConfig({ repoRoot });
    if (args.includes("--install")) {
      fs.mkdirSync(path.dirname(artifact.targetPath), { recursive: true });
      fs.writeFileSync(artifact.targetPath, artifact.content, "utf-8");
      console.log(`Wrote ${artifact.platform} companion service to: ${artifact.targetPath}`);
      console.log(`Enable with:\n  ${artifact.enableCommand}`);
      console.log(`Disable with:\n  ${artifact.disableCommand}`);
      return;
    }
    console.log(`# Target: ${artifact.targetPath}\n# Enable: ${artifact.enableCommand}\n`);
    console.log(artifact.content);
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
