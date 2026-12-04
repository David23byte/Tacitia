# Tacitia

> **Language is leverage. Tacitia teaches people how to use it.**

Tacitia is a local-first **Causal Mirror** and **Morning / End-of-Day learning layer** for AI development. Instead of grading prompt syntax on every message, Tacitia reads your real AI coding transcripts, stays silent on smooth flow (~70%+ of sessions), and surfaces the exact causal chain where your framing or missing mental model caused the AI to loop, guess, or reward-hack—paired with a 20-second active-recall rep, voluntary **Pinning**, and behavioral **Evidence of Improvement**.

Read the full product thesis and 110-transcript empirical study summary in [THESIS.md](./THESIS.md).

---

## Quick Start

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

## Local Companion Daemon (V1.2b) & Chrome Bridge (V1.2c)

Run Tacitia as a single-process quiet local companion (`127.0.0.1:4319`) that serves the compiled UI, watches `~/.claude/projects` and `~/.codex/sessions` in the background, and fires a native OS notification **strictly when `newCatches > 0`**:

```bash
# Single-process companion mode (builds UI + API and starts quiet background watcher)
npm run companion

# Preview or install login autostart (macOS launchd .plist / Linux systemd --user)
npm run tacitia -- autostart
npm run tacitia -- autostart --install

# Print or rotate your least-privilege Local Chrome Bridge pairing token
npm run tacitia -- bridge-token
npm run tacitia -- bridge-token --rotate
```

### 1-Click Browser Capture (Claude.ai, ChatGPT, Replit)

Load [`apps/extension/`](./apps/extension/README.md) as an unpacked Manifest V3 Chrome/Arc/Brave extension:
- Uses `activeTab` + `scripting` strictly on click (zero background scraping, zero cloud relay).
- Redacts API keys, JWTs, cookies, and private keys **inside Chrome** before sending to `127.0.0.1:4319`.
- Authenticates with a least-privilege `X-Tacitia-Bridge-Token` scoped strictly to `GET /api/companion/status` and `POST /api/ingest/upload` (`403` on `/api/state` and `/api/settings/*`).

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

---

## Architecture

- **`packages/core`** — Zero-UI TypeScript engine: deterministic transcript & `EditEvent[]` parsers (Claude Code `.jsonl`, Codex CLI `.jsonl`, labeled Markdown, `conversations.json`, `TCA-002`, plus single-pass raw text), local secret redactor, empirical Restraint Gate, canonical 24-slug concept taxonomy, single-source flat Zod-to-provider schema compiler (Anthropic `tool_choice`, OpenAI `json_schema`, Gemini `responseSchema` + HTTP `429` backoff), mutex-serialized atomic JSON store with 7-day diff TTL / 14-day excerpt TTL / corrupt-state quarantine, quiet Companion scan loop + OS autostart generators, and CLI.
- **`apps/web`** — Single-process Companion + CSP & loopback-secured Express API (`X-Tacitia-Token` + least-privilege `X-Tacitia-Bridge-Token` + strict CORS allowlist + isolated Demo Replay vs. Personal state) and calm 2-tab (`Mirror | Field Guide`) Editorial + Terminal React UI with unspoiled file-touch prediction strips, verbatim `annotated_diff` reveals, and copyable `CLAUDE.md` guardrails.
- **`apps/extension`** — Zero-cloud Manifest V3 Local Chrome Bridge for 1-click secret-redacted capture from `Claude.ai`, `ChatGPT`, and `Replit`.

