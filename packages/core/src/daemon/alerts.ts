import type { AlertRuntime, AlertSettings } from "../storage/alerts.js";

export interface AlertDecision {
  fire: boolean;
  /** Slot key to persist when firing (e.g. "2026-12-04:morning" or "instant:<iso>"). */
  slotKey?: string;
  reason: string;
}

const INSTANT_COOLDOWN_MS = 30 * 60 * 1000;

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function localDateKey(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isWithinQuietHours(settings: AlertSettings, now: Date): boolean {
  const cur = now.getHours() * 60 + now.getMinutes();
  const start = toMinutes(settings.quietStart);
  const end = toMinutes(settings.quietEnd);
  if (start === end) return false;
  // Window may wrap past midnight (e.g. 22:00 -> 08:00)
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
}

/**
 * Pure scheduling decision, evaluated on every companion tick (~60s).
 *
 * - Never fires when there is nothing unread (Restraint: silent on smooth days).
 * - Anchor modes fire at most once per anchor per day. If the computer was asleep at 09:00,
 *   the first tick after waking fires ONE catch-up alert (never a burst), until the next anchor.
 * - "instant" fires only for new catches, with a 30-minute cooldown and quiet hours.
 */
export function decideAlert(params: {
  settings: AlertSettings;
  runtime: AlertRuntime;
  unreadCount: number;
  newCatchCount: number;
  now?: Date;
}): AlertDecision {
  const { settings, runtime, unreadCount, newCatchCount } = params;
  const now = params.now ?? new Date();

  if (settings.cadence === "off") return { fire: false, reason: "alerts_off" };
  if (unreadCount <= 0) return { fire: false, reason: "nothing_unread" };
  if (runtime.snoozeUntil && Date.parse(runtime.snoozeUntil) > now.getTime()) {
    return { fire: false, reason: "snoozed" };
  }

  if (settings.cadence === "instant") {
    if (newCatchCount <= 0) return { fire: false, reason: "no_new_catches" };
    if (isWithinQuietHours(settings, now)) return { fire: false, reason: "quiet_hours" };
    if (runtime.lastFiredAt && now.getTime() - Date.parse(runtime.lastFiredAt) < INSTANT_COOLDOWN_MS) {
      return { fire: false, reason: "cooldown" };
    }
    return { fire: true, slotKey: `instant:${now.toISOString()}`, reason: "new_catch" };
  }

  const anchors: Array<{ name: "morning" | "evening"; minutes: number }> = [];
  if (settings.cadence === "morning" || settings.cadence === "both") {
    anchors.push({ name: "morning", minutes: toMinutes(settings.morningTime) });
  }
  if (settings.cadence === "evening" || settings.cadence === "both") {
    anchors.push({ name: "evening", minutes: toMinutes(settings.eveningTime) });
  }
  anchors.sort((a, b) => a.minutes - b.minutes);

  // The most recent anchor today that has already passed is the one that is "due"
  const cur = now.getHours() * 60 + now.getMinutes();
  const due = [...anchors].reverse().find((a) => cur >= a.minutes);
  if (!due) return { fire: false, reason: "before_first_anchor" };

  const slotKey = `${localDateKey(now)}:${due.name}`;
  if (runtime.lastFiredSlot === slotKey) return { fire: false, reason: "already_fired_this_slot" };
  return { fire: true, slotKey, reason: `anchor_${due.name}` };
}

/**
 * Notification text. Whisper never includes session titles or concept names
 * (safe on screen-shares, and it doesn't spoil the prediction).
 */
export function buildAlertText(params: {
  style: AlertSettings["style"];
  unreadCount: number;
  firstSymptom?: string;
}): { title: string; body: string } {
  const countLine =
    params.unreadCount === 1 ? "1 new catch ready" : `${params.unreadCount} new catches ready`;
  if (params.style === "preview" && params.firstSymptom) {
    const symptom = params.firstSymptom.replace(/\s+/g, " ").trim();
    return {
      title: `Tacitia · ${countLine}`,
      body: symptom.length > 110 ? `${symptom.slice(0, 107)}...` : symptom,
    };
  }
  return { title: "Tacitia", body: `${countLine}. About 20 seconds.` };
}
