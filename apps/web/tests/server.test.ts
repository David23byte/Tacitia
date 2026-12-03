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

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tacitia-api-v11-"));
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(MOCK_CATCH) } }] }),
        { status: 200 }
      );

    const { app, authToken } = createTacitiaApp({
      storePath: path.join(tmpDir, "state.json"),
      configPath: path.join(tmpDir, "config.json"),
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

  it("blocks disallowed cross-origin requests and requires per-boot loopback token", async () => {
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
    const body = (await ok.json()) as {
      personalState: { sessions: unknown[] };
      demoState: { catches: unknown[] };
    };
    expect(body.personalState.sessions).toHaveLength(0);
    expect(body.demoState.catches).toHaveLength(3);
  });

  it("returns 422 guidance on unlabeled paste without key, then succeeds after saving key in-app", async () => {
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

    // Now the exact same raw unlabeled paste succeeds in a single LLM pass!
    const withKey = await fetch(`${baseUrl}/api/ingest/upload`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tacitia-token": token },
      body: JSON.stringify({ title: "Raw Paste", content: unlabeled }),
    });
    expect(withKey.status).toBe(200);
    const uploaded = (await withKey.json()) as {
      ingestedCount: number;
      personalState: { catches: Array<{ conceptSlug: string }> };
    };
    expect(uploaded.ingestedCount).toBe(1);
    expect(uploaded.personalState.catches[0].conceptSlug).toBe("reference-driven-design-briefs");
  });
});
