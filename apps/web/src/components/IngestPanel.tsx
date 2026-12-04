import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { AlertSettings, ProviderStatus, TacitiaState } from "@tacitia/core";
import { api, type LocalSessionFile, type UploadResultItem } from "../api";

const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  cadence: "morning",
  morningTime: "09:00",
  eveningTime: "17:30",
  quietStart: "22:00",
  quietEnd: "08:00",
  style: "whisper",
  size: "standard",
};

function summarizeAlertSettings(s: AlertSettings): string {
  if (s.cadence === "off") return "Off (pull-only) · Check Tacitia whenever you want";
  const styleLabel = s.style === "whisper" ? "Whisper" : "Preview";
  const sizeLabel =
    s.size === "compact" ? "Compact" : s.size === "expanded" ? "Expanded" : "Standard";
  if (s.cadence === "morning") return `Morning at ${s.morningTime} · ${styleLabel} · ${sizeLabel}`;
  if (s.cadence === "evening") return `End of day at ${s.eveningTime} · ${styleLabel} · ${sizeLabel}`;
  if (s.cadence === "both") {
    return `Morning (${s.morningTime}) & End of day (${s.eveningTime}) · ${styleLabel} · ${sizeLabel}`;
  }
  return `As catches arrive (quiet ${s.quietStart}–${s.quietEnd}) · ${styleLabel} · ${sizeLabel}`;
}

interface IngestPanelProps {
  provider: ProviderStatus;
  onPersonalUpdated: (
    personalState: TacitiaState,
    toast: { kind: "success" | "info" | "error"; text: string },
    switchToMirror?: boolean
  ) => void;
  onProviderUpdated: (provider: ProviderStatus, toastText: string) => void;
}

function summarizeResults(results: UploadResultItem[], skipped = 0): {
  kind: "success" | "info";
  text: string;
} {
  const analyzed = results.filter((r) => r.status === "analyzed");
  const silent = results.filter((r) => r.status === "silent");
  const needsKey = results.filter((r) => r.status === "provider_required");
  const redactedTotal = results.reduce((acc, r) => acc + r.session.redactedSecretCount, 0);

  const parts: string[] = [];
  if (analyzed.length > 0) {
    const names = analyzed.map((r) => r.causalCatch?.conceptName).filter(Boolean).join(", ");
    parts.push(`Surfaced ${analyzed.length} causal catch(es): ${names}`);
  }
  if (silent.length > 0) {
    parts.push(`Stayed silent on ${silent.length} smooth/filtered session(s)`);
  }
  if (needsKey.length > 0) {
    parts.push(
      `${needsKey.length} session(s) passed the Restraint Gate — add an API key in Settings to run Causal Mirror analysis`
    );
  }
  if (skipped > 0) {
    parts.push(`Skipped ${skipped} unchanged local log(s)`);
  }
  if (redactedTotal > 0) {
    parts.push(`Redacted ${redactedTotal} secret(s) locally`);
  }

  return {
    kind: analyzed.length > 0 ? "success" : "info",
    text: parts.join(" · ") || "Processed transcript.",
  };
}

export function IngestPanel({
  provider,
  onPersonalUpdated,
  onProviderUpdated,
}: IngestPanelProps) {
  const [title, setTitle] = useState("");
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [devSetupOpen, setDevSetupOpen] = useState(false);
  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [bridgeToken, setBridgeToken] = useState<string | null>(null);
  const [copiedBridge, setCopiedBridge] = useState(false);
  const [localFiles, setLocalFiles] = useState<LocalSessionFile[]>([]);

  // Mirror Alerts settings (collapsed by default)
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alertDraft, setAlertDraft] = useState<AlertSettings>(DEFAULT_ALERT_SETTINGS);
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);

  // In-app provider settings (saved privately on the user's computer)
  const [selectedProvider, setSelectedProvider] = useState<"anthropic" | "openai" | "gemini">(
    provider.activeProvider || "gemini"
  );
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [baseUrlInput, setBaseUrlInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  useEffect(() => {
    api
      .getAlertSettings()
      .then((res) => setAlertDraft(res.settings))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!devSetupOpen) return;
    api
      .listLocalSessions()
      .then((res) => setLocalFiles(res.sessions))
      .catch(() => setLocalFiles([]));
  }, [devSetupOpen]);

  useEffect(() => {
    if (!bridgeOpen || bridgeToken) return;
    api
      .getBridgeToken()
      .then((res) => setBridgeToken(res.bridgeToken))
      .catch(() => setBridgeToken(null));
  }, [bridgeOpen, bridgeToken]);

  const handleCopyBridgeToken = async () => {
    if (!bridgeToken) return;
    try {
      await navigator.clipboard.writeText(bridgeToken);
      setCopiedBridge(true);
      setTimeout(() => setCopiedBridge(false), 2000);
    } catch {
      // Clipboard fallback
    }
  };

  const handleRotateBridgeToken = async () => {
    try {
      const res = await api.rotateBridgeToken();
      setBridgeToken(res.bridgeToken);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Failed to rotate bridge token.");
    }
  };

  const handleSaveAlerts = async () => {
    setSavingAlerts(true);
    setAlertNotice(null);
    setInlineError(null);
    try {
      const res = await api.saveAlertSettings(alertDraft);
      setAlertDraft(res.settings);
      setAlertNotice("Alert settings saved locally.");
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Failed to save alert settings.");
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleSendTestAlert = async () => {
    setTestingAlert(true);
    setAlertNotice(null);
    setInlineError(null);
    try {
      const saved = await api.saveAlertSettings(alertDraft);
      setAlertDraft(saved.settings);
      const res = await api.sendTestAlert();
      if (res.result.method === "app_window") {
        setAlertNotice(
          `Opened Mini-Mirror with ${res.result.browser ?? "browser"}${
            res.usedDemo ? " (using demo catch)" : ""
          }.`
        );
      } else if (res.result.method === "default_browser") {
        setAlertNotice("Opened Mini-Mirror in your default browser.");
      } else {
        setAlertNotice(
          "Sent a fallback OS alert (no Edge/Chrome window could be opened automatically)."
        );
      }
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Failed to send test alert.");
    } finally {
      setTestingAlert(false);
    }
  };

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setFileName(file.name);
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
    setContent(text);
    setInlineError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setBusy(true);
    setInlineError(null);
    try {
      const res = await api.uploadTranscript({
        content,
        fileName,
        title: title.trim() || undefined,
      });
      const summary = summarizeResults(res.results);
      setTitle("");
      setFileName(undefined);
      setContent("");
      onPersonalUpdated(res.personalState, summary, true);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Failed to analyze transcript.");
    } finally {
      setBusy(false);
    }
  };

  const handleScanLocal = async () => {
    setBusy(true);
    setInlineError(null);
    try {
      const res = await api.scanLocalSessions();
      const summary = summarizeResults(res.results, res.skippedUnchanged);
      onPersonalUpdated(res.personalState, summary, true);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Local scan failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProvider = async (e: FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim() && !baseUrlInput.trim()) return;
    setSavingKey(true);
    setInlineError(null);
    try {
      const payload: Parameters<typeof api.saveProviderSettings>[0] = {
        preferredProvider: selectedProvider,
      };
      if (apiKeyInput.trim()) {
        if (selectedProvider === "anthropic") payload.anthropicApiKey = apiKeyInput.trim();
        if (selectedProvider === "openai") payload.openaiApiKey = apiKeyInput.trim();
        if (selectedProvider === "gemini") payload.geminiApiKey = apiKeyInput.trim();
      }
      if (baseUrlInput.trim()) {
        if (selectedProvider === "anthropic") payload.anthropicBaseUrl = baseUrlInput.trim();
        if (selectedProvider === "openai") payload.openaiBaseUrl = baseUrlInput.trim();
        if (selectedProvider === "gemini") payload.geminiBaseUrl = baseUrlInput.trim();
      }
      const res = await api.saveProviderSettings(payload);
      setApiKeyInput("");
      setBaseUrlInput("");
      onProviderUpdated(
        res.provider,
        `Saved ${selectedProvider} settings privately on your computer.`
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Failed to save provider settings.");
    } finally {
      setSavingKey(false);
    }
  };

  return (
    <div className="ingest-grid">
      <section className="panel-surface">
        <h2 className="section-heading">Add a Transcript</h2>
        <p className="section-desc">
          Paste any Claude or ChatGPT conversation, or upload a saved chat file. API keys, tokens, JWTs, and cookies are scrubbed locally on your machine before analysis.
        </p>

        {inlineError && <div className="status-notice error">{inlineError}</div>}

        <form onSubmit={handleSubmit}>
          <div className="dropzone">
            <label htmlFor="transcript-file-input" style={{ cursor: "pointer" }}>
              <strong>Choose a saved chat file</strong>
              {fileName ? ` — loaded ${fileName}` : ""}
            </label>
            <input
              id="transcript-file-input"
              type="file"
              accept=".md,.txt,.jsonl,.json"
              onChange={handleFilePick}
              style={{ display: "block", margin: "10px auto 0" }}
            />
          </div>

          <label className="field-label" htmlFor="transcript-title-input">
            Session title (optional)
          </label>
          <input
            id="transcript-title-input"
            className="text-input"
            placeholder="e.g., Stripe checkout webhooks or landing page redesign"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <label className="field-label" htmlFor="transcript-content-input">
            Or paste a conversation directly
          </label>
          <textarea
            id="transcript-content-input"
            className="textarea-input"
            placeholder="Paste a conversation (User: / Claude: labels work offline; with an API key set, raw copy-paste from Claude.ai is split and analyzed in one pass)..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />

          <button
            id="run-mirror-btn"
            type="submit"
            className="btn btn-primary"
            disabled={busy || !content.trim()}
          >
            {busy ? "Analyzing session..." : "Analyze Session"}
          </button>
        </form>
      </section>

      <aside style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div className="panel-surface">
          <h2 className="section-heading" style={{ fontSize: "19px" }}>
            Analysis Provider Settings
          </h2>
          <p className="section-desc" style={{ marginBottom: "12px" }}>
            Restraint filtering and secret redaction run 100% locally. Add a key below (no terminal needed) to run Causal Mirror analysis on your own sessions.
          </p>

          <div style={{ marginBottom: "14px", fontSize: "13px" }}>
            <strong>Active provider:</strong>{" "}
            <span className={`tag ${provider.activeProvider ? "tag-sage" : ""}`}>
              {provider.activeProvider
                ? `Live · ${provider.activeProvider}`
                : "Not configured (Restraint Gate only)"}
            </span>
          </div>

          <form onSubmit={handleSaveProvider}>
            <label className="field-label" htmlFor="provider-select">
              Provider
            </label>
            <select
              id="provider-select"
              className="text-input"
              value={selectedProvider}
              onChange={(e) =>
                setSelectedProvider(e.target.value as "anthropic" | "openai" | "gemini")
              }
            >
              <option value="gemini">Google Gemini (free-tier key at aistudio.google.com)</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="openai">OpenAI (or OpenAI-compatible local gateway)</option>
            </select>

            <label className="field-label" htmlFor="provider-api-key">
              API Key (stored privately on your computer)
            </label>
            <input
              id="provider-api-key"
              type="password"
              className="text-input"
              placeholder="Paste API key..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />

            <label className="field-label" htmlFor="provider-base-url">
              Custom Gateway URL (optional)
            </label>
            <input
              id="provider-base-url"
              type="url"
              className="text-input"
              placeholder="Leave blank for default endpoint"
              value={baseUrlInput}
              onChange={(e) => setBaseUrlInput(e.target.value)}
            />

            <button
              id="save-provider-btn"
              type="submit"
              className="btn"
              disabled={savingKey || (!apiKeyInput.trim() && !baseUrlInput.trim())}
            >
              {savingKey ? "Saving..." : "Save Provider Locally"}
            </button>
          </form>
        </div>

        <div className="panel-surface">
          <button
            id="alerts-setup-toggle"
            className="restraint-toggle"
            type="button"
            onClick={() => setAlertsOpen((v) => !v)}
            aria-expanded={alertsOpen}
          >
            <div>
              <h2 className="section-heading" style={{ fontSize: "17px", margin: 0 }}>
                Mirror Alerts (Bottom-Right Mini-Mirror)
              </h2>
              <p className="mirror-session-ref" style={{ margin: "2px 0 0 0" }}>
                {summarizeAlertSettings(alertDraft)}
              </p>
            </div>
            <span className="btn btn-ghost">{alertsOpen ? "Hide" : "Open"}</span>
          </button>

          {alertsOpen && (
            <div style={{ marginTop: "14px", fontSize: "13px", color: "var(--ink-secondary)" }}>
              <div style={{ marginBottom: "14px" }}>
                <span className="field-label" style={{ marginTop: 0 }}>
                  1. When to nudge me (only if unread catches exist)
                </span>
                <div className="alert-choice-grid">
                  {(
                    [
                      {
                        value: "morning",
                        title: "Morning (default)",
                        desc: "One calm digest to start your day",
                      },
                      {
                        value: "evening",
                        title: "End of day",
                        desc: "One wrap-up digest after coding",
                      },
                      {
                        value: "both",
                        title: "Morning & End of day",
                        desc: "At most 2 calm anchors per day",
                      },
                      {
                        value: "instant",
                        title: "As catches arrive",
                        desc: "30m cooldown & quiet hours",
                      },
                      {
                        value: "off",
                        title: "Off (pull-only)",
                        desc: "Never pop up — check Tacitia anytime",
                        full: true,
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      id={`alert-cadence-${opt.value}`}
                      className={`alert-choice-btn ${
                        alertDraft.cadence === opt.value ? "active" : ""
                      } ${"full" in opt && opt.full ? "alert-choice-btn-full" : ""}`}
                      onClick={() =>
                        setAlertDraft((prev) => ({ ...prev, cadence: opt.value }))
                      }
                    >
                      <span className="alert-choice-title">{opt.title}</span>
                      <span className="alert-choice-desc">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {alertDraft.cadence !== "off" && (
                <>
                  <div style={{ marginBottom: "14px" }}>
                    <span className="field-label" style={{ marginTop: 0 }}>
                      {alertDraft.cadence === "instant" ? "2. Quiet hours" : "2. Anchor time"}
                    </span>
                    <div className="alert-time-row">
                      {(alertDraft.cadence === "morning" || alertDraft.cadence === "both") && (
                        <div>
                          <label className="field-label" htmlFor="alert-morning-time">
                            Morning
                          </label>
                          <input
                            id="alert-morning-time"
                            type="time"
                            className="text-input"
                            style={{ marginBottom: 0 }}
                            value={alertDraft.morningTime}
                            onChange={(e) =>
                              setAlertDraft((prev) => ({
                                ...prev,
                                morningTime: e.target.value || "09:00",
                              }))
                            }
                          />
                        </div>
                      )}
                      {(alertDraft.cadence === "evening" || alertDraft.cadence === "both") && (
                        <div>
                          <label className="field-label" htmlFor="alert-evening-time">
                            End of day
                          </label>
                          <input
                            id="alert-evening-time"
                            type="time"
                            className="text-input"
                            style={{ marginBottom: 0 }}
                            value={alertDraft.eveningTime}
                            onChange={(e) =>
                              setAlertDraft((prev) => ({
                                ...prev,
                                eveningTime: e.target.value || "17:30",
                              }))
                            }
                          />
                        </div>
                      )}
                      {alertDraft.cadence === "instant" && (
                        <>
                          <div>
                            <label className="field-label" htmlFor="alert-quiet-start">
                              Quiet start
                            </label>
                            <input
                              id="alert-quiet-start"
                              type="time"
                              className="text-input"
                              style={{ marginBottom: 0 }}
                              value={alertDraft.quietStart}
                              onChange={(e) =>
                                setAlertDraft((prev) => ({
                                  ...prev,
                                  quietStart: e.target.value || "22:00",
                                }))
                              }
                            />
                          </div>
                          <div>
                            <label className="field-label" htmlFor="alert-quiet-end">
                              Quiet end
                            </label>
                            <input
                              id="alert-quiet-end"
                              type="time"
                              className="text-input"
                              style={{ marginBottom: 0 }}
                              value={alertDraft.quietEnd}
                              onChange={(e) =>
                                setAlertDraft((prev) => ({
                                  ...prev,
                                  quietEnd: e.target.value || "08:00",
                                }))
                              }
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ marginBottom: "14px" }}>
                    <span className="field-label" style={{ marginTop: 0 }}>
                      3. Alert style (never exposes repo names)
                    </span>
                    <div className="alert-choice-grid">
                      <button
                        type="button"
                        id="alert-style-whisper"
                        className={`alert-choice-btn ${
                          alertDraft.style === "whisper" ? "active" : ""
                        }`}
                        onClick={() => setAlertDraft((prev) => ({ ...prev, style: "whisper" }))}
                      >
                        <span className="alert-choice-title">Whisper (default)</span>
                        <span className="alert-choice-desc">Private — catch count only</span>
                      </button>
                      <button
                        type="button"
                        id="alert-style-preview"
                        className={`alert-choice-btn ${
                          alertDraft.style === "preview" ? "active" : ""
                        }`}
                        onClick={() => setAlertDraft((prev) => ({ ...prev, style: "preview" }))}
                      >
                        <span className="alert-choice-title">Preview</span>
                        <span className="alert-choice-desc">Includes 1-line framing</span>
                      </button>
                    </div>
                  </div>

                  <div style={{ marginBottom: "14px" }}>
                    <span className="field-label" style={{ marginTop: 0 }}>
                      4. Popup size
                    </span>
                    <div className="alert-choice-grid-3">
                      {(
                        [
                          { value: "compact", title: "Compact", desc: "380×520" },
                          { value: "standard", title: "Standard", desc: "440×640" },
                          { value: "expanded", title: "Expanded", desc: "560×760" },
                        ] as const
                      ).map((sz) => (
                        <button
                          key={sz.value}
                          type="button"
                          id={`alert-size-${sz.value}`}
                          className={`alert-choice-btn ${
                            alertDraft.size === sz.value ? "active" : ""
                          }`}
                          onClick={() => setAlertDraft((prev) => ({ ...prev, size: sz.value }))}
                        >
                          <span className="alert-choice-title">{sz.title}</span>
                          <span className="alert-choice-desc">{sz.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  id="save-alerts-btn"
                  type="button"
                  className="btn btn-primary"
                  disabled={savingAlerts || testingAlert}
                  onClick={handleSaveAlerts}
                >
                  {savingAlerts ? "Saving..." : "Save Alert Settings"}
                </button>
                <button
                  id="test-alert-btn"
                  type="button"
                  className="btn"
                  disabled={savingAlerts || testingAlert}
                  onClick={handleSendTestAlert}
                >
                  {testingAlert ? "Opening..." : "Send test alert"}
                </button>
              </div>

              {alertNotice && (
                <p
                  id="alert-notice"
                  style={{ margin: "10px 0 0 0", fontSize: "12.5px", color: "var(--accent-sage)" }}
                >
                  {alertNotice}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="panel-surface">
          <button
            id="bridge-setup-toggle"
            className="restraint-toggle"
            onClick={() => setBridgeOpen((v) => !v)}
            aria-expanded={bridgeOpen}
          >
            <div>
              <h2 className="section-heading" style={{ fontSize: "17px", margin: 0 }}>
                Local Chrome Bridge (Claude.ai, ChatGPT, Replit)
              </h2>
              <p className="mirror-session-ref" style={{ margin: "2px 0 0 0" }}>
                1-click browser capture straight to localhost — zero cloud servers
              </p>
            </div>
            <span className="btn btn-ghost">{bridgeOpen ? "Hide" : "Open"}</span>
          </button>

          {bridgeOpen && (
            <div style={{ marginTop: "14px", fontSize: "13px", color: "var(--ink-secondary)" }}>
              <p style={{ marginTop: 0 }}>
                Load <code>apps/extension</code> unpacked in Chrome/Arc (<code>chrome://extensions</code> → Developer mode → Load unpacked) and paste this ingest-only pairing token once:
              </p>
              {bridgeToken && (
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "10px" }}>
                  <code className="code-block" style={{ margin: 0, padding: "6px 10px", flex: "1 1 200px" }}>
                    {bridgeToken}
                  </code>
                  <button className="btn" type="button" onClick={handleCopyBridgeToken}>
                    {copiedBridge ? "Copied" : "Copy Token"}
                  </button>
                  <button className="btn btn-ghost" type="button" onClick={handleRotateBridgeToken}>
                    Rotate
                  </button>
                </div>
              )}
              <p style={{ margin: 0, fontSize: "12px", color: "var(--ink-muted)" }}>
                Least-privilege token: can send new chats to your local mirror and read unread count, but can never read past transcripts or modify settings.
              </p>
            </div>
          )}
        </div>

        <div className="panel-surface">
          <button
            id="dev-setup-toggle"
            className="restraint-toggle"
            onClick={() => setDevSetupOpen((v) => !v)}
            aria-expanded={devSetupOpen}
          >
            <div>
              <h2 className="section-heading" style={{ fontSize: "17px", margin: 0 }}>
                Claude Code &amp; Codex Background Companion
              </h2>
              <p className="mirror-session-ref" style={{ margin: "2px 0 0 0" }}>
                Auto-scans local logs with verbatim diffs and quiet OS alerts
              </p>
            </div>
            <span className="btn btn-ghost">{devSetupOpen ? "Hide" : "Open"}</span>
          </button>

          {devSetupOpen && (
            <div style={{ marginTop: "14px", fontSize: "13px", color: "var(--ink-secondary)" }}>
              <p style={{ marginTop: 0 }}>
                Reads <code>~/.claude/projects</code> and <code>~/.codex/sessions</code> read-only, extracts verbatim edits, skips automated subagents, and watermarks scanned files.
              </p>
              {localFiles.length > 0 ? (
                <div style={{ marginBottom: "14px" }}>
                  <p style={{ margin: "0 0 10px 0", color: "var(--ink-primary)" }}>
                    Found <strong>{localFiles.length}</strong> local session file(s).
                  </p>
                  <button
                    id="scan-local-btn"
                    className="btn"
                    disabled={busy}
                    onClick={handleScanLocal}
                  >
                    Scan New Local Sessions
                  </button>
                </div>
              ) : (
                <p style={{ color: "var(--ink-muted)" }}>
                  No local session logs found yet in <code>~/.claude/projects</code> or <code>~/.codex/sessions</code>.
                </p>
              )}

              <p style={{ margin: "12px 0 4px 0", fontWeight: 500, color: "var(--ink-primary)" }}>
                Single-process companion &amp; login autostart:
              </p>
              <pre className="code-block">{`npm run companion\nnpm run tacitia -- autostart --install\nnpm run tacitia -- morning`}</pre>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
