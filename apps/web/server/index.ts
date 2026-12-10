import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import {
  analyzeTranscript,
  CorruptStateError,
  createDemoReplayState,
  detectProviderStatus,
  discoverLocalSessions,
  getDefaultClaudeProjectsDir,
  getDefaultCodexSessionsDir,
  getDefaultTacitiaConfigPath,
  getDefaultTacitiaStorePath,
  getOrCreateBridgeToken,
  PROVIDER_SETTINGS_FIELDS,
  ingestRawContent,
  loadLocalSessionFile,
  LocalJsonTacitiaStore,
  ProviderAuthError,
  ProviderResponseError,
  ProviderTimeoutError,
  resolveEffectiveProviderEnv,
  rotateBridgeToken,
  runCompanionScanCycle,
  saveLocalProviderConfig,
  sendQuietOsNotification,
  ALERT_WINDOW_SIZES,
  WHISPER_WINDOW_SIZE,
  buildAlertText,
  decideAlert,
  getDefaultAlertsPath,
  launchMiniMirror,
  loadAlertsFile,
  saveAlertSettings,
  updateAlertRuntime,
  type AlertSettings,
  type MiniWindowResult,
  type ScreenArea,
  type ConceptRecord,
  type TacitiaState,
} from "@tacitia/core";

export interface CreateTacitiaAppOptions {
  storePath?: string;
  configPath?: string;
  alertsPath?: string;
  authToken?: string;
  allowedOrigins?: string[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  claudeDir?: string;
  codexDir?: string;
  staticDistDir?: string;
  daemonIntervalMs?: number;
  /** Port used to build the Mini-Mirror URL (defaults to TACITIA_PORT or 4319). */
  publicPort?: number;
  /** Injectable for tests so no real browser window is opened. */
  launchMiniWindow?: (params: {
    url: string;
    width: number;
    height: number;
    screen?: ScreenArea;
  }) => MiniWindowResult;
}

function countUnreadCatches(state: TacitiaState): number {
  return state.catches.filter(
    (c) => !c.dismissed && c.microUnit.answeredIndex === undefined && !c.microUnit.uncertainRevealed
  ).length;
}

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:4319",
  "http://127.0.0.1:4319",
];

const BRIDGE_ALLOWED_PATHS = new Set(["/companion/status", "/ingest/upload"]);

function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isChromeExtensionOrigin(origin: string): boolean {
  return /^chrome-extension:\/\/[a-z]{32}$/i.test(origin);
}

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
  let lastDaemonScanAt: string | null = null;
  let daemonActive = false;

  const getEffectiveEnv = () => resolveEffectiveProviderEnv(options.env ?? process.env, configPath);
  const getCurrentBridgeToken = () => getOrCreateBridgeToken(configPath);

  const alertsPath = options.alertsPath || getDefaultAlertsPath();
  const publicPort = options.publicPort ?? Number(process.env.TACITIA_PORT || "4319");
  const launchMiniWindow = options.launchMiniWindow ?? ((p) => launchMiniMirror(p));

  /** Opens the bottom-right Mini-Mirror heads-up. Falls back to an OS notification if no window can open. */
  const openMiniMirror = async (params: { demo?: boolean; settings: AlertSettings }) => {
    const runtime = loadAlertsFile(alertsPath).runtime;
    const query = new URLSearchParams({ size: params.settings.size, style: params.settings.style });
    if (params.demo) query.set("demo", "1");
    const result = launchMiniWindow({
      url: `http://127.0.0.1:${publicPort}/mini?${query.toString()}`,
      width: WHISPER_WINDOW_SIZE.width,
      height: params.settings.style === "preview" ? WHISPER_WINDOW_SIZE.height + 30 : WHISPER_WINDOW_SIZE.height,
      screen: runtime.screen,
    });
    if (result.method === "failed") {
      const state = params.demo ? demoState : personalStore.getState();
      const text = buildAlertText({ style: params.settings.style, unreadCount: Math.max(1, countUnreadCatches(state)) });
      await sendQuietOsNotification({ title: text.title, body: text.body });
    }
    return result;
  };

  const app = express();
  app.use(express.json({ limit: "8mb" }));

  // Security headers (CSP + MIME sniff protection) & strict CORS origin allowlist
  app.use((req, res, next) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'"
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");

    const origin = req.headers.origin;
    if (origin) {
      const apiSubPath = req.path.startsWith("/api") ? req.path.slice(4) : "";
      const isAllowedBridgeCors =
        isChromeExtensionOrigin(origin) && BRIDGE_ALLOWED_PATHS.has(apiSubPath);

      if (!allowedOrigins.has(origin) && !isAllowedBridgeCors) {
        res.status(403).json({ error: "Origin not allowed by Tacitia local security policy." });
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, X-Tacitia-Token, X-Tacitia-Bridge-Token, Authorization"
      );
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, provider: detectProviderStatus(getEffectiveEnv()), daemonActive });
  });

  // Loopback-token bootstrap (C6).
  //
  // The per-boot token is a same-machine convenience, NOT a security
  // boundary against other local software: any process running as the same
  // user can already read ~/.tacitia/config.json directly. Its job is only
  // to keep cross-site web pages from obtaining it. So bootstrap requires
  // proof the requester is the local UI in a browser:
  //   - an allowlisted Origin, provided Sec-Fetch-Site is not cross-site
  //     (covers dev mode, where the Vite proxy forwards the same-origin
  //     fetch to 127.0.0.1:4319 — a direct cross-origin fetch from
  //     localhost:5173 is denied even with an allowlisted Origin), OR
  //   - Sec-Fetch-Site: same-origin (covers the companion UI, whose
  //     same-origin GET fetch sends no Origin header at all — a literal
  //     Origin-only rule would break the UI's own bootstrap).
  // Origin-less non-browser requests (curl, any local app) are rejected.
  app.get("/api/bootstrap", (req, res) => {
    const secFetchSite = req.headers["sec-fetch-site"];
    if (secFetchSite === "cross-site") {
      res.status(403).json({ error: "Cross-site bootstrap denied." });
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      if (!allowedOrigins.has(origin)) {
        res.status(403).json({ error: "Bootstrap origin denied." });
        return;
      }
      res.json({ token: authToken });
      return;
    }
    if (secFetchSite === "same-origin") {
      res.json({ token: authToken });
      return;
    }
    res.status(403).json({
      error:
        "Bootstrap requires an allowlisted Origin or a same-origin browser request. The loopback token is a same-machine convenience, not a security boundary against other local software.",
    });
  });

  // Require per-boot loopback token (full UI) OR least-privilege bridge token (ingest/status only)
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

    if (headerToken && safeTokenEquals(headerToken, authToken)) {
      next();
      return;
    }

    const bridgeHeader =
      typeof req.headers["x-tacitia-bridge-token"] === "string"
        ? req.headers["x-tacitia-bridge-token"]
        : "";
    if (bridgeHeader) {
      const expectedBridge = getCurrentBridgeToken();
      if (!safeTokenEquals(bridgeHeader, expectedBridge)) {
        res.status(401).json({ error: "Invalid Tacitia bridge pairing token." });
        return;
      }
      if (!BRIDGE_ALLOWED_PATHS.has(req.path)) {
        res.status(403).json({
          error: "Bridge token is scoped strictly to session ingest and companion status.",
        });
        return;
      }
      next();
      return;
    }

    res.status(401).json({ error: "Missing or invalid Tacitia loopback token." });
  });

  /** Minimal metadata endpoint for Chrome Bridge badge & future Menu-Bar tray wrappers. */
  app.get("/api/companion/status", (_req, res) => {
    try {
      const state = personalStore.getState();
      const unreadCatchCount = state.catches.filter(
        (c) => !c.dismissed && c.microUnit.answeredIndex === undefined && !c.microUnit.uncertainRevealed
      ).length;
      const silentCount = state.sessions.filter((s) => s.restraint.verdict !== "analyze").length;
      res.json({
        ok: true,
        unreadCatchCount,
        totalCatches: state.catches.filter((c) => !c.dismissed).length,
        totalSessions: state.sessions.length,
        silentCount,
        lastScanAt: lastDaemonScanAt,
        daemonActive,
        providerConfigured: Boolean(detectProviderStatus(getEffectiveEnv()).activeProvider),
        watching: {
          claudeDir: options.claudeDir ?? getDefaultClaudeProjectsDir(),
          codexDir: options.codexDir ?? getDefaultCodexSessionsDir(),
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to inspect companion status." });
    }
  });

  app.get("/api/settings/bridge", (_req, res) => {
    res.json({ bridgeToken: getCurrentBridgeToken() });
  });

  app.post("/api/settings/bridge/rotate", (_req, res) => {
    res.json({ bridgeToken: rotateBridgeToken(configPath) });
  });

  app.get("/api/settings/alerts", (_req, res) => {
    res.json({ settings: loadAlertsFile(alertsPath).settings });
  });

  app.post("/api/settings/alerts", (req, res) => {
    try {
      const settings = saveAlertSettings((req.body || {}) as Partial<AlertSettings>, alertsPath);
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid alert settings." });
    }
  });

  /** "Send test alert": opens the Mini-Mirror right now (uses Demo catches if you have no unread ones). */
  app.post("/api/alerts/test", async (_req, res) => {
    const settings = loadAlertsFile(alertsPath).settings;
    const useDemo = countUnreadCatches(personalStore.getState()) === 0;
    const result = await openMiniMirror({ demo: useDemo, settings });
    res.json({ result, usedDemo: useDemo });
  });

  app.post("/api/alerts/snooze", (req, res) => {
    const minutes = Math.min(24 * 60, Math.max(5, Number((req.body || {}).minutes) || 60));
    const runtime = updateAlertRuntime(
      { snoozeUntil: new Date(Date.now() + minutes * 60_000).toISOString() },
      alertsPath
    );
    res.json({ snoozeUntil: runtime.snoozeUntil });
  });

  /** The Mini-Mirror reports the usable screen area so future windows open exactly bottom-right. */
  app.post("/api/alerts/screen", (req, res) => {
    const b = (req.body || {}) as Partial<ScreenArea>;
    const nums = [b.availLeft, b.availTop, b.availWidth, b.availHeight];
    if (nums.some((n) => typeof n !== "number" || !Number.isFinite(n)) || (b.availWidth ?? 0) < 200) {
      res.status(400).json({ error: "Invalid screen area." });
      return;
    }
    updateAlertRuntime({ screen: b as ScreenArea }, alertsPath);
    res.json({ ok: true, sizes: ALERT_WINDOW_SIZES });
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
    const sessions = discoverLocalSessions({
      claudeDir: options.claudeDir,
      codexDir: options.codexDir,
      limit: 25,
    });
    res.json({ sessions });
  });

  app.post("/api/settings/provider", (req, res) => {
    try {
      // C10: whitelist provider fields only. The raw body used to be passed
      // straight through, so a caller could set `bridgeToken` via this
      // endpoint and bypass the dedicated rotation path. saveLocalProviderConfig
      // also rejects bridgeToken in a provider patch (defence in depth).
      const rawBody = (req.body || {}) as Record<string, unknown>;
      const body: {
        preferredProvider?: "anthropic" | "openai" | "gemini";
        anthropicApiKey?: string;
        openaiApiKey?: string;
        geminiApiKey?: string;
        anthropicBaseUrl?: string;
        openaiBaseUrl?: string;
        geminiBaseUrl?: string;
      } = {};
      // Single source of truth for the whitelist (config.ts) — no second
      // copy of the field list to drift. Non-string values are rejected
      // (previously Zod 400'd them; silently dropping them would hide a
      // client bug).
      for (const field of PROVIDER_SETTINGS_FIELDS) {
        if (!(field in rawBody)) continue;
        if (typeof rawBody[field] !== "string") {
          throw new Error(`Invalid provider setting: ${field} must be a string.`);
        }
        (body as Record<string, string>)[field] = rawBody[field] as string;
      }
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
            "Could not extract a conversation. Add explicit User: / Claude: labels, or upload a Claude.ai conversations.json or Claude Code / Codex .jsonl file.",
        });
        return;
      }

      const effectiveEnv = getEffectiveEnv();
      const providerStatus = detectProviderStatus(effectiveEnv);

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

      const isBridgeRequest = Boolean(req.headers["x-tacitia-bridge-token"]);
      if (isBridgeRequest) {
        // Least-privilege response: never return full personal history to the browser extension
        res.json({
          ingestedCount: results.length,
          results: results.map((r) => ({
            status: r.status,
            notice: r.notice,
            verdict: r.session.restraint.verdict,
            conceptName: r.causalCatch?.conceptName ?? null,
            redactedSecretCount: r.session.redactedSecretCount,
          })),
        });
        return;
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
      const discovered = discoverLocalSessions({
        claudeDir: options.claudeDir,
        codexDir: options.codexDir,
        limit: limit ?? 10,
      });
      const sourceByPath = new Map(discovered.map((d) => [d.filePath, d.source]));
      const targets =
        Array.isArray(filePaths) && filePaths.length > 0
          ? filePaths.filter((fp) => sourceByPath.has(fp))
          : discovered.slice(0, 5).map((d) => d.filePath);

      const effectiveEnv = getEffectiveEnv();
      const results = [];
      const failures: Array<{ filePath: string; error: string }> = [];
      let skippedUnchanged = 0;

      for (const fp of targets) {
        // C38: isolate failures per file — one file disappearing mid-scan
        // or one provider error used to abort the whole scan with a 500.
        // C37: do not watermark `provider_required` sessions, so adding a
        // key later re-analyses them.
        try {
          const stat = fs.statSync(fp);
          const raw = fs.readFileSync(fp, "utf-8");
          const contentHash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);

          if (personalStore.hasUnchangedWatermark(fp, stat.mtimeMs, contentHash)) {
            skippedUnchanged += 1;
            continue;
          }

          const transcript = loadLocalSessionFile(fp, sourceByPath.get(fp));
          const result = await analyzeTranscript(transcript, {
            env: effectiveEnv,
            fetchImpl: options.fetchImpl,
            existingConcepts: personalStore.getState().concepts,
          });
          const watermark =
            result.status === "provider_required"
              ? undefined
              : {
                  filePath: fp,
                  sessionId: transcript.id,
                  mtimeMs: stat.mtimeMs,
                  contentHash,
                  scannedAt: new Date().toISOString(),
                };
          await personalStore.withLock(() =>
            personalStore.recordAnalysis({
              ...result,
              watermark,
            })
          );
          results.push(result);
        } catch (err) {
          failures.push({
            filePath: fp,
            error: err instanceof Error ? err.message : "Failed to scan file.",
          });
        }
      }

      lastDaemonScanAt = new Date().toISOString();
      res.json({
        scannedCount: results.length,
        skippedUnchanged,
        failures,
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
        error: err instanceof Error ? err.message : "Failed to scan local Claude Code & Codex logs.",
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
      let hitSlug: string | null = null;
      const catches = demoState.catches.map((c) => {
        if (c.microUnit.id !== req.params.id) return c;
        if (c.microUnit.answeredIndex === undefined && selectedIndex === c.microUnit.correctIndex) {
          hitSlug = c.conceptSlug;
        }
        return {
          ...c,
          microUnit: {
            ...c.microUnit,
            answeredIndex: selectedIndex,
            answeredAt: now,
            uncertainRevealed: false,
          },
        };
      });
      const concepts = hitSlug
        ? demoState.concepts.map((item) =>
            item.slug === hitSlug
              ? { ...item, correctPredictions: (item.correctPredictions ?? 0) + 1 }
              : item
          )
        : demoState.concepts;
      demoState = { ...demoState, catches, concepts };
      res.json({ demoState });
      return;
    }
    const personalState = await personalStore.withLock(() =>
      personalStore.answerMicroUnit(req.params.id, selectedIndex)
    );
    res.json({ personalState });
  });

  app.post("/api/micro-units/:id/uncertain", async (req, res) => {
    const { scope } = (req.body || {}) as { scope?: "demo" | "personal" };
    if (scope === "demo") {
      const now = new Date().toISOString();
      demoState = {
        ...demoState,
        catches: demoState.catches.map((c) =>
          c.microUnit.id === req.params.id
            ? {
                ...c,
                microUnit: {
                  ...c.microUnit,
                  uncertainRevealed: true,
                  answeredAt: c.microUnit.answeredAt ?? now,
                },
              }
            : c
        ),
      };
      res.json({ demoState });
      return;
    }
    const personalState = await personalStore.withLock(() =>
      personalStore.markUncertainReveal(req.params.id)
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

  app.post("/api/concepts/:slug/export-rule", async (req, res) => {
    const { scope } = (req.body || {}) as { scope?: "demo" | "personal" };
    if (scope === "demo") {
      const now = new Date().toISOString();
      demoState = {
        ...demoState,
        concepts: demoState.concepts.map((c) => {
          if (c.slug !== req.params.slug) return c;
          const nextStatus: ConceptRecord["status"] =
            c.status === "internalized" ? "internalized" : "pinned";
          return {
            ...c,
            status: nextStatus,
            pinnedAt: c.pinnedAt ?? now,
            scaffoldExported: true,
            lastSeenAt: now,
          };
        }),
      };
      res.json({ demoState });
      return;
    }
    const personalState = await personalStore.withLock(() =>
      personalStore.markScaffoldExported(req.params.slug)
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

  // Single-process companion mode: serve compiled React frontend if dist/ exists
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distDir = options.staticDistDir ?? path.resolve(__dirname, "../dist");
  if (fs.existsSync(path.join(distDir, "index.html"))) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  /**
   * Quiet background companion loop: scans local logs (when a provider is configured),
   * then asks the Mirror Alerts scheduler whether it is time to open the Mini-Mirror.
   */
  const runAlertCheck = async (newCatchCount: number, now = new Date()) => {
    const { settings, runtime } = loadAlertsFile(alertsPath);
    const unreadCount = countUnreadCatches(personalStore.getState());
    const decision = decideAlert({ settings, runtime, unreadCount, newCatchCount, now });
    if (!decision.fire) return decision;
    updateAlertRuntime({ lastFiredSlot: decision.slotKey, lastFiredAt: now.toISOString() }, alertsPath);
    await openMiniMirror({ settings });
    return decision;
  };

  const startBackgroundWatcher = (intervalMs = options.daemonIntervalMs ?? 60_000) => {
    daemonActive = true;
    let running = false;

    const tick = async () => {
      if (running) return;
      running = true;
      try {
        let newCatchCount = 0;
        const effectiveEnv = getEffectiveEnv();
        if (detectProviderStatus(effectiveEnv).activeProvider) {
          const summary = await runCompanionScanCycle({
            store: personalStore,
            env: effectiveEnv,
            claudeDir: options.claudeDir,
            codexDir: options.codexDir,
            fetchImpl: options.fetchImpl,
          });
          newCatchCount = summary.newCatches.length;
          lastDaemonScanAt = summary.lastScanAt;
        } else {
          lastDaemonScanAt = new Date().toISOString();
        }
        await runAlertCheck(newCatchCount);
      } catch {
        // Keep background daemon resilient; errors surface cleanly on manual scan
      } finally {
        running = false;
      }
    };

    void tick();
    const timer = setInterval(() => {
      void tick();
    }, intervalMs);
    timer.unref();
    return () => {
      daemonActive = false;
      clearInterval(timer);
    };
  };

  return { app, authToken, getBridgeToken: getCurrentBridgeToken, startBackgroundWatcher, runAlertCheck };
}

const normalizedEntry = (process.argv[1] || "").replace(/\\/g, "/");
const isDirectRun =
  normalizedEntry.endsWith("server/index.ts") || normalizedEntry.endsWith("dist-server/index.js");

if (isDirectRun) {
  const port = Number(process.env.TACITIA_PORT || "4319");
  const { app, startBackgroundWatcher } = createTacitiaApp();
  app.listen(port, "127.0.0.1", () => {
    console.log(`Tacitia Local Companion listening on http://127.0.0.1:${port}`);
    if (process.env.TACITIA_DAEMON === "1" || process.argv.includes("--daemon")) {
      startBackgroundWatcher();
      console.log("Background Claude Code + Codex watcher active (quiet mode: notifies only when catches > 0).");
    }
  });
}
