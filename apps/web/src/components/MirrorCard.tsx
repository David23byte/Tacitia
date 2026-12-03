import { useState } from "react";
import type { CausalCatch, ConceptRecord } from "@tacitia/core";

interface MirrorCardProps {
  item: CausalCatch;
  concept?: ConceptRecord;
  onAnswer: (microUnitId: string, selectedIndex: number) => void;
  onTogglePin: (slug: string, nextStatus: ConceptRecord["status"]) => void;
  onDismiss: (catchId: string) => void;
}

/**
 * Predict-Then-Reveal Causal Mirror Card:
 * - Pre-reveal shows only your framing, raw transcript quote, and the 20s Rep
 *   (plus a quiet "Skip to takeaway" link) so the concept name and explanation
 *   never spoil active recall.
 * - Post-reveal unlocks the concept title, AI behavior/complicity, leverage concept,
 *   rationale, and a single Pin Rule CTA.
 */
export function MirrorCard({
  item,
  concept,
  onAnswer,
  onTogglePin,
  onDismiss,
}: MirrorCardProps) {
  const [skippedToTakeaway, setSkippedToTakeaway] = useState(false);

  const isPinned = concept?.status === "pinned";
  const isInternalized = concept?.status === "internalized";
  const answered = item.microUnit.answeredIndex !== undefined;
  const revealed = answered || skippedToTakeaway;
  const isCorrect = answered && item.microUnit.answeredIndex === item.microUnit.correctIndex;

  return (
    <article className="mirror-card" id={`mirror-card-${item.id}`}>
      <div className="mirror-card-top">
        <div>
          <div className="mirror-meta-row">
            {item.isAiComplicity && (
              <span className="tag tag-complicity">AI Complicity</span>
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

      {/* Step 01 + Raw Evidence always shown upfront without spoiling the concept */}
      <div style={{ marginBottom: "14px" }}>
        <span className="causal-step-label">01 · Your Framing</span>
        <p className="causal-step-body" style={{ marginTop: "4px" }}>
          {item.humanFraming}
        </p>
      </div>

      <div className="evidence-quote">{item.evidenceExcerpt}</div>

      {/* 20-Second Active Recall Rep (shown before revealing 02 & 03) */}
      <div className="micro-unit">
        <div className="micro-unit-head">
          <span className="micro-unit-kicker">20s Rep</span>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {answered && (
              <span className={`tag ${isCorrect ? "tag-sage" : "tag-complicity"}`}>
                {isCorrect ? "Sharp instinct" : "Worth pinning"}
              </span>
            )}
            {!revealed && (
              <button
                id={`skip-rep-${item.id}`}
                className="btn btn-ghost"
                style={{ padding: "2px 6px", fontSize: "12px" }}
                onClick={() => setSkippedToTakeaway(true)}
              >
                Skip to takeaway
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
            <div
              className="causal-chain"
              style={{
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                marginTop: "6px",
                marginBottom: "12px",
                paddingTop: "12px",
                paddingBottom: "12px",
              }}
            >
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

            <div className="pinnable-rule-box">
              <span>
                <strong>Rule:</strong> {item.microUnit.pinnableRule}
              </span>
              {!isInternalized && (
                <button
                  id={`pin-btn-${item.conceptSlug}`}
                  className={`btn ${isPinned ? "btn-pin-active" : ""}`}
                  onClick={() =>
                    onTogglePin(item.conceptSlug, isPinned ? "encountered" : "pinned")
                  }
                >
                  {isPinned ? "Pinned" : "Pin Rule"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
