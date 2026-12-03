import { useEffect, useState } from "react";
import type { ConceptRecord, ProviderStatus, TacitiaState } from "@tacitia/core";
import { api } from "./api";
import { EvidencePanel } from "./components/EvidencePanel";
import { IngestPanel } from "./components/IngestPanel";
import { MirrorCard } from "./components/MirrorCard";
import { PinDrawer } from "./components/PinDrawer";
import { RestraintLog } from "./components/RestraintLog";

type ActiveTab = "mirror" | "evidence" | "ingest";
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
  const internalizedCount = activeState.concepts.filter(
    (c) => c.status === "internalized"
  ).length;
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
              Morning Mirror ({activeCatches.length})
            </button>
            <button
              id="tab-evidence"
              className={`nav-tab ${tab === "evidence" ? "active" : ""}`}
              onClick={() => setTab("evidence")}
            >
              Evidence ({internalizedCount})
            </button>
            <button
              id="tab-ingest"
              className={`nav-tab ${tab === "ingest" ? "active" : ""}`}
              onClick={() => setTab("ingest")}
            >
              Add Transcript
            </button>
          </nav>

          <div className="topbar-actions">
            <button
              id="open-pins-btn"
              className={`btn ${pinnedConcepts.length > 0 ? "btn-pin-active" : ""}`}
              onClick={() => setPinDrawerOpen(true)}
            >
              Active Rules ({pinnedConcepts.length})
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
                  Replay Demo · Use My Own Sessions
                </button>
              ) : (
                <button
                  id="view-demo-btn"
                  className="btn"
                  onClick={() => setViewScope("demo")}
                >
                  Personal · View Replay Demo
                </button>
              )}
            </div>
          </div>
        ) : (
          <section className="page-header">
            <div>
              <h1 className="page-title">
                {tab === "evidence" ? "Evidence of Improvement" : "Add a Transcript"}
              </h1>
              <p className="page-subtitle">
                {tab === "evidence"
                  ? "Observable proof that your language and engineering leverage are compounding — tracked through internalization and falling rework, never letter grades."
                  : "Analyze your own AI building and coding sessions locally with automatic secret redaction and strict restraint filtering."}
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
                  Add a messy Claude or ChatGPT transcript to run Tacitia&apos;s Restraint Gate and Causal Mirror.
                </p>
                <button className="btn btn-primary" onClick={() => setTab("ingest")}>
                  Add Transcript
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
                    onTogglePin={handleConceptStatus}
                    onDismiss={handleDismiss}
                  />
                ))}
              </div>
            )}

            <RestraintLog silentSessions={silentSessions} />
          </>
        )}

        {tab === "evidence" && (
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
