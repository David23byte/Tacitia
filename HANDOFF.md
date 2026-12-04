# Tacitia — Project Handoff & Roadmap (Ready for T3 Code)

This document captures the verified state of Tacitia and the next queued milestones for continuing locally in **T3 Code** (running Claude Code, Codex, and/or Antigravity on Windows at `C:\Users\david\Projects\Tacitia`).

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

0. **Prerequisite — Node.js `22.12+`** (Node 22 LTS or 24 LTS recommended; also `>=26`). This floor comes from the dev toolchain (Vitest 5 requires `^22.12.0 || ^24.0.0 || >=26.0.0`, the strictest of the toolchain ranges) and is declared in root `package.json` `engines`. Check with `node -v`.
1. Pull latest changes in `C:\Users\david\Projects\Tacitia`:
   ```powershell
   git pull
   npm install
   ```
2. **T3 Code safety defaults to configure once:**
   - Change *Settings → Threads → New threads → Permissions* from **Full access** to **Supervised** or **Auto-accept edits**.
   - Optionally disable T3 Code's default usage telemetry by setting user env var `T3CODE_TELEMETRY_ENABLED=false` (or `DO_NOT_TRACK=1`).
3. Verify locally (same sequence as CI; see [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)):
   ```powershell
   npm ci
   npm run typecheck
   npm run build
   npm test
   npm audit --omit=dev
   ```
   Tests are hermetic ([`vitest.setup.ts`](./vitest.setup.ts)): no API keys, no paid LLM calls, no personal logs, and no access to the real `~/.tacitia` state. `HOME`/`USERPROFILE`/`TACITIA_*` point to a temp sandbox, provider keys are stripped, and non-loopback network calls are blocked.
4. Manually verify the companion and Mini-Mirror (not covered by CI because it opens a real browser window):
   ```powershell
   npm run companion
   ```
   Open `http://127.0.0.1:4319` → **Add & Settings → Mirror Alerts** → click **Send test alert** to verify the bottom-right Edge `--app` Mini-Mirror popup on Windows 11.
5. **Continuous integration:** every pull request and push to `main` runs `npm ci` → `typecheck` → `build` → `test` on Windows, macOS, and Linux across Node.js LTS 22, 24, and 26, plus a production `npm audit --omit=dev` job. Merge only when all checks are green.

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

---

## 4. Technical Backlog (Known, Non-Blocking)

Recorded during the 2026-12 dependency security maintenance (Zod 3 → 4.6.7, Vitest 3 → 5.1.2). All three pre-date that upgrade; none blocks `npm run build`, `npm test`, or `npm audit`.

1. ~~**Vite type-check split in `apps/web/vite.config.ts`**~~ — **Resolved (CI setup):** `apps/web` now uses `vite@^7.3.8`, the same single copy used by `@vitejs/plugin-react@4.7` and Vitest, so `npm run typecheck` is clean and enforced in CI. Build, `/`, `/mini`, CSP (no inline scripts), and the Vite dev server were re-verified.
2. **Raw Zod error bodies in API `400` responses:** `POST /api/settings/alerts` (and other handlers that forward `err.message`) return the raw JSON-serialized `ZodError` issue array (e.g. `{"error":"[{\"code\":\"invalid_format\",...,\"message\":\"Use HH:MM (24h)\"}]"}`), which the UI displays verbatim. Fix: map Zod failures to a concise human message (e.g. `z.prettifyError` or first `issue.message`) at the server boundary without leaking schema internals.
3. **Windows file-permission limitation:** `config.json` (API keys, bridge token), `state.json`, and `alerts.json` are written with `mode: 0o600` + `chmodSync`, which only applies on macOS/Linux. On Windows, Node's `chmod` only toggles read-only, so protection relies on the default per-user ACL of `%USERPROFILE%\.tacitia`. The `0600` test assertion is skipped on `win32` for this reason. Fix (optional): restrict the directory ACL on Windows via `icacls` spawned with an explicit argument array (no PowerShell / shell interpolation, per CLAUDE.md), with a test that verifies the resulting ACL.
