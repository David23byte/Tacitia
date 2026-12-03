import { useState } from "react";
import type { SessionRecord } from "@tacitia/core";

const VERDICT_LABELS: Record<SessionRecord["restraint"]["verdict"], string> = {
  analyze: "Analyzed",
  silent_smooth: "Silent · Smooth Flow",
  silent_subagent: "Silent · Automated Subagent",
  silent_non_coding: "Silent · Outside Dev Scope",
  defer_acute_frustration: "Suppressed · Outage Cooling-Off",
};

interface RestraintLogProps {
  silentSessions: SessionRecord[];
}

export function RestraintLog({ silentSessions }: RestraintLogProps) {
  const [open, setOpen] = useState(false);

  if (silentSessions.length === 0) return null;

  return (
    <section className="restraint-section" aria-label="Restraint Log">
      <button
        id="restraint-log-toggle"
        className="restraint-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <div>
          <h2 className="restraint-title">
            Why Tacitia Stayed Silent ({silentSessions.length} session
            {silentSessions.length === 1 ? "" : "s"})
          </h2>
          <p className="mirror-session-ref" style={{ margin: "2px 0 0 0" }}>
            Restraint preserves focus — smooth runs, background subagents, and acute outages stay quiet.
          </p>
        </div>
        <span className="btn btn-ghost">{open ? "Hide" : "Inspect"}</span>
      </button>

      {open && (
        <div className="restraint-list">
          {silentSessions.map((session) => (
            <div key={session.id} className="restraint-row">
              <div>
                <h3 className="restraint-row-title">{session.title}</h3>
                <p className="restraint-row-reason">{session.restraint.reason}</p>
              </div>
              <span className="tag" style={{ flexShrink: 0 }}>
                {VERDICT_LABELS[session.restraint.verdict]}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
