import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAlertText,
  buildMiniWindowLaunch,
  decideAlert,
  findAppModeBrowser,
  loadAlertsFile,
  saveAlertSettings,
  updateAlertRuntime,
  type AlertSettings,
} from "../src/index.js";

describe("Tacitia Mirror Alerts Storage, Scheduler & Mini-Mirror Launcher (Phase B)", () => {
  it("loads defaults, persists valid settings and runtime, and rejects invalid HH:MM formats", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-alerts-store-"));
    try {
      const alertsPath = path.join(tmpDir, "alerts.json");

      const initial = loadAlertsFile(alertsPath);
      expect(initial.settings).toEqual({
        cadence: "morning",
        morningTime: "09:00",
        eveningTime: "17:30",
        quietStart: "22:00",
        quietEnd: "08:00",
        style: "whisper",
        size: "standard",
      });

      const saved = saveAlertSettings(
        { cadence: "both", morningTime: "08:30", style: "preview", size: "expanded" },
        alertsPath
      );
      expect(saved.cadence).toBe("both");
      expect(saved.morningTime).toBe("08:30");
      expect(saved.eveningTime).toBe("17:30");
      expect(saved.style).toBe("preview");
      expect(saved.size).toBe("expanded");

      const rt = updateAlertRuntime(
        {
          lastFiredSlot: "2026-12-04:morning",
          screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 },
        },
        alertsPath
      );
      expect(rt.lastFiredSlot).toBe("2026-12-04:morning");
      expect(loadAlertsFile(alertsPath).settings.size).toBe("expanded");

      expect(() => saveAlertSettings({ morningTime: "25:99" }, alertsPath)).toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces anchor cadence, single catch-up after sleep, snooze, cooldown, and quiet hours", () => {
    const baseSettings: AlertSettings = {
      cadence: "morning",
      morningTime: "09:00",
      eveningTime: "17:30",
      quietStart: "22:00",
      quietEnd: "08:00",
      style: "whisper",
      size: "standard",
    };

    const morningBefore = new Date(2026, 11, 4, 8, 45, 0);
    const morningAfter = new Date(2026, 11, 4, 11, 15, 0);
    const eveningAfter = new Date(2026, 11, 4, 18, 0, 0);

    // Off & zero unread stay silent
    expect(
      decideAlert({
        settings: { ...baseSettings, cadence: "off" },
        runtime: {},
        unreadCount: 2,
        newCatchCount: 1,
        now: morningAfter,
      })
    ).toEqual({ fire: false, reason: "alerts_off" });

    expect(
      decideAlert({
        settings: baseSettings,
        runtime: {},
        unreadCount: 0,
        newCatchCount: 0,
        now: morningAfter,
      })
    ).toEqual({ fire: false, reason: "nothing_unread" });

    // Snoozed stays silent
    expect(
      decideAlert({
        settings: baseSettings,
        runtime: { snoozeUntil: new Date(morningAfter.getTime() + 30 * 60_000).toISOString() },
        unreadCount: 1,
        newCatchCount: 0,
        now: morningAfter,
      })
    ).toEqual({ fire: false, reason: "snoozed" });

    // Before morning anchor stays silent
    expect(
      decideAlert({
        settings: baseSettings,
        runtime: {},
        unreadCount: 1,
        newCatchCount: 0,
        now: morningBefore,
      })
    ).toEqual({ fire: false, reason: "before_first_anchor" });

    // Waking after 09:00 fires ONCE as morning catch-up, then skips repeats in the same slot
    const first = decideAlert({
      settings: baseSettings,
      runtime: {},
      unreadCount: 2,
      newCatchCount: 0,
      now: morningAfter,
    });
    expect(first).toEqual({ fire: true, slotKey: "2026-12-04:morning", reason: "anchor_morning" });

    const repeat = decideAlert({
      settings: baseSettings,
      runtime: { lastFiredSlot: first.slotKey },
      unreadCount: 2,
      newCatchCount: 1,
      now: new Date(2026, 11, 4, 12, 0, 0),
    });
    expect(repeat).toEqual({ fire: false, reason: "already_fired_this_slot" });

    // "both" mode fires evening slot after morning already fired
    const eveningFire = decideAlert({
      settings: { ...baseSettings, cadence: "both" },
      runtime: { lastFiredSlot: "2026-12-04:morning" },
      unreadCount: 1,
      newCatchCount: 0,
      now: eveningAfter,
    });
    expect(eveningFire).toEqual({
      fire: true,
      slotKey: "2026-12-04:evening",
      reason: "anchor_evening",
    });

    // "instant" mode: needs newCatchCount > 0, respects midnight-wrapping quiet hours & 30m cooldown
    const instantSettings: AlertSettings = { ...baseSettings, cadence: "instant" };
    const nightLate = new Date(2026, 11, 4, 23, 30, 0);
    const earlyMorning = new Date(2026, 11, 4, 6, 30, 0);
    const daytime = new Date(2026, 11, 4, 14, 0, 0);

    expect(
      decideAlert({
        settings: instantSettings,
        runtime: {},
        unreadCount: 1,
        newCatchCount: 0,
        now: daytime,
      })
    ).toEqual({ fire: false, reason: "no_new_catches" });

    expect(
      decideAlert({
        settings: instantSettings,
        runtime: {},
        unreadCount: 1,
        newCatchCount: 1,
        now: nightLate,
      })
    ).toEqual({ fire: false, reason: "quiet_hours" });

    expect(
      decideAlert({
        settings: instantSettings,
        runtime: {},
        unreadCount: 1,
        newCatchCount: 1,
        now: earlyMorning,
      })
    ).toEqual({ fire: false, reason: "quiet_hours" });

    expect(
      decideAlert({
        settings: instantSettings,
        runtime: { lastFiredAt: new Date(daytime.getTime() - 10 * 60_000).toISOString() },
        unreadCount: 1,
        newCatchCount: 1,
        now: daytime,
      })
    ).toEqual({ fire: false, reason: "cooldown" });

    const instantOk = decideAlert({
      settings: instantSettings,
      runtime: { lastFiredAt: new Date(daytime.getTime() - 35 * 60_000).toISOString() },
      unreadCount: 1,
      newCatchCount: 1,
      now: daytime,
    });
    expect(instantOk.fire).toBe(true);
    expect(instantOk.reason).toBe("new_catch");
  });

  it("formats Whisper text without repo/symptom leaks and truncates Preview cleanly", () => {
    const whisper = buildAlertText({
      style: "whisper",
      unreadCount: 2,
      firstSymptom: "Edited secret-client-repo/auth.test.ts after 'just make it green'",
    });
    expect(whisper.title).toBe("Tacitia");
    expect(whisper.body).toBe("2 new catches ready. About 20 seconds.");
    expect(whisper.body).not.toContain("secret-client-repo");

    const previewLong = buildAlertText({
      style: "preview",
      unreadCount: 1,
      firstSymptom: "A".repeat(140),
    });
    expect(previewLong.title).toBe("Tacitia · 1 new catch ready");
    expect(previewLong.body.length).toBe(110);
    expect(previewLong.body.endsWith("...")).toBe(true);
  });

  it("locates Edge on Windows and computes bottom-right --app window launch args", () => {
    const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const found = findAppModeBrowser({
      platform: "win32",
      env: {
        "ProgramFiles(x86)": "C:\\Program Files (x86)",
        ProgramFiles: "C:\\Program Files",
      },
      exists: (p) => p === edgePath,
    });
    expect(found).toEqual({ name: "Microsoft Edge", path: edgePath });

    const plan = buildMiniWindowLaunch({
      browserPath: edgePath,
      browserName: "Microsoft Edge",
      url: "http://127.0.0.1:4319/mini?size=standard",
      width: 360,
      height: 170,
      profileDir: "C:\\Users\\dev\\.tacitia\\mini-window-profile",
      screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 },
    });
    expect(plan.command).toBe(edgePath);
    expect(plan.args).toContain("--app=http://127.0.0.1:4319/mini?size=standard");
    expect(plan.args).toContain("--window-size=360,170");
    expect(plan.args).toContain("--user-data-dir=C:\\Users\\dev\\.tacitia\\mini-window-profile");
    expect(plan.args).toContain("--window-position=1548,858");
  });
});
