import type { ConceptRecord, ReworkTrendPoint, TacitiaState } from "@tacitia/core";

interface EvidencePanelProps {
  state: TacitiaState;
  onUpdateConceptStatus: (slug: string, status: ConceptRecord["status"]) => void;
}

function ReworkTrajectoryChart({ points }: { points: ReworkTrendPoint[] }) {
  if (points.length === 0) {
    return (
      <p className="section-desc" style={{ margin: 0 }}>
        Ingest sessions across multiple days to plot your rework trajectory.
      </p>
    );
  }

  const width = 460;
  const height = 190;
  const padX = 42;
  const padY = 24;
  const maxY = Math.max(6, ...points.map((p) => p.avgReworkTurns + 1));

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - (p.avgReworkTurns / maxY) * (height - padY * 2);
    return { ...p, x, y };
  });

  const polyline = coords.map((c) => `${c.x},${c.y}`).join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="chart-svg"
      role="img"
      aria-label="Average rework turns trajectory chart"
    >
      {[0, 2, 4, 6].map((tick) => {
        if (tick > maxY) return null;
        const y = height - padY - (tick / maxY) * (height - padY * 2);
        return (
          <g key={tick}>
            <line
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
            />
            <text
              x={padX - 10}
              y={y + 4}
              textAnchor="end"
              fontSize="11"
              fill="var(--ink-muted)"
              fontFamily="var(--font-mono)"
            >
              {tick}
            </text>
          </g>
        );
      })}

      {coords.length > 1 && (
        <polyline
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
      )}

      {coords.map((c) => (
        <g key={c.label}>
          <circle
            cx={c.x}
            cy={c.y}
            r="4.5"
            fill="var(--bg-surface)"
            stroke="var(--accent-primary)"
            strokeWidth="2.2"
          />
          <text
            x={c.x}
            y={c.y - 10}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="600"
            fill="var(--ink-primary)"
            fontFamily="var(--font-mono)"
          >
            {c.avgReworkTurns.toFixed(1)}
          </text>
          <text
            x={c.x}
            y={height - 4}
            textAnchor="middle"
            fontSize="11"
            fill="var(--ink-muted)"
          >
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function EvidencePanel({ state, onUpdateConceptStatus }: EvidencePanelProps) {
  const encountered = state.concepts.filter((c) => c.status === "encountered");
  const pinned = state.concepts.filter((c) => c.status === "pinned");
  const internalized = state.concepts.filter((c) => c.status === "internalized");

  return (
    <div>
      <section className="evidence-section">
        <h2 className="section-heading">Concept Internalization Trail</h2>
        <p className="section-desc">
          No school grades — concepts progress only from real session friction, voluntary pinning, and unprompted live application.
        </p>

        <div className="trail-grid">
          <div className="trail-col">
            <div className="trail-col-header">
              <span className="trail-col-title">Encountered</span>
              <span className="trail-count">{encountered.length}</span>
            </div>
            {encountered.length === 0 ? (
              <p className="mirror-session-ref">No unpinned concepts waiting.</p>
            ) : (
              encountered.map((c) => (
                <div key={c.slug} className="concept-item">
                  <h3 className="concept-item-name">{c.name}</h3>
                  <p className="concept-item-summary">{c.summary}</p>
                  <button
                    className="btn"
                    onClick={() => onUpdateConceptStatus(c.slug, "pinned")}
                  >
                    Pin for active work
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="trail-col">
            <div className="trail-col-header">
              <span className="trail-col-title">Active Guardrails</span>
              <span className="trail-count">{pinned.length}</span>
            </div>
            {pinned.length === 0 ? (
              <p className="mirror-session-ref">
                Save a rule from Today&apos;s Mirror to keep it in your Field Guide or paste into CLAUDE.md.
              </p>
            ) : (
              pinned.map((c) => (
                <div key={c.slug} className="concept-item">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "4px" }}>
                    <h3 className="concept-item-name" style={{ margin: 0 }}>{c.name}</h3>
                    {c.scaffoldExported && (
                      <span className="tag tag-sage">Guarded (CLAUDE.md)</span>
                    )}
                  </div>
                  <p className="concept-item-summary">{c.pinnableRule}</p>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      className="btn"
                      onClick={() => onUpdateConceptStatus(c.slug, "internalized")}
                    >
                      Mark Internalized
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => onUpdateConceptStatus(c.slug, "encountered")}
                    >
                      Retire Rule
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="trail-col">
            <div className="trail-col-header">
              <span className="trail-col-title">Internalized</span>
              <span className="trail-count">{internalized.length}</span>
            </div>
            {internalized.length === 0 ? (
              <p className="mirror-session-ref">
                Mark a rule Internalized once you apply it naturally without scaffolding.
              </p>
            ) : (
              internalized.map((c) => (
                <div key={c.slug} className="concept-item">
                  <h3 className="concept-item-name">{c.name}</h3>
                  {c.internalizationEvidence && (
                    <div className="concept-item-evidence">{c.internalizationEvidence}</div>
                  )}
                  <p className="concept-item-summary" style={{ marginBottom: 0 }}>
                    {c.summary}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {(state.reworkTrend.length > 0 || state.retiredPatterns.length > 0) && (
        <section className="evidence-two-col">
          <div className="panel-surface">
            <h2 className="section-heading">Rework Trajectory</h2>
            <p className="section-desc">
              Average corrective rework turns per multi-turn coding session. Lower means clearer upfront constraints and faster convergence.
            </p>
            <ReworkTrajectoryChart points={state.reworkTrend} />
          </div>

          {state.retiredPatterns.length > 0 && (
            <div className="panel-surface">
              <h2 className="section-heading">Retired Friction Patterns</h2>
              <p className="section-desc">
                Recurring blind spots fading from your recent transcripts.
              </p>
              {state.retiredPatterns.map((p) => (
                <div key={p.id} className="retired-row">
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: 500 }}>{p.name}</div>
                    <div style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>
                      {p.statusNote}
                    </div>
                  </div>
                  <span className="tag tag-sage" style={{ flexShrink: 0 }}>
                    {p.earlierCount} → {p.recentCount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {state.thenNowReplays.length > 0 && (
        <section className="evidence-section">
          <h2 className="section-heading">Then vs. Now Self-Replay</h2>
          <p className="section-desc">
            Side-by-side proof from your own words showing how sharper vocabulary and framing changed AI outcomes.
          </p>
          <div className="then-now-grid">
            {state.thenNowReplays.map((r) => (
              <div key={r.id} className="then-now-card">
                <div className="mirror-meta-row">
                  <span className="tag tag-sage">{r.conceptName}</span>
                </div>
                <div className="then-now-pair">
                  <div className="replay-box">
                    <span className="causal-step-label">Then · {r.thenDate}</span>
                    <p className="replay-prompt">&ldquo;{r.thenPrompt}&rdquo;</p>
                    <p className="replay-outcome">{r.thenOutcome}</p>
                  </div>
                  <div className="replay-box">
                    <span className="causal-step-label">Now · {r.nowDate}</span>
                    <p className="replay-prompt">&ldquo;{r.nowPrompt}&rdquo;</p>
                    <p className="replay-outcome">{r.nowOutcome}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
