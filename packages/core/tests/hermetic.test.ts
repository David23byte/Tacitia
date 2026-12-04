import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  getDefaultAlertsPath,
  getDefaultClaudeProjectsDir,
  getDefaultCodexSessionsDir,
  getDefaultTacitiaConfigPath,
  getDefaultTacitiaStorePath,
  resolveEffectiveProviderEnv,
} from "../src/index.js";

/** Guards vitest.setup.ts: the suite must never need keys, paid LLM calls, personal logs, or real state. */
describe("Hermetic test sandbox", () => {
  const tmpRoot = path.resolve(os.tmpdir());
  const inSandbox = (p: string) => path.resolve(p).startsWith(tmpRoot);

  it("redirects every default local path into a temporary sandbox home", () => {
    expect(inSandbox(os.homedir())).toBe(true);
    for (const p of [
      getDefaultTacitiaStorePath(),
      getDefaultTacitiaConfigPath(),
      getDefaultAlertsPath(),
      getDefaultClaudeProjectsDir(),
      getDefaultCodexSessionsDir(),
    ]) {
      expect(inSandbox(p)).toBe(true);
    }
  });

  it("exposes no LLM provider keys, even if the developer shell exports them", () => {
    const env = resolveEffectiveProviderEnv(process.env);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.TACITIA_PROVIDER).toBeUndefined();
  });

  it("blocks outbound network calls so no real provider can be reached", async () => {
    await expect(fetch("https://api.anthropic.com/v1/messages")).rejects.toThrow(/Hermetic test sandbox/);
    await expect(fetch(new URL("https://generativelanguage.googleapis.com/"))).rejects.toThrow(
      /Hermetic test sandbox/
    );
  });
});
