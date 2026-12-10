import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeTranscript, type AnalyzeTranscriptResult } from "../analysis/analyzer.js";
import { discoverLocalSessions, loadLocalSessionFile } from "../ingest/scanner.js";
import type { TacitiaStore } from "../storage/store.js";

export interface CompanionScanSummary {
  scannedCount: number;
  skippedUnchanged: number;
  newCatches: Array<{ id: string; conceptName: string; sessionTitle: string }>;
  silentCount: number;
  providerRequiredCount: number;
  /** Per-file failures (C38) — one bad file no longer aborts the cycle. */
  failures: Array<{ filePath: string; error: string }>;
  results: AnalyzeTranscriptResult[];
  lastScanAt: string;
}

/**
 * Runs one watermarked background scan cycle across ~/.claude/projects and ~/.codex/sessions.
 * Unchanged files take ~1ms and incur zero LLM calls.
 */
export async function runCompanionScanCycle(options: {
  store: TacitiaStore;
  env?: NodeJS.ProcessEnv;
  claudeDir?: string;
  codexDir?: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<CompanionScanSummary> {
  const discovered = discoverLocalSessions({
    claudeDir: options.claudeDir,
    codexDir: options.codexDir,
    limit: options.limit ?? 15,
  });

  const results: AnalyzeTranscriptResult[] = [];
  const newCatches: CompanionScanSummary["newCatches"] = [];
  const failures: CompanionScanSummary["failures"] = [];
  let skippedUnchanged = 0;
  let silentCount = 0;
  let providerRequiredCount = 0;

  for (const item of discovered) {
    // C38: isolate failures per file. A provider auth error, timeout, or
    // schema failure on one file used to throw out of the whole cycle, so
    // later files were never scanned and no partial summary was returned.
    try {
      let stat: fs.Stats;
      let raw: string;
      try {
        stat = fs.statSync(item.filePath);
        raw = fs.readFileSync(item.filePath, "utf-8");
      } catch {
        continue;
      }

      const contentHash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
      if (options.store.hasUnchangedWatermark(item.filePath, stat.mtimeMs, contentHash)) {
        skippedUnchanged += 1;
        continue;
      }

      const transcript = loadLocalSessionFile(item.filePath, item.source);
      const result = await analyzeTranscript(transcript, {
        env: options.env,
        fetchImpl: options.fetchImpl,
        existingConcepts: options.store.getState().concepts,
      });

      // C37: only watermark on `analyzed` or `silent` outcomes. A
      // `provider_required` session used to be watermarked, so adding an
      // API key later never re-analysed it unless the file changed.
      // (A session whose analysis throws is not watermarked either — the
      // catch below records the failure and the file is retried next cycle.)
      const watermark =
        result.status === "provider_required"
          ? undefined
          : {
              filePath: item.filePath,
              sessionId: transcript.id,
              mtimeMs: stat.mtimeMs,
              contentHash,
              scannedAt: new Date().toISOString(),
            };

      await options.store.withLock(() =>
        options.store.recordAnalysis({
          ...result,
          watermark,
        })
      );

      results.push(result);
      if (result.status === "analyzed" && result.causalCatch) {
        newCatches.push({
          id: result.causalCatch.id,
          conceptName: result.causalCatch.conceptName,
          sessionTitle: transcript.title,
        });
      } else if (result.status === "provider_required") {
        providerRequiredCount += 1;
      } else {
        silentCount += 1;
      }
    } catch (err) {
      failures.push({
        filePath: item.filePath,
        error: err instanceof Error ? err.message : "Unknown scan error.",
      });
    }
  }

  return {
    scannedCount: results.length,
    skippedUnchanged,
    newCatches,
    silentCount,
    providerRequiredCount,
    failures,
    results,
    lastScanAt: new Date().toISOString(),
  };
}

/**
 * Fires a single calm, zero-dependency native OS notification (strictly when newCatches > 0).
 * Uses execFile with argument arrays (never shell interpolation) to prevent command injection.
 */
export function sendQuietOsNotification(params: {
  title: string;
  body: string;
  platform?: NodeJS.Platform;
}): Promise<boolean> {
  const platform = params.platform ?? process.platform;
  const safeTitle = params.title.replace(/[\r\n]+/g, " ").slice(0, 100);
  const safeBody = params.body.replace(/[\r\n]+/g, " ").slice(0, 220);

  return new Promise((resolve) => {
    if (platform === "darwin") {
      // AppleScript via argv so untrusted text is passed safely as parameters, not interpolated into code
      const script =
        'on run argv\n  display notification (item 2 of argv) with title (item 1 of argv)\nend run';
      execFile("osascript", ["-e", script, safeTitle, safeBody], (err) => resolve(!err));
      return;
    }

    if (platform === "linux") {
      execFile("notify-send", ["-a", "Tacitia", safeTitle, safeBody], (err) => resolve(!err));
      return;
    }

    // Headless / unsupported platform: silent no-op
    resolve(false);
  });
}

export interface AutostartArtifact {
  platform: "darwin" | "linux" | "win32";
  targetPath: string;
  content: string;
  enableCommand: string;
  disableCommand: string;
}

/**
 * Generates login autostart for the Tacitia Local Companion:
 * macOS launchd (.plist), Linux systemd --user (.service), or a Windows Startup-folder .cmd.
 */
export function generateAutostartConfig(options: {
  platform?: NodeJS.Platform;
  repoRoot: string;
  nodeBin?: string;
  port?: number;
  homeDir?: string;
  appDataDir?: string;
}): AutostartArtifact {
  const platform = options.platform ?? process.platform;
  const nodeBin = options.nodeBin ?? process.execPath;
  const port = options.port ?? 4319;
  const home = options.homeDir ?? os.homedir();

  if (platform === "win32") {
    // Startup folder (user-scoped, visible in Task Manager > Startup apps). Avoids registry Run keys,
    // PowerShell, and .vbs wrappers that corporate security tools often flag.
    const appData = options.appDataDir ?? process.env.APPDATA ?? path.win32.join(home, "AppData", "Roaming");
    const targetPath = path.win32.join(
      appData,
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs",
      "Startup",
      "Tacitia Companion.cmd"
    );
    const serverEntry = path.win32.join(options.repoRoot, "apps", "web", "dist-server", "index.js");
    const content = [
      "@echo off",
      "rem Tacitia Local Companion: starts minimized at sign-in. Delete this file to disable.",
      `set TACITIA_PORT=${port}`,
      `cd /d "${options.repoRoot}"`,
      `start "Tacitia Companion" /min "${nodeBin}" "${serverEntry}" --daemon`,
      "",
    ].join("\r\n");
    return {
      platform: "win32",
      targetPath,
      content,
      enableCommand: `Starts automatically at your next sign-in. To start now, double-click: "${targetPath}"`,
      disableCommand: `del "${targetPath}"`,
    };
  }

  // launchd/systemd targets are POSIX: pin path.posix so configs are correct even when generated on Windows.
  const serverEntry = path.posix.join(options.repoRoot, "apps", "web", "dist-server", "index.js");

  if (platform === "darwin") {
    const targetPath = path.posix.join(home, "Library", "LaunchAgents", "dev.tacitia.companion.plist");
    const logPath = path.posix.join(home, ".tacitia", "companion.log");
    const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.tacitia.companion</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodeBin}</string>
    <string>${serverEntry}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${options.repoRoot}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>TACITIA_PORT</key>
    <string>${port}</string>
    <key>TACITIA_DAEMON</key>
    <string>1</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${logPath}</string>
  <key>StandardErrorPath</key>
  <string>${logPath}</string>
</dict>
</plist>
`;
    return {
      platform: "darwin",
      targetPath,
      content,
      enableCommand: `launchctl load -w "${targetPath}"`,
      disableCommand: `launchctl unload -w "${targetPath}"`,
    };
  }

  const targetPath = path.posix.join(home, ".config", "systemd", "user", "tacitia-companion.service");
  const content = `[Unit]
Description=Tacitia Local Companion (Causal Mirror Daemon)
After=default.target

[Service]
Type=simple
WorkingDirectory=${options.repoRoot}
Environment=TACITIA_PORT=${port}
Environment=TACITIA_DAEMON=1
ExecStart=${nodeBin} ${serverEntry}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`;
  return {
    platform: "linux",
    targetPath,
    content,
    enableCommand: "systemctl --user daemon-reload && systemctl --user enable --now tacitia-companion.service",
    disableCommand: "systemctl --user disable --now tacitia-companion.service",
  };
}
