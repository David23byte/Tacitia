import { useEffect, useRef, useState } from "react";
import type { ConceptRecord, ProviderStatus, TacitiaState } from "@tacitia/core";
import { api } from "./api";
import { EvidencePanel } from "./components/EvidencePanel";
import { IngestPanel } from "./components/IngestPanel";
import { MirrorCard } from "./components/MirrorCard";
import { PinDrawer } from "./components/PinDrawer";
import { RestraintLog } from "./components/RestraintLog";

type ActiveTab = "mirror" | "field_guide" | "ingest";
type ViewScope = "demo" | "personal";

interface ToastMessage {
  kind: "success" | "info" | "error";
  text: string;
}

export function App() {
  const [personalState, setPersonalState] = useState<TacitiaState | null>(null);
  const [demoState, setDemoState] = useState<TacitiaState | null>(null);
  const [viewScope, setViewScope] = useState<ViewScope>("demo");
  const [provider, setProvider] = useState<ProviderStatus>({
    activeProvider: null,
    configuredProviders: [],
    customBaseUrls: {},
  });
  const [tab, setTab] = useState<ActiveTab>("mirror");
  const [pinDrawerOpen, setPinDrawerOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const autoScannedRef = useRef(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    api
      .getState()
      .then((res) => {
        setPersonalState(res.personalState);
        setDemoState(res.demoState);
        setProvider(res.provider);
        // Automatically open in Personal mode if the user already has real sessions
        if (res.personalState.sessions.length > 0) {
          setViewScope("personal");
        }
      })
      .catch((err) => {
        setFatalError(
          err instanceof Error ? err.message : "Could not reach local Tacitia API."
        );
      });
  }, []);

  // Quiet, watermarked auto-scan on personal mode open when an LLM provider is configured
  useEffect(() => {
    if (viewScope !== "personal" || !provider.activeProvider || autoScannedRef.current) return;
    autoScannedRef.current = true;
    api
      .scanLocalSessions()
      .then((res) => {
        if (res.scannedCount > 0) {
          setPersonalState(res.personalState);
          const newCatches = res.results.filter((r) => r.status === "analyzed").length;
          if (newCatches > 0) {
            setToast({
              kind: "success",
              text: `Auto-scanned local Claude Code / Codex logs: ${newCatches} new catch${newCatches === 1 ? "" : "es"}.`,
            });
          }
        }
      })
      .catch(() => {
        // Silent background scan failure — user can still scan manually in Settings
      });
  }, [viewScope, provider.activeProvider]);

  if (fatalError) {
    return (
      <div className="main-container">
        <div className="status-notice error">{fatalError}</div>
      </div>
    );
  }

  const activeState = viewScope === "demo" ? demoState : personalState;

  if (!activeState || !personalState || !demoState) {
    return (
      <div className="main-container">
        <p className="page-subtitle">Loading your Morning Mirror...</p>
      </div>
    );
  }

  const activeCatches = activeState.catches.filter((c) => !c.dismissed);
  const silentSessions = activeState.sessions.filter(
    (s) => s.restraint.verdict !== "analyze"
  );
  const pinnedConcepts = activeState.concepts.filter((c) => c.status === "pinned");
  const fieldGuideCount = activeState.concepts.length;
  const conceptMap = new Map(activeState.concepts.map((c) => [c.slug, c]));

  const applyScopedUpdate = (res: {
    demoState?: TacitiaState;
    personalState?: TacitiaState;
  }) => {
    if (res.demoState) setDemoState(res.demoState);
    if (res.personalState) setPersonalState(res.personalState);
  };

  const handleAnswer = async (microUnitId: string, selectedIndex: number) => {
    const res = await api.answerMicroUnit(microUnitId, selectedIndex, viewScope);
    applyScopedUpdate(res);
  };

  const handleUncertainReveal = async (microUnitId: string) => {
    const res = await api.markUncertainReveal(microUnitId, viewScope);
    applyScopedUpdate(res);
  };

  const handleSaveRule = async (slug: string, _ruleText: string) => {
    const res = await api.exportConceptRule(slug, viewScope);
    applyScopedUpdate(res);
    setToast({
      kind: "success",
      text: "Saved to Field Guide and copied for CLAUDE.md / .cursorrules.",
    });
  };

  const handleConceptStatus = async (slug: string, status: ConceptRecord["status"]) => {
    const res = await api.setConceptStatus(slug, status, viewScope);
    applyScopedUpdate(res);
  };

  const handleDismiss = async (catchId: string) => {
    const res = await api.dismissCatch(catchId, viewScope);
    applyScopedUpdate(res);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <span className="brand-mark">Tacitia</span>
            <span className="brand-tagline">Language is leverage</span>
          </div>

          <nav className="nav-tabs" aria-label="Primary navigation">
            <button
              id="tab-mirror"
              className={`nav-tab ${tab === "mirror" ? "active" : ""}`}
              onClick={() => setTab("mirror")}
            >
              Mirror ({activeCatches.length})
            </button>
            <button
              id="tab-field-guide"
              className={`nav-tab ${tab === "field_guide" ? "active" : ""}`}
              onClick={() => setTab("field_guide")}
            >
              Field Guide ({fieldGuideCount})
            </button>
          </nav>

          <div className="topbar-actions">
            <button
              id="tab-ingest"
              className={`btn ${tab === "ingest" ? "btn-pin-active" : ""}`}
              onClick={() => setTab(tab === "ingest" ? "mirror" : "ingest")}
            >
              Add &amp; Settings
            </button>
            <button
              id="theme-toggle-btn"
              className="btn btn-ghost"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label="Toggle color theme"
            >
              {theme === "light" ? "Dark" : "Light"}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {toast && (
          <div
            id="global-toast"
            className={`status-notice ${toast.kind === "info" ? "" : toast.kind}`}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <span>{toast.text}</span>
            <button
              className="btn btn-ghost"
              style={{ padding: "2px 6px", fontSize: "12px" }}
              onClick={() => setToast(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Quiet 1-line digest strip on Mirror so Catch #1 owns the viewport */}
        {tab === "mirror" ? (
          <div
            className="toolbar"
            style={{
              paddingBottom: "14px",
              borderBottom: "1px solid var(--border-subtle)",
              marginBottom: "22px",
            }}
          >
            <div style={{ display: "flex", alignItems: "baseline", gap: "12px", flexWrap: "wrap" }}>
              <h1
                className="page-title"
                style={{ fontSize: "24px", margin: 0, lineHeight: 1.2 }}
              >
                Morning Mirror
              </h1>
              <span style={{ fontSize: "13.5px", color: "var(--ink-secondary)" }}>
                {activeCatches.length} catch{activeCatches.length === 1 ? "" : "es"} from{" "}
                {activeState.sessions.length} session{activeState.sessions.length === 1 ? "" : "s"} ·{" "}
                {silentSessions.length} stayed silent
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              {viewScope === "demo" ? (
                <button
                  id="use-personal-btn"
                  className="btn"
                  onClick={() => {
                    setViewScope("personal");
                    if (personalState.sessions.length === 0) setTab("ingest");
                  }}
                >
                  Replay Demo · Use My Logs
                </button>
              ) : (
                <button
                  id="view-demo-btn"
                  className="btn"
                  onClick={() => setViewScope("demo")}
                >
                  My Logs · View Replay Demo
                </button>
              )}
            </div>
          </div>
        ) : (
          <section className="page-header">
            <div>
              <h1 className="page-title">
                {tab === "field_guide" ? "Field Guide" : "Add Transcript & Settings"}
              </h1>
              <p className="page-subtitle">
                {tab === "field_guide"
                  ? "Starts empty and grows only from real session friction — active guardrails, internalized concepts, and rework trajectory without letter grades."
                  : "Analyze your Claude Code, Codex, Claude.ai, or ChatGPT sessions privately on your computer with automatic secret redaction."}
              </p>
            </div>
          </section>
        )}

        {tab === "mirror" && (
          <>
            {activeCatches.length === 0 ? (
              <div className="empty-state">
                <h2 className="section-heading" style={{ fontSize: "20px" }}>
                  Nothing demanding your attention right now
                </h2>
                <p
                  className="section-desc"
                  style={{ maxWidth: "460px", margin: "8px auto 18px" }}
                >
                  Scan local Claude Code / Codex logs or paste a Claude.ai chat to run Tacitia&apos;s Restraint Gate and Causal Mirror.
                </p>
                <button className="btn btn-primary" onClick={() => setTab("ingest")}>
                  Add Transcript or Scan Local Logs
                </button>
              </div>
            ) : (
              <div className="mirror-stack">
                {activeCatches.map((item) => (
                  <MirrorCard
                    key={item.id}
                    item={item}
                    concept={conceptMap.get(item.conceptSlug)}
                    onAnswer={handleAnswer}
                    onUncertainReveal={handleUncertainReveal}
                    onSaveRule={handleSaveRule}
                    onDismiss={handleDismiss}
                  />
                ))}
              </div>
            )}

            <RestraintLog silentSessions={silentSessions} />
          </>
        )}

        {tab === "field_guide" && (
          <EvidencePanel
            state={activeState}
            onUpdateConceptStatus={handleConceptStatus}
          />
        )}

        {tab === "ingest" && (
          <IngestPanel
            provider={provider}
            onPersonalUpdated={(nextPersonal, nextToast, switchToMirror) => {
              setPersonalState(nextPersonal);
              setViewScope("personal");
              setToast(nextToast);
              if (switchToMirror) setTab("mirror");
            }}
            onProviderUpdated={(nextProvider, text) => {
              setProvider(nextProvider);
              setToast({ kind: "success", text });
            }}
          />
        )}
      </main>

      <PinDrawer
        open={pinDrawerOpen}
        pinnedConcepts={pinnedConcepts}
        onClose={() => setPinDrawerOpen(false)}
        onUpdateStatus={handleConceptStatus}
      />
    </div>
  );
}
