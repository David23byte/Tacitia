import crypto from "node:crypto";
import fs from "node:fs";
import express from "express";
import {
  analyzeTranscript,
  CorruptStateError,
  createDemoReplayState,
  detectProviderStatus,
  discoverClaudeCodeSessions,
  getDefaultTacitiaConfigPath,
  getDefaultTacitiaStorePath,
  ingestRawContent,
  loadClaudeCodeSessionFile,
  LocalJsonTacitiaStore,
  ProviderAuthError,
  ProviderResponseError,
  ProviderTimeoutError,
  resolveEffectiveProviderEnv,
  saveLocalProviderConfig,
  type ConceptRecord,
  type TacitiaState,
} from "@tacitia/core";

export interface CreateTacitiaAppOptions {
  storePath?: string;
  configPath?: string;
  authToken?: string;
  allowedOrigins?: string[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
];

export function createTacitiaApp(options: CreateTacitiaAppOptions = {}) {
  const storePath = options.storePath || getDefaultTacitiaStorePath();
  const configPath = options.configPath || getDefaultTacitiaConfigPath();
  const authToken = options.authToken || crypto.randomBytes(24).toString("hex");
  const envOrigins = (process.env.TACITIA_ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([...DEFAULT_ALLOWED_ORIGINS, ...envOrigins, ...(options.allowedOrigins ?? [])]);

  const personalStore = new LocalJsonTacitiaStore(storePath);
  // Isolated in-memory Demo Replay state — never mutates personal state.json
  let demoState: TacitiaState = createDemoReplayState();

  const getEffectiveEnv = () => resolveEffectiveProviderEnv(options.env ?? process.env, configPath);

  const app = express();
  app.use(express.json({ limit: "8mb" }));

  // Strict origin enforcement — block cross-origin browser requests
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      if (!allowedOrigins.has(origin)) {
        res.status(403).json({ error: "Origin not allowed by Tacitia local security policy." });
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Tacitia-Token, Authorization");
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, provider: detectProviderStatus(getEffectiveEnv()) });
  });

  // Same-origin / allowlisted local UI bootstrap for per-boot loopback token
  app.get("/api/bootstrap", (req, res) => {
    const secFetchSite = req.headers["sec-fetch-site"];
    if (secFetchSite === "cross-site") {
      res.status(403).json({ error: "Cross-site bootstrap denied." });
      return;
    }
    res.json({ token: authToken });
  });

  // Require per-boot loopback token for all data & mutation endpoints
  app.use("/api", (req, res, next) => {
    if (req.path === "/health" || req.path === "/bootstrap") {
      next();
      return;
    }
    const headerToken =
      (typeof req.headers["x-tacitia-token"] === "string" && req.headers["x-tacitia-token"]) ||
      (typeof req.headers.authorization === "string" &&
      req.headers.authorization.startsWith("Bearer ")
        ? req.headers.authorization.slice(7)
        : "");
    if (!headerToken || headerToken !== authToken) {
      res.status(401).json({ error: "Missing or invalid Tacitia loopback token." });
      return;
    }
    next();
  });

  app.get("/api/state", (_req, res) => {
    try {
      const personalState = personalStore.getState();
      res.json({
        personalState,
        demoState,
        provider: detectProviderStatus(getEffectiveEnv()),
      });
    } catch (err) {
      if (err instanceof CorruptStateError) {
        res.status(500).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to load state." });
    }
  });

  app.get("/api/ingest/local-sessions", (_req, res) => {
    const sessions = discoverClaudeCodeSessions(undefined, 25);
    res.json({ sessions });
  });

  app.post("/api/settings/provider", (req, res) => {
    try {
      const body = (req.body || {}) as {
        preferredProvider?: "anthropic" | "openai" | "gemini";
        anthropicApiKey?: string;
        openaiApiKey?: string;
        geminiApiKey?: string;
        anthropicBaseUrl?: string;
        openaiBaseUrl?: string;
        geminiBaseUrl?: string;
      };
      saveLocalProviderConfig(body, configPath);
      res.json({ provider: detectProviderStatus(getEffectiveEnv()) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Invalid provider settings.",
      });
    }
  });

  app.post("/api/ingest/upload", async (req, res) => {
    try {
      const { content, fileName, title } = req.body as {
        content?: string;
        fileName?: string;
        title?: string;
      };
      if (!content || typeof content !== "string" || !content.trim()) {
        res.status(400).json({ error: "Transcript content is required." });
        return;
      }

      const transcripts = ingestRawContent(content, { fileName, title });
      if (transcripts.length === 0) {
        res.status(400).json({
          error:
            "Could not extract a conversation. Add explicit User: / Claude: labels, or upload a Claude.ai conversations.json or Claude Code .jsonl file.",
        });
        return;
      }

      const effectiveEnv = getEffectiveEnv();
      const providerStatus = detectProviderStatus(effectiveEnv);

      // Unlabeled raw paste requires a configured LLM for accurate single-pass speaker & causal analysis
      if (
        transcripts.length === 1 &&
        transcripts[0].unlabeledRawText &&
        transcripts[0].turns.length === 0 &&
        !providerStatus.activeProvider
      ) {
        res.status(422).json({
          code: "UNLABELED_NEEDS_PROVIDER_OR_HEADERS",
          error:
            "This pasted chat has no speaker headers. Add `User:` / `Claude:` labels, upload `conversations.json` (Claude Settings → Privacy → Export Data), or add an API key in Settings to auto-parse raw copy-paste in one pass.",
        });
        return;
      }

      const results = [];
      for (const transcript of transcripts.slice(0, 10)) {
        const result = await analyzeTranscript(transcript, {
          env: effectiveEnv,
          fetchImpl: options.fetchImpl,
          existingConcepts: personalStore.getState().concepts,
        });
        await personalStore.withLock(() => personalStore.recordAnalysis(result));
        results.push(result);
      }

      res.json({
        ingestedCount: results.length,
        results,
        personalState: personalStore.getState(),
      });
    } catch (err) {
      if (err instanceof ProviderAuthError) {
        res.status(401).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof ProviderTimeoutError) {
        res.status(504).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof ProviderResponseError) {
        res.status(502).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to analyze transcript.",
      });
    }
  });

  app.post("/api/ingest/scan-local", async (req, res) => {
    try {
      const { filePaths, limit } = (req.body || {}) as {
        filePaths?: string[];
        limit?: number;
      };
      const discovered = discoverClaudeCodeSessions(undefined, limit ?? 8);
      const allowedSet = new Set(discovered.map((d) => d.filePath));
      const targets =
        Array.isArray(filePaths) && filePaths.length > 0
          ? filePaths.filter((fp) => allowedSet.has(fp))
          : discovered.slice(0, 5).map((d) => d.filePath);

      const effectiveEnv = getEffectiveEnv();
      const results = [];
      let skippedUnchanged = 0;

      for (const fp of targets) {
        const stat = fs.statSync(fp);
        const raw = fs.readFileSync(fp, "utf-8");
        const contentHash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);

        if (personalStore.hasUnchangedWatermark(fp, stat.mtimeMs, contentHash)) {
          skippedUnchanged += 1;
          continue;
        }

        const transcript = loadClaudeCodeSessionFile(fp);
        const result = await analyzeTranscript(transcript, {
          env: effectiveEnv,
          fetchImpl: options.fetchImpl,
          existingConcepts: personalStore.getState().concepts,
        });
        await personalStore.withLock(() =>
          personalStore.recordAnalysis({
            ...result,
            watermark: {
              filePath: fp,
              sessionId: transcript.id,
              mtimeMs: stat.mtimeMs,
              contentHash,
              scannedAt: new Date().toISOString(),
            },
          })
        );
        results.push(result);
      }

      res.json({
        scannedCount: results.length,
        skippedUnchanged,
        results,
        personalState: personalStore.getState(),
      });
    } catch (err) {
      if (err instanceof ProviderAuthError) {
        res.status(401).json({ error: err.message, code: err.code });
        return;
      }
      if (err instanceof ProviderTimeoutError) {
        res.status(504).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to scan local Claude Code logs.",
      });
    }
  });

  app.post("/api/micro-units/:id/answer", async (req, res) => {
    const { selectedIndex, scope } = req.body as {
      selectedIndex?: number;
      scope?: "demo" | "personal";
    };
    if (typeof selectedIndex !== "number" || selectedIndex < 0 || selectedIndex > 2) {
      res.status(400).json({ error: "Valid selectedIndex (0..2) is required." });
      return;
    }
    if (scope === "demo") {
      const now = new Date().toISOString();
      demoState = {
        ...demoState,
        catches: demoState.catches.map((c) =>
          c.microUnit.id === req.params.id
            ? { ...c, microUnit: { ...c.microUnit, answeredIndex: selectedIndex, answeredAt: now } }
            : c
        ),
      };
      res.json({ demoState });
      return;
    }
    const personalState = await personalStore.withLock(() =>
      personalStore.answerMicroUnit(req.params.id, selectedIndex)
    );
    res.json({ personalState });
  });

  app.post("/api/concepts/:slug/status", async (req, res) => {
    const { status, evidence, scope } = req.body as {
      status?: ConceptRecord["status"];
      evidence?: string;
      scope?: "demo" | "personal";
    };
    if (!status || !["encountered", "pinned", "internalized"].includes(status)) {
      res.status(400).json({ error: "Invalid concept status." });
      return;
    }
    if (scope === "demo") {
      const now = new Date().toISOString();
      demoState = {
        ...demoState,
        concepts: demoState.concepts.map((c) =>
          c.slug === req.params.slug
            ? {
                ...c,
                status,
                lastSeenAt: now,
                pinnedAt: status === "pinned" ? now : c.pinnedAt,
                internalizedAt: status === "internalized" ? now : c.internalizedAt,
              }
            : c
        ),
      };
      res.json({ demoState });
      return;
    }
    const personalState = await personalStore.withLock(() =>
      personalStore.setConceptStatus(req.params.slug, status, evidence)
    );
    res.json({ personalState });
  });

  app.post("/api/catches/:id/dismiss", async (req, res) => {
    const { scope } = (req.body || {}) as { scope?: "demo" | "personal" };
    if (scope === "demo") {
      demoState = {
        ...demoState,
        catches: demoState.catches.map((c) =>
          c.id === req.params.id ? { ...c, dismissed: true } : c
        ),
      };
      res.json({ demoState });
      return;
    }
    const personalState = await personalStore.withLock(() =>
      personalStore.dismissCatch(req.params.id)
    );
    res.json({ personalState });
  });

  app.post("/api/demo/reset", (_req, res) => {
    demoState = createDemoReplayState();
    res.json({ demoState });
  });

  return { app, authToken };
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("server/index.ts") || process.argv[1].endsWith("dist-server/index.js"));

if (isDirectRun) {
  const port = Number(process.env.TACITIA_PORT || "4319");
  const { app } = createTacitiaApp();
  app.listen(port, "127.0.0.1", () => {
    console.log(`Tacitia local API listening on http://127.0.0.1:${port}`);
  });
}
