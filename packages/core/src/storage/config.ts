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
  configPath: string = getDefaultTacitiaConfigPath()
): LocalProviderConfig {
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
  saveLocalProviderConfig({ bridgeToken: token }, configPath);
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
