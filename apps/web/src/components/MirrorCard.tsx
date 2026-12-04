import { useState } from "react";
import type { CausalCatch, ConceptRecord } from "@tacitia/core";

interface MirrorCardProps {
  item: CausalCatch;
  concept?: ConceptRecord;
  onAnswer: (microUnitId: string, selectedIndex: number) => void;
  onUncertainReveal: (microUnitId: string) => void;
  onSaveRule: (slug: string, ruleText: string) => void;
  onDismiss: (catchId: string) => void;
}

function splitLines(snippet: string): string[] {
  return snippet
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim().length > 0)
    .slice(0, 8);
}

/**
 * V1.2a Locked 4-Zone Editorial + Terminal Causal Mirror Card:
 * 1. Symptom Header (1 line) + quiet metadata badge
 * 2. Evidence Receipt (1-line verbatim quote)
 * 3. Unspoiled Artifact Stage (deterministic file-touch strip when citedEdit exists,
 *    1-tap prediction + quiet "Not sure — show me") -> Verbatim Diff Reveal with
 *    auto-faded <=2 inline `// ←` glosses (silent after >=2 correct predictions)
 * 4. 10-Second Exit: source-matched Reality Check + copyable Save Rule (CLAUDE.md)
 */
export function MirrorCard({
  item,
  concept,
  onAnswer,
  onUncertainReveal,
  onSaveRule,
  onDismiss,
}: MirrorCardProps) {
  const [copiedRule, setCopiedRule] = useState(false);

  const isGuarded = Boolean(concept?.scaffoldExported);
  const isInternalized = concept?.status === "internalized";
  const answered = item.microUnit.answeredIndex !== undefined;
  const uncertain = Boolean(item.microUnit.uncertainRevealed);
  const revealed = answered || uncertain;
  const isCorrect = answered && item.microUnit.answeredIndex === item.microUnit.correctIndex;

  // Silently fade inline `// ←` diff glosses once the user has nailed >=2 predictions on this concept
  const showInlineGloss = (concept?.correctPredictions ?? 0) < 2 && Boolean(item.diffAnnotation);

  const hasLiveDiff = Boolean(
    item.citedEdit && (item.citedEdit.oldSnippet.trim() || item.citedEdit.newSnippet.trim())
  );
  const delLines = hasLiveDiff ? splitLines(item.citedEdit!.oldSnippet) : [];
  const addLines = hasLiveDiff ? splitLines(item.citedEdit!.newSnippet) : [];

  const handleSaveRuleClick = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`- ${item.microUnit.pinnableRule}`);
      }
      setCopiedRule(true);
      setTimeout(() => setCopiedRule(false), 2200);
    } catch {
      // Clipboard may be blocked in non-HTTPS test environments; still mark Guarded
    }
    onSaveRule(item.conceptSlug, item.microUnit.pinnableRule);
  };

  return (
    <article className="mirror-card" id={`mirror-card-${item.id}`}>
      {/* Zone 1 — Symptom Header */}
      <div className="mirror-card-top">
        <div>
          <div className="mirror-meta-row">
            {item.isAiComplicity && (
              <span className="tag tag-complicity">Hidden AI Shortcut</span>
            )}
            {isGuarded && !isInternalized && (
              <span className="tag tag-sage">Guarded (CLAUDE.md)</span>
            )}
            {isInternalized && <span className="tag tag-sage">Internalized</span>}
          </div>
          <h2 className="mirror-concept-title">
            {revealed ? item.conceptName : item.sessionTitle}
          </h2>
          {revealed && (
            <div className="mirror-session-ref">From session: {item.sessionTitle}</div>
          )}
        </div>

        <button
          id={`dismiss-btn-${item.id}`}
          className="btn btn-ghost"
          onClick={() => onDismiss(item.id)}
          title="Dismiss from today's mirror"
        >
          Dismiss
        </button>
      </div>

      {/* Zone 2 — Framing + 1-Line Verbatim Evidence Receipt */}
      <div style={{ marginBottom: "12px" }}>
        <span className="causal-step-label">01 · Your Framing</span>
        <p className="causal-step-body" style={{ marginTop: "4px" }}>
          {item.humanFraming}
        </p>
      </div>

      <div className="evidence-quote">{item.evidenceExcerpt}</div>

      {/* Zone 3 — Unspoiled Artifact Stage -> Verbatim Diff / Prose Reveal */}
      <div className="micro-unit">
        {item.filesTouched && item.filesTouched.length > 0 && !revealed && (
          <div className="file-strip" aria-label="Files touched during session">
            <span style={{ color: "var(--ink-muted)" }}>Files touched:</span>
            {item.filesTouched.slice(0, 4).map((f) => (
              <span
                key={f.filePath}
                className={`file-chip ${f.editCount === 0 ? "file-chip-muted" : ""}`}
              >
                <span>{f.filePath}</span>
                <span>
                  ({f.editCount === 0 ? "0 edits" : `${f.editCount} edit${f.editCount === 1 ? "" : "s"}`})
                </span>
              </span>
            ))}
          </div>
        )}

        <div className="micro-unit-head">
          <span className="micro-unit-kicker">20s Prediction</span>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {answered && (
              <span className={`tag ${isCorrect ? "tag-sage" : ""}`}>
                {isCorrect ? "Sharp instinct" : "Natural trap"}
              </span>
            )}
            {!revealed && (
              <button
                id={`skip-rep-${item.id}`}
                className="btn btn-ghost"
                style={{ padding: "2px 6px", fontSize: "12px" }}
                onClick={() => onUncertainReveal(item.microUnit.id)}
              >
                Not sure — show me
              </button>
            )}
          </div>
        </div>

        <p className="micro-unit-prompt">{item.microUnit.prompt}</p>

        <div className="choice-list">
          {item.microUnit.choices.map((choice, idx) => {
            const letter = String.fromCharCode(65 + idx);
            let cls = "choice-btn";
            if (revealed) {
              if (idx === item.microUnit.correctIndex) cls += " correct";
              else if (answered && idx === item.microUnit.answeredIndex) cls += " incorrect";
            }
            return (
              <button
                key={idx}
                id={`choice-${item.microUnit.id}-${idx}`}
                className={cls}
                disabled={revealed}
                onClick={() => onAnswer(item.microUnit.id, idx)}
              >
                <span className="choice-letter">{letter}.</span>
                <span>{choice}</span>
              </button>
            );
          })}
        </div>

        {revealed && (
          <div className="micro-rationale">
            {/* Verbatim Extracted Diff (Tab 1 only — zero synthesized fix code) */}
            {hasLiveDiff && item.citedEdit && (
              <div className="diff-panel" id={`diff-panel-${item.id}`}>
                <div className="diff-panel-header">
                  <strong>{item.citedEdit.filePath}</strong>
                  <span style={{ color: "var(--ink-muted)" }}>
                    Verbatim {item.citedEdit.toolName} · turn {item.citedEdit.turnIndex + 1}
                  </span>
                </div>
                <div className="diff-scroll">
                  {delLines.map((line, idx) => (
                    <div key={`d-${idx}`} className="diff-row diff-row-del">
                      <span className="diff-sign-del">-</span>
                      <span>{line}</span>
                    </div>
                  ))}
                  {addLines.map((line, idx) => (
                    <div key={`a-${idx}`} className="diff-row diff-row-add">
                      <span className="diff-sign-add">+</span>
                      <span>
                        {line}
                        {showInlineGloss && idx === addLines.length - 1 && (
                          <span className="diff-inline-gloss">
                            {" // ← "}
                            {item.diffAnnotation}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="causal-chain-reveal">
              <div className="causal-step">
                <span className="causal-step-label">02 · What the AI Did</span>
                <p className="causal-step-body">{item.aiBehavior}</p>
              </div>
              <div className="causal-step">
                <span className="causal-step-label">03 · Leverage Concept</span>
                <p className="causal-step-body">{item.conceptSummary}</p>
              </div>
            </div>

            <p style={{ margin: "0 0 10px 0" }}>
              <strong>Why:</strong> {item.microUnit.rationale}
            </p>

            {/* Zone 4 — 10-Second Exit: Reality Check + Copyable Save Rule */}
            {item.realityCheck && (
              <div className="reality-check-box">
                <strong>10s check:</strong> {item.realityCheck}
              </div>
            )}

            <div className="pinnable-rule-box">
              <span>
                <strong>Rule:</strong> {item.microUnit.pinnableRule}
              </span>
              {!isInternalized && (
                <button
                  id={`pin-btn-${item.conceptSlug}`}
                  className={`btn ${isGuarded ? "btn-pin-active" : ""}`}
                  onClick={handleSaveRuleClick}
                >
                  {copiedRule ? "Copied for CLAUDE.md" : isGuarded ? "Copy Rule Again" : "Save Rule"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
