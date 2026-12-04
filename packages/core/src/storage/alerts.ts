import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getTacitiaHomeDir } from "./config.js";

/**
 * Mirror Alerts preferences + runtime bookkeeping.
 * Stored in ~/.tacitia/alerts.json, deliberately separate from config.json (which holds API keys).
 */

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24h)");

export const AlertCadenceSchema = z.enum(["morning", "evening", "both", "instant", "off"]);
export const AlertStyleSchema = z.enum(["whisper", "preview"]);
export const AlertSizeSchema = z.enum(["compact", "standard", "expanded"]);

export const AlertSettingsSchema = z.object({
  cadence: AlertCadenceSchema.default("morning"),
  morningTime: HHMM.default("09:00"),
  eveningTime: HHMM.default("17:30"),
  quietStart: HHMM.default("22:00"),
  quietEnd: HHMM.default("08:00"),
  style: AlertStyleSchema.default("whisper"),
  size: AlertSizeSchema.default("standard"),
});

export const AlertRuntimeSchema = z.object({
  /** Last anchor slot that fired, e.g. "2026-12-04:morning". Prevents repeat fires and burst replays. */
  lastFiredSlot: z.string().optional(),
  lastFiredAt: z.string().optional(),
  snoozeUntil: z.string().optional(),
  /** Last known usable screen area reported by the Mini-Mirror window, used to place it bottom-right. */
  screen: z
    .object({
      availLeft: z.number(),
      availTop: z.number(),
      availWidth: z.number(),
      availHeight: z.number(),
    })
    .optional(),
});

// Zod 4: `.default()` short-circuits and returns its value WITHOUT parsing it, so `.default({})`
// would yield an empty settings object instead of the calm `morning` + `whisper` defaults.
// `.prefault({})` parses the fallback through the inner schema (Zod 3 `.default()` semantics).
export const AlertsFileSchema = z.object({
  settings: AlertSettingsSchema.prefault({}),
  runtime: AlertRuntimeSchema.prefault({}),
});

export type AlertSettings = z.infer<typeof AlertSettingsSchema>;
export type AlertRuntime = z.infer<typeof AlertRuntimeSchema>;
export type AlertsFile = z.infer<typeof AlertsFileSchema>;

export const ALERT_WINDOW_SIZES: Record<AlertSettings["size"], { width: number; height: number }> = {
  compact: { width: 380, height: 520 },
  standard: { width: 440, height: 640 },
  expanded: { width: 560, height: 760 },
};

export const WHISPER_WINDOW_SIZE = { width: 360, height: 170 };

export function getDefaultAlertsPath(): string {
  return process.env.TACITIA_ALERTS_PATH || path.join(getTacitiaHomeDir(), "alerts.json");
}

export function loadAlertsFile(alertsPath: string = getDefaultAlertsPath()): AlertsFile {
  if (!fs.existsSync(alertsPath)) return AlertsFileSchema.parse({});
  try {
    return AlertsFileSchema.parse(JSON.parse(fs.readFileSync(alertsPath, "utf-8")));
  } catch {
    return AlertsFileSchema.parse({});
  }
}

function writeAlertsFile(next: AlertsFile, alertsPath: string): AlertsFile {
  const validated = AlertsFileSchema.parse(next);
  const dir = path.dirname(alertsPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${alertsPath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(validated, null, 2), { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(tmp, alertsPath);
  return validated;
}

export function saveAlertSettings(
  patch: Partial<AlertSettings>,
  alertsPath: string = getDefaultAlertsPath()
): AlertSettings {
  const current = loadAlertsFile(alertsPath);
  const settings = AlertSettingsSchema.parse({ ...current.settings, ...patch });
  return writeAlertsFile({ ...current, settings }, alertsPath).settings;
}

export function updateAlertRuntime(
  patch: Partial<AlertRuntime>,
  alertsPath: string = getDefaultAlertsPath()
): AlertRuntime {
  const current = loadAlertsFile(alertsPath);
  const runtime = AlertRuntimeSchema.parse({ ...current.runtime, ...patch });
  return writeAlertsFile({ ...current, runtime }, alertsPath).runtime;
}
