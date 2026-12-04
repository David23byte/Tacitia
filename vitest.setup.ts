/**
 * Hermetic test sandbox (runs before every test file, locally and in CI).
 *
 * Guarantees the suite never needs or touches:
 * - real API keys or paid LLM calls (provider env vars are removed and any non-loopback
 *   fetch fails loudly; tests must inject a mock `fetchImpl`),
 * - personal conversation data (`~/.claude/projects`, `~/.codex/sessions`),
 * - real local Tacitia state (`~/.tacitia/state.json`, `config.json`, `alerts.json`).
 *
 * Test-only: product code is unchanged and still resolves its normal defaults at runtime.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

const sandboxHome = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-test-home-"));

// os.homedir() reads HOME (POSIX) / USERPROFILE (Windows) on every call, so every
// homedir-based default (~/.tacitia, ~/.claude/projects, ~/.codex/sessions) lands in the sandbox.
process.env.HOME = sandboxHome;
process.env.USERPROFILE = sandboxHome;
process.env.APPDATA = path.join(sandboxHome, "AppData", "Roaming");
process.env.TACITIA_HOME = path.join(sandboxHome, ".tacitia");
process.env.TACITIA_STORE_PATH = path.join(sandboxHome, ".tacitia", "state.json");
process.env.TACITIA_CONFIG_PATH = path.join(sandboxHome, ".tacitia", "config.json");
process.env.TACITIA_ALERTS_PATH = path.join(sandboxHome, ".tacitia", "alerts.json");

for (const key of [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "TACITIA_PROVIDER",
  "TACITIA_ANTHROPIC_MODEL",
  "TACITIA_OPENAI_MODEL",
  "TACITIA_GEMINI_MODEL",
  "TACITIA_ANTHROPIC_BASE_URL",
  "TACITIA_OPENAI_BASE_URL",
  "TACITIA_GEMINI_BASE_URL",
]) {
  delete process.env[key];
}

// Only loopback HTTP is allowed (the in-process Express server under test).
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    return Promise.reject(
      new Error(`Hermetic test sandbox blocked outbound fetch to ${url.origin}. Inject a mock fetchImpl instead.`)
    );
  }
  return realFetch(input, init);
}) as typeof fetch;

afterAll(() => {
  fs.rmSync(sandboxHome, { recursive: true, force: true });
});
