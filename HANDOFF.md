# Tacitia — Project Handoff & Roadmap (Ready for T3 Code)

This document captures the verified state of Tacitia and the next queued milestones for continuing locally in **T3 Code** (running Claude Code, Codex, and/or Antigravity on Windows at `C:\Users\david\Tacitia`).

---

## 1. What Is Built & Verified

### V1.1 — Core Causal Mirror & Security Hardening
- Zero-UI `@tacitia/core` engine (`packages/core/`) + CSP/loopback-secured Express API & Editorial React UI (`apps/web/`).
- Empirical Restraint Gate, local secret redaction (`ingest/redact.ts`), mutex-serialized atomic JSON store (`~/.tacitia/state.json`), and corrupt-state quarantine.
- Multi-provider analysis (Gemini, Anthropic, OpenAI / OpenAI-compatible gateway) stored locally with `0600` config isolation (`~/.tacitia/config.json`).

### V1.2a — Grounded Diffs, Canonical Taxonomy & 2-Tab Diet
- **Deterministic `EditEvent[]` extraction:** Parses Claude Code (`~/.claude/projects`) and Codex CLI (`~/.codex/sessions`) `.jsonl` logs, extracting redacted verbatim edits (`Edit`, `MultiEdit`, `Write`, `apply_patch`) + `filesTouched`.
- **Single-source flat schema compiler:** `packages/core/src/analysis/schemaCompiler.ts` + 24-slug canonical taxonomy (`taxonomy.ts`) + HTTP `429` exponential backoff + deterministic `citedEditId` binding (raw diffs stay off-LLM; synthesized fix code is permanently excluded).
- **Locked 4-Zone UI:** Collapsed nav to **`Mirror | Field Guide`** + `Add & Settings`, unspoiled file-touch prediction strip, `Not sure — show me` escape, verbatim `annotated_diff` with auto-faded `// ←` glosses after `>=2` hits, 10s check, and `Save Rule` (`Guarded (CLAUDE.md)` distinct from `Internalized`).
- **Privacy TTLs:** `7-day` raw snippet + `.corrupt.*` cleanup; `14-day` verbatim excerpt purge.

### V1.2b + Phase B — Local Companion, Mirror Alerts & Bottom-Right Mini-Mirror
- **Single-process companion (`npm run companion`):** Serves compiled React UI + API on `127.0.0.1:4319` with cross-platform `--daemon` flag and background polling.
- **Bottom-Right Mini-Mirror (`/mini`):** Opens a compact corner heads-up (`Start` / `Later` snooze) via Edge/Chrome `--app` mode (`packages/core/src/daemon/miniWindow.ts`), expands in-place for the full **Predict → Verbatim Diff Reveal → Save Rule** loop, and auto-closes on `Done` without forcing the user to open the full web dashboard.
- **Calm Scheduler & Isolated Storage (`packages/core/src/storage/alerts.ts`, `daemon/alerts.ts`):**
  - Stored in `~/.tacitia/alerts.json` (separate from API keys).
  - Supports **Morning**, **End of day**, **Morning & End of day**, **As catches arrive** (30m cooldown + quiet hours), and **Off (pull-only)**; coalesces missed sleep slots into **one** catch-up alert; always stays silent when unread catches = `0`.
  - **`Whisper` default** (private on screen shares — never exposes repo names or session titles) + `Preview` mode + `Compact / Standard / Expanded` popup sizes + **`Send test alert`** button & CLI (`npm run tacitia -- test-alert`).
- **Login Autostart (`npm run tacitia -- autostart [--install]`):** Generates Windows Startup-folder `.cmd` (no HKCU Run keys or PowerShell wrappers), macOS `launchd` `.plist`, and Linux `systemd --user` `.service`.

### V1.2c — Zero-Cloud Manifest V3 Chrome Bridge (`apps/extension/`)
- Minimal-permission extension (`activeTab`, `scripting`, `storage`, `host_permissions: ["http://127.0.0.1:4319/*"]`) for 1-click capture from **Claude.ai**, **ChatGPT**, and **Replit**.
- Runs secret redaction inside Chrome before POSTing, authenticated with least-privilege `X-Tacitia-Bridge-Token` (`403` on `/api/state`, `/api/settings/*`, `/api/alerts/*`; strips `personalState` from upload responses).

---

## 2. Quick T3 Code Setup Checklist (Windows)

1. Pull latest changes in `C:\Users\david\Tacitia`:
   ```powershell
   git pull
   npm install
   ```
2. **T3 Code safety defaults to configure once:**
   - Change *Settings → Threads → New threads → Permissions* from **Full access** to **Supervised** or **Auto-accept edits**.
   - Optionally disable T3 Code's default usage telemetry by setting user env var `T3CODE_TELEMETRY_ENABLED=false` (or `DO_NOT_TRACK=1`).
3. Verify locally:
   ```powershell
   npm test
   npm run companion
   ```
   Open `http://127.0.0.1:4319` → **Add & Settings → Mirror Alerts** → click **Send test alert** to verify the bottom-right Edge `--app` Mini-Mirror popup on Windows 11.

---

## 3. Queued Next Milestones (Prompt Ready)

### Milestone 1 — Phase A: Lightweight Native Tray App (Tauri / WebView2)
Wrap [`apps/web/src/components/MiniMirror.tsx`](./apps/web/src/components/MiniMirror.tsx) in a tiny native Windows/macOS system-tray wrapper (~5–10 MB using built-in OS WebView2/WebKit):
- Real system-tray icon + unread dot + native popup positioning above taskbar/menu bar (eliminates Edge window chrome & open PowerShell terminal).
- Native Windows **Focus Assist / Presentation Mode** check before surfacing `Whisper` popups.
- Start cleanly once Phase B's UX feel in `/mini` is confirmed on Windows 11.

### Milestone 2 — Native T3 Code & T3 Chat Ingestion
- **T3 Code SQLite reader (`packages/core/src/ingest/`):** Read `~/.t3/userdata/statev2.sqlite` read-only so sessions from *all* agents orchestrated by T3 Code (Cursor, OpenCode, Grok Build, Antigravity, Claude Code, Codex) flow into Tacitia seamlessly. Keep multi-root Claude Code + Codex scanners watermark-deduplicated so nothing double-counts.
- **T3 Chat Chrome extractor (`apps/extension/extractor.js`):** Add explicit `t3.chat` DOM turn selectors alongside `claude.ai`, `chatgpt.com`, and `replit.com`.

### Milestone 3 — V1.3: Past Project Review ("Before You Start" Pre-Mortem Brief)
- Pick a past project (from tracked sessions or a local repo's session history).
- Synthesize **only** its Restraint-filtered high-friction catches, recurring loops, and saved rules (never dump a whole repo into an LLM prompt).
- Render a calm 1-page **Before You Start** Brief:
  1. Top 2–3 failure loops from last time
  2. 3 constraints to specify before Prompt #1
  3. 1-click **`CLAUDE.md` Starter Pack** export for the new repository.

### Milestone 4 — Optional V1.2a.1 Format Polish
- Lightweight 2-branch CSS-only causal fork comparison card strictly for non-code conceptual catches (`citedEdit` absent). No generative SVGs.
