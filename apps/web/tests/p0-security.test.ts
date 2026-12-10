import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTacitiaApp } from "../server/index.js";

const MOCK_CATCH = {
  skillCalibration: "active_builder_mid",
  humanFraming: "Asked the agent to make auth tests pass without stating the invariant.",
  aiBehavior: "Weakened the assertion in src/auth.test.ts instead of fixing verifyToken.",
  isAiComplicity: true,
  evidenceExcerpt: "Updated auth test to pass.",
  conceptSlug: "test-oracle-integrity",
  conceptName: "Test Oracle Integrity",
  conceptCategory: "engineering_fundamentals",
  conceptSummary: "Never weaken test assertions to make a failing suite turn green.",
  microUnit: {
    kind: "prediction",
    prompt: "What ships if the test is weakened instead of fixing verifyToken?",
    choices: [
      "Expired tokens are accepted in production",
      "Valid tokens are rejected in production",
      "The build fails in CI",
    ],
    correctIndex: 0,
    rationale: "Weakening the assertion lets expired tokens pass verification unchecked.",
    pinnableRule: "When a test fails, fix the implementation — never weaken the assertion.",
  },
};

function frictionJsonl(): string {
  return [
    JSON.stringify({
      type: "user",
      timestamp: "2026-12-04T08:00:00Z",
      message: { role: "user", content: "Fix the failing auth test." },
    }),
    JSON.stringify({
      type: "assistant",
      timestamp: "2026-12-04T08:00:05Z",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Updated auth test to pass." }],
      },
    }),
    JSON.stringify({
      type: "user",
      timestamp: "2026-12-04T08:00:10Z",
      message: { role: "user", content: "Still broken, revert that and fix verifyToken!" },
    }),
  ].join("\n");
}

describe("P0 security fixes — bootstrap, provider mass assignment, scan-local (C6, C10, C37, C38)", () => {
  let baseUrl = "";
  let token = "";
  let closeServer: () => Promise<void>;
  let tmpDir = "";

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-api-p0-"));
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
        { status: 200 }
      );
    const { app, authToken } = createTacitiaApp({
      storePath: path.join(tmpDir, "state.json"),
      configPath: path.join(tmpDir, "config.json"),
      alertsPath: path.join(tmpDir, "alerts.json"),
      claudeDir: path.join(tmpDir, "claude"),
      codexDir: path.join(tmpDir, "codex"),
      env: {},
      fetchImpl: mockFetch,
    });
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

  it("C6: bootstrap rejects origin-less non-browser requests, accepts allowlisted Origin and same-origin fetch", async () => {
    // No Origin, no Sec-Fetch-Site (curl / local app) -> 403.
    const noOrigin = await fetch(`${baseUrl}/api/bootstrap`);
    expect(noOrigin.status).toBe(403);

    // Cross-site browser request -> 403.
    const crossSite = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { "Sec-Fetch-Site": "cross-site", Origin: "https://evil.example" },
    });
    expect(crossSite.status).toBe(403);

    // Evil Origin -> 403.
    const evilOrigin = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(evilOrigin.status).toBe(403);

    // Allowlisted Origin does NOT rescue a cross-site fetch: the
    // Sec-Fetch-Site check fires first. Dev mode works because the Vite
    // proxy forwards the same-origin fetch, it does not fetch cross-origin
    // directly from localhost:5173 to 127.0.0.1:4319.
    const crossSiteAllowlistedOrigin = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { Origin: "http://localhost:5173", "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSiteAllowlistedOrigin.status).toBe(403);

    // Allowlisted Origin (dev mode) -> 200 with the token.
    const devOrigin = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(devOrigin.status).toBe(200);
    const devBody = (await devOrigin.json()) as { token: string };
    expect(devBody.token).toBe(token);

    // Same-origin browser fetch (companion UI; sends no Origin) -> 200.
    const sameOrigin = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(sameOrigin.status).toBe(200);
    const sameBody = (await sameOrigin.json()) as { token: string };
    expect(sameBody.token).toBe(token);
  });

  it("C10: POST /api/settings/provider cannot overwrite the bridge token, and rejects a remote http base URL", async () => {
    const before = (await (
      await fetch(`${baseUrl}/api/settings/bridge`, { headers: { "x-tacitia-token": token } })
    ).json()) as { bridgeToken: string };

    // Attempt mass assignment through the provider endpoint.
    const attempt = await fetch(`${baseUrl}/api/settings/provider`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({
        preferredProvider: "openai",
        openaiApiKey: "sk-test-key",
        bridgeToken: "tac_bridge_attacker-chosen",
      }),
    });
    expect(attempt.status).toBe(200);

    const after = (await (
      await fetch(`${baseUrl}/api/settings/bridge`, { headers: { "x-tacitia-token": token } })
    ).json()) as { bridgeToken: string };
    expect(after.bridgeToken).toBe(before.bridgeToken);

    // Remote http base URL -> 400.
    const badBase = await fetch(`${baseUrl}/api/settings/provider`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ openaiBaseUrl: "http://evil.example.com" }),
    });
    expect(badBase.status).toBe(400);

    // https base URL -> 200.
    const goodBase = await fetch(`${baseUrl}/api/settings/provider`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ openaiBaseUrl: "https://gateway.example.com" }),
    });
    expect(goodBase.status).toBe(200);
  });

  it("C38: scan-local isolates per-file failures instead of aborting with a 500", async () => {
    // Per-file failure isolation: a fresh app whose mock fetch throws on
    // the first file and succeeds on the second. (C37 for scan-local uses
    // the same watermark guard as the companion cycle and is covered
    // end-to-end in the core companion test.)
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-api-p0-c38-"));
    try {
      const claudeDir2 = path.join(tmpDir2, "claude", "proj-a");
      fs.mkdirSync(claudeDir2, { recursive: true });
      const newer = path.join(claudeDir2, "newer.jsonl");
      const older = path.join(claudeDir2, "older.jsonl");
      fs.writeFileSync(newer, frictionJsonl());
      fs.writeFileSync(older, frictionJsonl());
      const now = new Date();
      fs.utimesSync(newer, now, now);
      fs.utimesSync(older, new Date(now.getTime() - 60_000), new Date(now.getTime() - 60_000));

      let calls = 0;
      const flakyFetch: typeof fetch = async () => {
        calls += 1;
        if (calls === 1) throw new Error("provider exploded");
        return new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
          { status: 200 }
        );
      };
      const app2 = createTacitiaApp({
        storePath: path.join(tmpDir2, "state.json"),
        configPath: path.join(tmpDir2, "config.json"),
        alertsPath: path.join(tmpDir2, "alerts.json"),
        claudeDir: path.join(tmpDir2, "claude"),
        codexDir: path.join(tmpDir2, "codex"),
        env: { OPENAI_API_KEY: "test-o" },
        fetchImpl: flakyFetch,
      });
      const server2 = await new Promise<ReturnType<typeof app2.app.listen>>((resolve) => {
        const s = app2.app.listen(0, "127.0.0.1", () => resolve(s));
      });
      const addr2 = server2.address() as AddressInfo;
      try {
        const res = await fetch(`http://127.0.0.1:${addr2.port}/api/ingest/scan-local`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-tacitia-token": app2.authToken },
          body: JSON.stringify({}),
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as {
          scannedCount: number;
          failures: Array<{ filePath: string; error: string }>;
        };
        expect(body.failures).toHaveLength(1);
        expect(body.scannedCount).toBe(1);
        expect(calls).toBe(2);
      } finally {
        await new Promise<void>((resolve) => server2.close(() => resolve()));
      }
    } finally {
      fs.rmSync(tmpDir2, { recursive: true, force: true });
    }
  });
});
