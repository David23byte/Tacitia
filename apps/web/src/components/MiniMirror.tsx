import { useEffect, useMemo, useState } from "react";
import type { CausalCatch, TacitiaState } from "@tacitia/core";
import { api } from "../api";
import { MirrorCard } from "./MirrorCard";

/**
 * Phase B Mini-Mirror: the bottom-right popup.
 * Opens as a small heads-up, expands in place for the 20-second Predict -> Reveal -> Save Rule loop,
 * then closes itself. Phase A wraps this exact component in a native tray app.
 */

// Mirrors ALERT_WINDOW_SIZES in @tacitia/core (core's runtime code can't be bundled into the browser).
const CARD_SIZES = {
  compact: { width: 380, height: 520 },
  standard: { width: 440, height: 640 },
  expanded: { width: 560, height: 760 },
} as const;
const EDGE_MARGIN = 12;

type Size = keyof typeof CARD_SIZES;
type Phase = "loading" | "heads_up" | "card" | "done" | "empty" | "error";

function isUnread(c: CausalCatch): boolean {
  return !c.dismissed && c.microUnit.answeredIndex === undefined && !c.microUnit.uncertainRevealed;
}

function placeBottomRight(width?: number, height?: number) {
  try {
    if (width && height) window.resizeTo(width, height);
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    const left = (s.availLeft ?? 0) + s.availWidth - (width ?? window.outerWidth) - EDGE_MARGIN;
    const top = (s.availTop ?? 0) + s.availHeight - (height ?? window.outerHeight) - EDGE_MARGIN;
    window.moveTo(Math.max(s.availLeft ?? 0, left), Math.max(s.availTop ?? 0, top));
  } catch {
    // Regular browser tabs ignore resize/move; that's fine.
  }
}

function closeSoon(ms = 0) {
  setTimeout(() => window.close(), ms);
}

export function MiniMirror() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const isDemo = params.get("demo") === "1";
  const size: Size = (["compact", "standard", "expanded"] as const).includes(params.get("size") as Size)
    ? (params.get("size") as Size)
    : "standard";
  const style = params.get("style") === "preview" ? "preview" : "whisper";
  const scope = isDemo ? "demo" : "personal";

  const [phase, setPhase] = useState<Phase>("loading");
  const [state, setState] = useState<TacitiaState | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "Tacitia";
    placeBottomRight();
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    api
      .reportScreen({
        availLeft: s.availLeft ?? 0,
        availTop: s.availTop ?? 0,
        availWidth: s.availWidth,
        availHeight: s.availHeight,
      })
      .catch(() => undefined);

    (async () => {
      try {
        const env = await api.getState();
        let scoped = isDemo ? env.demoState : env.personalState;
        if (isDemo && scoped.catches.filter(isUnread).length === 0) {
          scoped = (await api.resetDemo()).demoState;
        }
        const unread = scoped.catches.filter(isUnread);
        setState(scoped);
        setQueue(unread.map((c) => c.id));
        setPhase(unread.length > 0 ? "heads_up" : "empty");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't reach Tacitia.");
        setPhase("error");
      }
    })();
  }, [isDemo]);

  useEffect(() => {
    if (phase === "empty") closeSoon(2500);
    if (phase === "done") closeSoon(1800);
  }, [phase]);

  const applyUpdate = (res: { demoState?: TacitiaState; personalState?: TacitiaState }) => {
    const next = isDemo ? res.demoState : res.personalState;
    if (next) setState(next);
  };

  const current = state?.catches.find((c) => c.id === queue[index]);
  const concept = current ? state?.concepts.find((k) => k.slug === current.conceptSlug) : undefined;
  const currentRevealed = Boolean(
    current && (current.microUnit.answeredIndex !== undefined || current.microUnit.uncertainRevealed)
  );

  const start = () => {
    setPhase("card");
    placeBottomRight(CARD_SIZES[size].width, CARD_SIZES[size].height);
  };

  const later = async () => {
    if (!isDemo) await api.snoozeAlerts(60).catch(() => undefined);
    closeSoon();
  };

  const next = () => {
    if (index + 1 < queue.length) setIndex(index + 1);
    else setPhase("done");
  };

  const countLine = queue.length === 1 ? "1 new catch ready" : `${queue.length} new catches ready`;
  const firstCatch = state?.catches.find((c) => c.id === queue[0]);

  return (
    <div className={`mini-shell mini-size-${size}`}>
      <header className="mini-header">
        <div className="mini-brand">
          <span className="mini-logo">T</span>
          <span>Tacitia</span>
          {phase === "card" && queue.length > 0 && (
            <span className="mini-progress">
              {index + 1} of {queue.length}
            </span>
          )}
          {isDemo && <span className="mini-progress">· test</span>}
        </div>
        <div className="mini-header-actions">
          {(phase === "heads_up" || phase === "card") && (
            <button className="btn btn-ghost mini-small-btn" onClick={later}>
              Later
            </button>
          )}
          <button className="btn btn-ghost mini-small-btn" onClick={() => closeSoon()} aria-label="Close">
            ✕
          </button>
        </div>
      </header>

      {phase === "loading" && <p className="mini-muted">Loading…</p>}

      {phase === "error" && (
        <div className="mini-center">
          <p className="mini-title">Tacitia isn&apos;t reachable</p>
          <p className="mini-muted">{error} Make sure the companion is running.</p>
        </div>
      )}

      {phase === "empty" && (
        <div className="mini-center">
          <p className="mini-title">All caught up</p>
          <p className="mini-muted">Nothing new right now.</p>
        </div>
      )}

      {phase === "heads_up" && (
        <div className="mini-heads-up">
          <p className="mini-title">{countLine}</p>
          <p className="mini-muted">
            {style === "preview" && firstCatch
              ? firstCatch.humanFraming
              : "About 20 seconds. Right here, no browser tab."}
          </p>
          <div className="mini-actions">
            <button className="btn btn-primary" onClick={start}>
              Start
            </button>
            <button className="btn" onClick={later}>
              Later
            </button>
          </div>
        </div>
      )}

      {phase === "card" && current && (
        <div className="mini-card-area">
          <MirrorCard
            item={current}
            concept={concept}
            onAnswer={async (id, idx) => applyUpdate(await api.answerMicroUnit(id, idx, scope))}
            onUncertainReveal={async (id) => applyUpdate(await api.markUncertainReveal(id, scope))}
            onSaveRule={async (slug) => applyUpdate(await api.exportConceptRule(slug, scope))}
            onDismiss={async (id) => {
              applyUpdate(await api.dismissCatch(id, scope));
              next();
            }}
          />
          {currentRevealed && (
            <div className="mini-actions mini-footer">
              <button className="btn btn-primary" onClick={next}>
                {index + 1 < queue.length ? "Next" : "Done"}
              </button>
            </div>
          )}
        </div>
      )}

      {phase === "done" && (
        <div className="mini-center">
          <p className="mini-title">All caught up</p>
          <p className="mini-muted">See you at your next check-in.</p>
        </div>
      )}
    </div>
  );
}
