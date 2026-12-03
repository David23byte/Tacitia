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

## Local CLI & Verification

```bash
# Scan ~/.claude/projects/**/*.jsonl (read-only, watermark-deduplicated)
npm run tacitia -- scan 10

# Ingest any .md, .txt, .jsonl, or .json transcript
npm run tacitia -- ingest /path/to/transcript.md

# Run the automated test suite (Vitest)
npm test

# Build core engine and web app
npm run build
```

---

## Architecture

- **`packages/core`** — Zero-UI TypeScript engine: deterministic transcript parsers (Claude Code `.jsonl`, labeled Markdown, `conversations.json`, `TCA-002`, plus single-pass raw text), local secret redactor, empirical Restraint Gate, strict-schema LLM Causal Mirror analyzer (Anthropic `tool_choice`, OpenAI `json_schema`, Gemini `responseSchema`), Behavioral Transfer detector, mutex-serialized atomic JSON store with corrupt-state quarantine, and CLI.
- **`apps/web`** — Loopback-secured Express API (`X-Tacitia-Token` + strict CORS allowlist + isolated Demo Replay vs. Personal state) and calm editorial Vite/React Morning Mirror UI with Predict-Then-Reveal reps and in-app provider settings.
