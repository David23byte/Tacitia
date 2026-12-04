import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTacitiaApp } from "../server/index.js";

const MOCK_CATCH = {
  skillCalibration: "novice_builder",
  humanFraming: "Steered visual design with adjectives and persona theater.",
  aiBehavior: "AI oscillated between austere drafts and dark-gold clichés.",
  isAiComplicity: true,
  evidenceExcerpt: "Act like a director of 43 years, do this website or go to jail.",
  conceptSlug: "reference-driven-design-briefs",
  conceptName: "Reference-Driven Design Briefs",
  conceptCategory: "product_and_design_spec",
  conceptSummary: "Use 2 reference screenshots plus explicit negative constraints.",
  microUnit: {
    kind: "contrastive",
    prompt: "Which brief breaks aesthetic oscillation fastest?",
    choices: [
      "Adding a senior creative director persona",
      "Supplying 2 reference screenshots + banned decorative effects",
      "Pasting a generic usability checklist",
    ],
    correctIndex: 1,
    rationale: "References and negative constraints directly narrow visual choices.",
    pinnableRule: "Replace adjectives with 2 reference screenshots + banned effects.",
  },
};

describe("Tacitia Hardened Local API Server (V1.1)", () => {
  let baseUrl = "";
  let token = "";
  let closeServer: () => Promise<void>;
  let tmpDir = "";
  let alertsPath = "";
  let miniLaunchCalls: Array<{
    url: string;
    width: number;
    height: number;
    screen?: { availLeft: number; availTop: number; availWidth: number; availHeight: number };
  }> = [];
  let runAlertCheckFn: (newCatchCount: number, now?: Date) => Promise<{ fire: boolean; reason: string }>;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-api-v11-"));
    alertsPath = path.join(tmpDir, "alerts.json");
    miniLaunchCalls = [];
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
        { status: 200 }
      );

    const { app, authToken, runAlertCheck } = createTacitiaApp({
      storePath: path.join(tmpDir, "state.json"),
      configPath: path.join(tmpDir, "config.json"),
      alertsPath,
      claudeDir: path.join(tmpDir, "claude"),
      codexDir: path.join(tmpDir, "codex"),
      env: {},
      fetchImpl: mockFetch,
      launchMiniWindow: (params) => {
        miniLaunchCalls.push(params);
        return { method: "app_window", browser: "MockEdge" };
      },
    });
    runAlertCheckFn = runAlertCheck;
    token = authToken;
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () => new Promise((resolve) => server.close(() => resolve()));
  });

  afterAll(async () => {
    await closeServer();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("enforces CSP headers, blocks disallowed cross-origin requests, and requires per-boot loopback token", async () => {
    const evilCors = await fetch(`${baseUrl}/api/state`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(evilCors.status).toBe(403);

    const unauth = await fetch(`${baseUrl}/api/state`);
    expect(unauth.status).toBe(401);

    const ok = await fetch(`${baseUrl}/api/state`, {
      headers: { "x-tacitia-token": token },
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");

    const body = (await ok.json()) as {
      personalState: { sessions: unknown[] };
      demoState: { catches: unknown[] };
    };
    expect(body.personalState.sessions).toHaveLength(0);
    expect(body.demoState.catches).toHaveLength(3);
  });

  it("returns 422 guidance on unlabeled paste without key, succeeds after saving key, and supports export-rule + watermarked Codex scan", async () => {
    const unlabeled = "Build a website.\n\nDraft created.\n\nToo basic, act like a director of 43 years or go to jail.";

    const withoutKey = await fetch(`${baseUrl}/api/ingest/upload`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ title: "Raw Paste", content: unlabeled }),
    });
    expect(withoutKey.status).toBe(422);

    // Save OpenAI key via in-app settings endpoint
    const saveRes = await fetch(`${baseUrl}/api/settings/provider`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ preferredProvider: "openai", openaiApiKey: "sk-test-local-key" }),
    });
    expect(saveRes.status).toBe(200);

    // Raw unlabeled paste now succeeds in a single LLM pass
    const withKey = await fetch(`${baseUrl}/api/ingest/upload`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ title: "Raw Paste", content: unlabeled }),
    });
    expect(withKey.status).toBe(200);
    const uploaded = (await withKey.json()) as {
      ingestedCount: number;
      personalState: { catches: Array<{ conceptSlug: string; microUnit: { id: string } }> };
    };
    expect(uploaded.ingestedCount).toBe(1);
    expect(uploaded.personalState.catches[0].conceptSlug).toBe("reference-driven-design-briefs");

    // Mark uncertain reveal ("Not sure — show me") & export rule ("Guarded")
    const muId = uploaded.personalState.catches[0].microUnit.id;
    const uncRes = await fetch(`${baseUrl}/api/micro-units/${encodeURIComponent(muId)}/uncertain`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ scope: "personal" }),
    });
    expect(uncRes.status).toBe(200);

    const expRes = await fetch(`${baseUrl}/api/concepts/reference-driven-design-briefs/export-rule`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ scope: "personal" }),
    });
    expect(expRes.status).toBe(200);
    const expBody = (await expRes.json()) as {
      personalState: { concepts: Array<{ slug: string; scaffoldExported?: boolean; status: string }> };
    };
    const exportedConcept = expBody.personalState.concepts.find(
      (c) => c.slug === "reference-driven-design-briefs"
    );
    expect(exportedConcept?.scaffoldExported).toBe(true);
    expect(exportedConcept?.status).toBe("pinned");

    // Watermarked Codex local scan discovers & scans once, then skips unchanged on repeat
    fs.mkdirSync(path.join(tmpDir, "codex", "2026"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "codex", "2026", "rollout.jsonl"),
      [
        JSON.stringify({ type: "session_meta", payload: { id: "codex-api-1", model: "gpt-5-codex" } }),
        JSON.stringify({
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "Fix the auth test failing on expired tokens." }],
          },
        }),
        JSON.stringify({
          type: "response_item",
          payload: {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Updated auth test." }],
          },
        }),
        JSON.stringify({
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "Still broken, revert that and check auth.ts!" }],
          },
        }),
      ].join("\n")
    );

    const scan1 = await fetch(`${baseUrl}/api/ingest/scan-local`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({}),
    });
    expect(scan1.status).toBe(200);
    const scan1Body = (await scan1.json()) as { scannedCount: number; skippedUnchanged: number };
    expect(scan1Body.scannedCount).toBe(1);
    expect(scan1Body.skippedUnchanged).toBe(0);

    const scan2 = await fetch(`${baseUrl}/api/ingest/scan-local`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({}),
    });
    const scan2Body = (await scan2.json()) as { scannedCount: number; skippedUnchanged: number };
    expect(scan2Body.scannedCount).toBe(0);
    expect(scan2Body.skippedUnchanged).toBe(1);
  });

  it("enforces least-privilege Chrome Bridge auth (V1.2c) and serves Companion status + static UI (V1.2b)", async () => {
    const extOrigin = "chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef";

    // Full UI token retrieves and rotates the bridge pairing token
    const tokenRes = await fetch(`${baseUrl}/api/settings/bridge`, {
      headers: { "x-tacitia-token": token },
    });
    expect(tokenRes.status).toBe(200);
    const { bridgeToken } = (await tokenRes.json()) as { bridgeToken: string };
    expect(bridgeToken.startsWith("tac_bridge_")).toBe(true);

    // Bridge token + chrome-extension origin succeeds on GET /api/companion/status
    const statusRes = await fetch(`${baseUrl}/api/companion/status`, {
      headers: {
        Origin: extOrigin,
        "X-Tacitia-Bridge-Token": bridgeToken,
      },
    });
    expect(statusRes.status).toBe(200);
    expect(statusRes.headers.get("access-control-allow-origin")).toBe(extOrigin);
    const statusBody = (await statusRes.json()) as {
      ok: boolean;
      totalSessions: number;
      providerConfigured: boolean;
    };
    expect(statusBody.ok).toBe(true);
    expect(statusBody.totalSessions).toBeGreaterThanOrEqual(1);
    expect(statusBody.providerConfigured).toBe(true);

    // Bridge token + chrome-extension origin succeeds on POST /api/ingest/upload and strips personalState
    const bridgeUpload = await fetch(`${baseUrl}/api/ingest/upload`, {
      method: "POST",
      headers: {
        Origin: extOrigin,
        "content-type": "application/json",
        "X-Tacitia-Bridge-Token": bridgeToken,
      },
      body: JSON.stringify({
        title: "Claude.ai Capture",
        fileName: "claude_web.txt",
        content:
          "User: Make this landing page look legendary like a director of 43 years.\n\nAssistant: Added dark gold glow.\n\nUser: Still ugly, try again!",
      }),
    });
    expect(bridgeUpload.status).toBe(200);
    const bridgeBody = (await bridgeUpload.json()) as Record<string, unknown>;
    expect(bridgeBody.ingestedCount).toBe(1);
    expect(bridgeBody.personalState).toBeUndefined();

    // Same valid bridge token MUST be rejected with 403 on privileged endpoints (even without Origin)
    const stateAttempt = await fetch(`${baseUrl}/api/state`, {
      headers: { "X-Tacitia-Bridge-Token": bridgeToken },
    });
    expect(stateAttempt.status).toBe(403);

    const providerAttempt = await fetch(`${baseUrl}/api/settings/provider`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Tacitia-Bridge-Token": bridgeToken,
      },
      body: JSON.stringify({ preferredProvider: "anthropic" }),
    });
    expect(providerAttempt.status).toBe(403);

    // Chrome extension origin MUST be blocked by CORS on non-bridge routes
    const extCorsBlocked = await fetch(`${baseUrl}/api/state`, {
      headers: { Origin: extOrigin, "X-Tacitia-Bridge-Token": bridgeToken },
    });
    expect(extCorsBlocked.status).toBe(403);

    // Invalid bridge token returns 401
    const badBridge = await fetch(`${baseUrl}/api/companion/status`, {
      headers: { "X-Tacitia-Bridge-Token": "tac_bridge_wrong_token" },
    });
    expect(badBridge.status).toBe(401);

    // Rotating invalidates the old bridge token immediately
    const rotateRes = await fetch(`${baseUrl}/api/settings/bridge/rotate`, {
      method: "POST",
      headers: { "x-tacitia-token": token },
    });
    expect(rotateRes.status).toBe(200);
    const { bridgeToken: newBridgeToken } = (await rotateRes.json()) as { bridgeToken: string };
    expect(newBridgeToken).not.toBe(bridgeToken);

    const staleAttempt = await fetch(`${baseUrl}/api/companion/status`, {
      headers: { "X-Tacitia-Bridge-Token": bridgeToken },
    });
    expect(staleAttempt.status).toBe(401);
  });

  it("serves compiled SPA static assets when staticDistDir exists (single-process companion mode)", async () => {
    const staticDir = path.join(tmpDir, "static-dist");
    fs.mkdirSync(staticDir, { recursive: true });
    fs.writeFileSync(path.join(staticDir, "index.html"), "<!doctype html><html><body>Tacitia Companion UI</body></html>");

    const { app } = createTacitiaApp({
      storePath: path.join(tmpDir, "static-state.json"),
      configPath: path.join(tmpDir, "static-config.json"),
      staticDistDir: staticDir,
      env: {},
    });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-security-policy")).toContain("https://fonts.googleapis.com");
      const html = await res.text();
      expect(html).toContain("Tacitia Companion UI");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("manages Mirror Alerts settings, screen placement, test alerts, bridge isolation, and scheduler checks (Phase B)", async () => {
    const extOrigin = "chrome-extension://abcdefghijklmnopqrstuvwxyzabcdef";
    const { bridgeToken } = (await (
      await fetch(`${baseUrl}/api/settings/bridge`, { headers: { "x-tacitia-token": token } })
    ).json()) as { bridgeToken: string };

    // Defaults
    const getDefaults = await fetch(`${baseUrl}/api/settings/alerts`, {
      headers: { "x-tacitia-token": token },
    });
    expect(getDefaults.status).toBe(200);
    const defaultsBody = (await getDefaults.json()) as {
      settings: { cadence: string; morningTime: string; style: string; size: string };
    };
    expect(defaultsBody.settings).toMatchObject({
      cadence: "morning",
      morningTime: "09:00",
      style: "whisper",
      size: "standard",
    });

    // Save valid settings & reject invalid HH:MM
    const saveValid = await fetch(`${baseUrl}/api/settings/alerts`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({
        cadence: "both",
        morningTime: "08:45",
        eveningTime: "18:15",
        style: "preview",
        size: "expanded",
      }),
    });
    expect(saveValid.status).toBe(200);
    const savedBody = (await saveValid.json()) as {
      settings: { cadence: string; morningTime: string; style: string; size: string };
    };
    expect(savedBody.settings.size).toBe("expanded");
    expect(savedBody.settings.style).toBe("preview");

    const saveInvalid = await fetch(`${baseUrl}/api/settings/alerts`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ morningTime: "25:99" }),
    });
    expect(saveInvalid.status).toBe(400);

    // Record screen coords & snooze
    const screenRes = await fetch(`${baseUrl}/api/alerts/screen`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 }),
    });
    expect(screenRes.status).toBe(200);

    const snoozeRes = await fetch(`${baseUrl}/api/alerts/snooze`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ minutes: 60 }),
    });
    expect(snoozeRes.status).toBe(200);
    const snoozeBody = (await snoozeRes.json()) as { snoozeUntil: string };
    expect(Date.parse(snoozeBody.snoozeUntil)).toBeGreaterThan(Date.now());

    // Trigger "Send test alert" and inspect mocked Mini-Mirror launch params
    miniLaunchCalls.length = 0;
    const testRes = await fetch(`${baseUrl}/api/alerts/test`, {
      method: "POST",
      headers: { "x-tacitia-token": token },
    });
    expect(testRes.status).toBe(200);
    expect(miniLaunchCalls).toHaveLength(1);
    expect(miniLaunchCalls[0].url).toContain("/mini?");
    expect(miniLaunchCalls[0].url).toContain("size=expanded");
    expect(miniLaunchCalls[0].url).toContain("style=preview");
    expect(miniLaunchCalls[0].screen).toEqual({
      availLeft: 0,
      availTop: 0,
      availWidth: 1920,
      availHeight: 1040,
    });

    // Chrome Bridge token MUST get 403 on alert settings and test endpoints
    const bridgeAlertsGet = await fetch(`${baseUrl}/api/settings/alerts`, {
      headers: { Origin: extOrigin, "X-Tacitia-Bridge-Token": bridgeToken },
    });
    expect(bridgeAlertsGet.status).toBe(403);

    const bridgeAlertsTest = await fetch(`${baseUrl}/api/alerts/test`, {
      method: "POST",
      headers: { Origin: extOrigin, "X-Tacitia-Bridge-Token": bridgeToken },
    });
    expect(bridgeAlertsTest.status).toBe(403);

    // Deterministic scheduler check via runAlertCheckFn (verify silent on 0 unread on isolated instance)
    const isolatedLaunches: string[] = [];
    const mockFetchCatch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
        { status: 200 }
      );
    const isolated = createTacitiaApp({
      storePath: path.join(tmpDir, "sched-state.json"),
      configPath: path.join(tmpDir, "sched-config.json"),
      alertsPath: path.join(tmpDir, "sched-alerts.json"),
      env: { OPENAI_API_KEY: ["sk", "test", "sched", "key"].join("-") },
      fetchImpl: mockFetchCatch,
      launchMiniWindow: (p) => {
        isolatedLaunches.push(p.url);
        return { method: "app_window", browser: "MockEdge" };
      },
    });
    const afterMorning = new Date(2026, 11, 4, 9, 30, 0);
    const emptyCheck = await isolated.runAlertCheck(0, afterMorning);
    expect(emptyCheck.fire).toBe(false);
    expect(emptyCheck.reason).toBe("nothing_unread");
    expect(isolatedLaunches).toHaveLength(0);

    // Ingest 1 real catch into isolated store and run scheduler check twice
    const isoServer = await new Promise<ReturnType<typeof isolated.app.listen>>((resolve) => {
      const s = isolated.app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const isoAddr = isoServer.address() as AddressInfo;
    try {
      const ingestRes = await fetch(`http://127.0.0.1:${isoAddr.port}/api/ingest/upload`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-tacitia-token": isolated.authToken },
        body: JSON.stringify({
          title: "Hero Design Loop",
          content:
            "User: Act like a director of 43 years and build this React website and make it look awesome.\n\nAssistant: Added dark gold gradients.\n\nUser: Still wrong, redo it!",
        }),
      });
      expect(ingestRes.status).toBe(200);
      const ingestBody = (await ingestRes.json()) as {
        results: Array<{ status: string }>;
      };
      expect(ingestBody.results[0].status).toBe("analyzed");

      const firstFire = await isolated.runAlertCheck(1, afterMorning);
      expect(firstFire.fire).toBe(true);
      expect(isolatedLaunches).toHaveLength(1);

      const repeatFire = await isolated.runAlertCheck(1, new Date(2026, 11, 4, 10, 0, 0));
      expect(repeatFire.fire).toBe(false);
      expect(repeatFire.reason).toBe("already_fired_this_slot");
      expect(isolatedLaunches).toHaveLength(1);

      // Keep main test reference used cleanly
      expect(typeof runAlertCheckFn).toBe("function");
    } finally {
      await new Promise<void>((resolve) => isoServer.close(() => resolve()));
    }
  });
});

