import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

export const LocalProviderConfigSchema = z.object({
  preferredProvider: z.enum(["anthropic", "openai", "gemini"]).optional(),
  anthropicApiKey: z.string().optional(),
  openaiApiKey: z.string().optional(),
  geminiApiKey: z.string().optional(),
  anthropicBaseUrl: z.string().optional(),
  openaiBaseUrl: z.string().optional(),
  geminiBaseUrl: z.string().optional(),
  /** Least-privilege token scoped exclusively to Local Chrome Bridge ingest/status endpoints. */
  bridgeToken: z.string().optional(),
});

export type LocalProviderConfig = z.infer<typeof LocalProviderConfigSchema>;

/**
 * Provider settings that `POST /api/settings/provider` is allowed to change.
 * `bridgeToken` is deliberately NOT in this list (C10): the bridge token can
 * only be created/rotated via `rotateBridgeToken()` / the dedicated bridge
 * endpoint, never by mass-assigning a provider-settings patch.
 */
export const PROVIDER_SETTINGS_FIELDS = [
  "preferredProvider",
  "anthropicApiKey",
  "openaiApiKey",
  "geminiApiKey",
  "anthropicBaseUrl",
  "openaiBaseUrl",
  "geminiBaseUrl",
] as const;
export type ProviderSettingsField = (typeof PROVIDER_SETTINGS_FIELDS)[number];

/**
 * Validate a custom LLM provider base URL (C4).
 *
 * Accepts `https:` anywhere (the normal case for hosted gateways) and
 * `http:` only for loopback hosts, so a local Ollama / LiteLLM gateway on
 * the same machine keeps working. Rejects anything else — in particular a
 * remote `http://` host, which would send the provider API key and the full
 * transcript in cleartext to an arbitrary server — as well as unparseable
 * URLs and URLs carrying embedded credentials.
 *
 * Throws an Error with a human-readable message; callers at the API boundary
 * surface it as a 400.
 */
export function validateProviderBaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid provider base URL: ${url}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("Provider base URL must not contain embedded credentials.");
  }
  if (parsed.protocol === "https:") return;
  if (parsed.protocol === "http:") {
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") {
      return;
    }
    throw new Error(
      "Provider base URL must use https, except http://localhost (or 127.0.0.1 / ::1) for a local gateway."
    );
  }
  throw new Error("Provider base URL must use https, except http://localhost for a local gateway.");
}

export function isValidProviderBaseUrl(url: string): boolean {
  try {
    validateProviderBaseUrl(url);
    return true;
  } catch {
    return false;
  }
}

export function getTacitiaHomeDir(): string {
  return process.env.TACITIA_HOME || path.join(os.homedir(), ".tacitia");
}

export function getDefaultTacitiaStorePath(): string {
  return process.env.TACITIA_STORE_PATH || path.join(getTacitiaHomeDir(), "state.json");
}

export function getDefaultTacitiaConfigPath(): string {
  return process.env.TACITIA_CONFIG_PATH || path.join(getTacitiaHomeDir(), "config.json");
}

export function loadLocalProviderConfig(
  configPath: string = getDefaultTacitiaConfigPath()
): LocalProviderConfig {
  if (!fs.existsSync(configPath)) return {};
  try {
    const raw = fs.readFileSync(configPath, "utf-8");
    return LocalProviderConfigSchema.parse(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveLocalProviderConfig(
  patch: Partial<LocalProviderConfig>,
  configPath: string = getDefaultTacitiaConfigPath(),
  options: { allowBridgeToken?: boolean } = {}
): LocalProviderConfig {
  // C10: bridgeToken must never be set through a generic provider patch.
  // Only the dedicated rotation path (rotateBridgeToken) may set it.
  if (!options.allowBridgeToken && "bridgeToken" in patch && patch.bridgeToken !== undefined) {
    throw new Error("bridgeToken cannot be set via provider settings. Use the bridge token rotation endpoint instead.");
  }

  const current = loadLocalProviderConfig(configPath);
  const next: LocalProviderConfig = { ...current };

  for (const [k, v] of Object.entries(patch) as Array<[keyof LocalProviderConfig, string | undefined]>) {
    if (v === undefined) continue;
    const trimmed = v.trim();
    if (!trimmed) {
      delete next[k];
    } else {
      (next as Record<string, string>)[k] = trimmed;
    }
  }

  // C4: validate any custom provider base URL before it is persisted.
  for (const field of ["anthropicBaseUrl", "openaiBaseUrl", "geminiBaseUrl"] as const) {
    if (next[field]) validateProviderBaseUrl(next[field]);
  }

  const validated = LocalProviderConfigSchema.parse(next);
  const dir = path.dirname(configPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmp = `${configPath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(validated, null, 2), { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(tmp, configPath);
  try {
    fs.chmodSync(configPath, 0o600);
  } catch {
    // Windows chmod no-op
  }
  return validated;
}

export function getOrCreateBridgeToken(
  configPath: string = getDefaultTacitiaConfigPath()
): string {
  const current = loadLocalProviderConfig(configPath);
  if (current.bridgeToken && current.bridgeToken.length >= 16) {
    return current.bridgeToken;
  }
  return rotateBridgeToken(configPath);
}

export function rotateBridgeToken(
  configPath: string = getDefaultTacitiaConfigPath()
): string {
  const token = `tac_bridge_${crypto.randomBytes(18).toString("hex")}`;
  saveLocalProviderConfig({ bridgeToken: token }, configPath, { allowBridgeToken: true });
  return token;
}

/**
 * Merges process.env with local ~/.tacitia/config.json (env vars take precedence).
 */
export function resolveEffectiveProviderEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  configPath: string = getDefaultTacitiaConfigPath()
): NodeJS.ProcessEnv {
  const cfg = loadLocalProviderConfig(configPath);
  return {
    ...baseEnv,
    TACITIA_PROVIDER: baseEnv.TACITIA_PROVIDER || cfg.preferredProvider,
    ANTHROPIC_API_KEY: baseEnv.ANTHROPIC_API_KEY || cfg.anthropicApiKey,
    OPENAI_API_KEY: baseEnv.OPENAI_API_KEY || cfg.openaiApiKey,
    GEMINI_API_KEY: baseEnv.GEMINI_API_KEY || cfg.geminiApiKey,
    TACITIA_ANTHROPIC_BASE_URL: baseEnv.TACITIA_ANTHROPIC_BASE_URL || cfg.anthropicBaseUrl,
    TACITIA_OPENAI_BASE_URL: baseEnv.TACITIA_OPENAI_BASE_URL || cfg.openaiBaseUrl,
    TACITIA_GEMINI_BASE_URL: baseEnv.TACITIA_GEMINI_BASE_URL || cfg.geminiBaseUrl,
  };
}
