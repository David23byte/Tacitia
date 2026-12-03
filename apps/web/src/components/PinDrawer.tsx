import { useState } from "react";
import type { ConceptRecord } from "@tacitia/core";

interface PinDrawerProps {
  open: boolean;
  pinnedConcepts: ConceptRecord[];
  onClose: () => void;
  onUpdateStatus: (slug: string, status: ConceptRecord["status"]) => void;
}

export function PinDrawer({
  open,
  pinnedConcepts,
  onClose,
  onUpdateStatus,
}: PinDrawerProps) {
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Pinned Rules">
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div>
            <h2 className="restraint-title" style={{ fontSize: "20px" }}>
              Active Rules ({pinnedConcepts.length})
            </h2>
            <p className="mirror-session-ref" style={{ margin: "2px 0 0 0" }}>
              Voluntary rules kept close while you build — graduate them once automatic.
            </p>
          </div>
          <button id="close-pin-drawer" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        {pinnedConcepts.length === 0 ? (
          <p className="section-desc">
            No pinned rules yet. Pin any concept from Today&apos;s Mirror to keep its 1-line steering rule one click away.
          </p>
        ) : (
          pinnedConcepts.map((c) => (
            <div key={c.slug} className="panel-surface" style={{ padding: "16px" }}>
              <div className="mirror-meta-row">
                <span className="tag tag-pin">Pinned</span>
              </div>
              <h3 className="concept-item-name" style={{ marginTop: "4px" }}>
                {c.name}
              </h3>
              <p className="concept-item-summary">{c.pinnableRule}</p>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  className="btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(c.pinnableRule);
                    setCopiedSlug(c.slug);
                    setTimeout(() => setCopiedSlug(null), 1500);
                  }}
                >
                  {copiedSlug === c.slug ? "Copied" : "Copy Rule"}
                </button>
                <button
                  className="btn"
                  onClick={() => onUpdateStatus(c.slug, "internalized")}
                >
                  Graduate → Internalized
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => onUpdateStatus(c.slug, "encountered")}
                >
                  Unpin
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
