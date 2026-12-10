# Tacitia

> **Language is leverage. Tacitia teaches people how to use it.**

Tacitia is a local-first **Causal Mirror** and **Morning / End-of-Day learning layer** for AI development. Instead of grading prompt syntax on every message, Tacitia reads your real AI coding transcripts, stays silent on smooth flow (~70%+ of sessions), and surfaces the exact causal chain where your framing or missing mental model caused the AI to loop, guess, or reward-hack—paired with a 20-second active-recall rep, voluntary **Pinning**, and behavioral **Evidence of Improvement**.

Read the full product thesis and 110-transcript empirical study summary in [THESIS.md](./THESIS.md).

---

## Quick Start

**Requirements:** Node.js `22.12+` (Node 22 LTS or 24 LTS recommended; also `>=26`), as declared in `package.json` `engines`.

```bash
npm install
npm run dev
```

This starts:
- Local API server on `http://127.0.0.1:4319`
- Editorial Morning Mirror web app on `http://localhost:5173`

Out of the box, Tacitia opens in an isolated **Demo Replay** workspace with calibrated real-world examples so you can explore the Predict-Then-Reveal loop immediately with zero API key—without touching your personal history. Switch to **My Logs** to analyze your own transcripts.

---

## Live LLM Configuration (In-App or Env)

All transcript parsing, local secret redaction (API keys, JWTs, Slack/Stripe tokens, Bearer & Cookie headers, private keys, DB passwords), and the **Restraint Gate** run 100% locally. When no API key is set, Tacitia runs the local Restraint Gate honestly and skips synthetic coaching catches.

To enable live frontier-model causal analysis on sessions that pass the Restraint Gate, either enter a key in **Ingest & Settings → Analysis Provider** (saved locally to `~/.tacitia/config.json` with `0600` permissions; Gemini offers a free tier at `aistudio.google.com`), or export any provider key in your shell:

```bash
export GEMINI_API_KEY="AIza..."
# or
export ANTHROPIC_API_KEY="sk-ant-..."
# or
export OPENAI_API_KEY="sk-..."
```

Optional overrides:
- `TACITIA_PROVIDER` (`anthropic` | `openai` | `gemini`)
- `TACITIA_ANTHROPIC_MODEL`, `TACITIA_OPENAI_MODEL`, `TACITIA_GEMINI_MODEL`
- `TACITIA_ANTHROPIC_BASE_URL`, `TACITIA_OPENAI_BASE_URL`, `TACITIA_GEMINI_BASE_URL` (for enterprise gateways or local Ollama/LiteLLM endpoints)
- `TACITIA_STORE_PATH` (default: `~/.tacitia/state.json`), `TACITIA_CONFIG_PATH` (default: `~/.tacitia/config.json`)
- `TACITIA_ALLOWED_ORIGINS` (comma-separated CORS allowlist override for the local API)

---

## Local Companion Daemon (V1.2b) & Bottom-Right Mini-Mirror

Run Tacitia as a single-process quiet local companion (`127.0.0.1:4319`) that serves the compiled UI, watches `~/.claude/projects` and `~/.codex/sessions` in the background, and opens a compact bottom-right **Mini-Mirror** popup (`/mini`) only when unread catches exist and your scheduled **Mirror Alerts** window arrives:

```bash
# Single-process companion mode (builds UI + API and starts quiet background watcher)
npm run companion

# Test the bottom-right Mini-Mirror popup right now (companion must be running)
npm run tacitia -- test-alert

# Preview or install login autostart (Windows Startup .cmd / macOS launchd .plist / Linux systemd --user)
npm run tacitia -- autostart
npm run tacitia -- autostart --install

# Print or rotate your least-privilege Local Chrome Bridge pairing token
npm run tacitia -- bridge-token
npm run tacitia -- bridge-token --rotate
```

Customize **When to nudge me** (`Morning`, `End of day`, `Morning & End of day`, `As catches arrive`, `Off`), **Alert style** (`Whisper` private default vs `Preview`), and **Popup size** (`Compact`, `Standard`, `Expanded`) under **Add & Settings → Mirror Alerts**.

### 1-Click Browser Capture (Claude.ai, ChatGPT, Replit)

Load [`apps/extension/`](./apps/extension/README.md) as an unpacked Manifest V3 Chrome/Arc/Brave extension:
- Uses `activeTab` + `scripting` strictly on click (zero background scraping, zero cloud relay).
- Redacts API keys, JWTs, cookies, and private keys **inside Chrome** before sending to `127.0.0.1:4319`.
- Authenticates with a least-privilege `X-Tacitia-Bridge-Token` scoped strictly to `GET /api/companion/status` and `POST /api/ingest/upload` (`403` on `/api/state`, `/api/settings/*`, and `/api/alerts/*`).

---

## Local CLI & Verification

```bash
# Quiet morning trigger: scans ~/.claude/projects & ~/.codex/sessions (prints strictly when catches > 0)
npm run tacitia -- morning

# Verbose local scan across Claude Code & Codex (read-only, watermark-deduplicated)
npm run tacitia -- scan 15

# Ingest any .md, .txt, .jsonl, or .json transcript
npm run tacitia -- ingest /path/to/transcript.md

# Run the automated test suite (Vitest)
npm test

# Build core engine and web app
npm run build
```

### Verification & Continuous Integration

Run the same sequence locally that CI runs on every pull request and push to `main`:

```bash
npm ci                    # exact install from package-lock.json
npm run typecheck         # core, web UI, web server, and tests (emits core .d.ts used by the web app)
npm run build             # production build: core engine + web UI + companion server
npm test                  # Vitest suite (hermetic, see below)
npm audit --omit=dev      # production dependency security audit
```

[GitHub Actions](./.github/workflows/ci.yml) runs `npm ci`, the type-check, build, and tests on **Windows, macOS, and Linux** across the supported Node.js LTS lines **22, 24, and 26**, plus a separate production `npm audit` job. The workflow uses a read-only token, no secrets, and SHA-pinned actions.

The test suite is hermetic by construction ([`vitest.setup.ts`](./vitest.setup.ts)): it needs **no API keys, makes no paid LLM calls, and never reads personal conversation logs or real Tacitia state**. Before every test file it redirects `HOME`/`USERPROFILE` and all `TACITIA_*` paths to a temporary sandbox, removes provider keys from the environment, and blocks any non-loopback network request. Provider behaviour is exercised with injected mock `fetchImpl` responses.

---

## Architecture & Agent Handoff

- **`packages/core`** — Zero-UI TypeScript engine: deterministic transcript & `EditEvent[]` parsers (Claude Code `.jsonl`, Codex CLI `.jsonl`, labeled Markdown, `conversations.json`, `TCA-002`, plus single-pass raw text), local secret redactor, empirical Restraint Gate, canonical 24-slug concept taxonomy, single-source flat Zod-to-provider schema compiler (Anthropic `tool_choice`, OpenAI `json_schema`, Gemini `responseSchema` + HTTP `429` backoff), mutex-serialized atomic JSON store (`7d` diff / `14d` excerpt TTL + corrupt-state quarantine), isolated `~/.tacitia/alerts.json` scheduler, Mini-Mirror app-window launcher, OS autostart generators (Windows/macOS/Linux), and CLI.
- **`apps/web`** — Single-process Companion + CSP & loopback-secured Express API (`X-Tacitia-Token` + least-privilege `X-Tacitia-Bridge-Token`), calm 2-tab (`Mirror | Field Guide`) Editorial + Terminal React UI, and the compact bottom-right **`/mini`** interactive Mini-Mirror route. Note: the per-boot loopback token is a same-machine convenience, not a security boundary against other local software — any process running as the same user can already read `~/.tacitia/config.json` directly. Its job is only to keep cross-site web pages from obtaining it, so `/api/bootstrap` requires an allowlisted `Origin` or a same-origin browser request.
- **`apps/extension`** — Zero-cloud Manifest V3 Local Chrome Bridge for 1-click secret-redacted capture from `Claude.ai`, `ChatGPT`, and `Replit`.
- **Working in T3 Code / Claude Code / Codex?** Start with [`CLAUDE.md`](./CLAUDE.md) (engineering & product guardrails) and [`HANDOFF.md`](./HANDOFF.md) (roadmap & current state).


