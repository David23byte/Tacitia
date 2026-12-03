import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  TacitiaStateSchema,
  type CausalCatch,
  type ConceptRecord,
  type ScanWatermark,
  type SessionRecord,
  type TacitiaState,
} from "../types.js";
import type { TransferMatch } from "../analysis/transfer.js";
import { createEmptyPersonalState } from "../fixtures/sampleData.js";

export class CorruptStateError extends Error {
  readonly code = "CORRUPT_STATE";
  constructor(
    public readonly originalPath: string,
    public readonly quarantinePath: string,
    causeMessage: string
  ) {
    super(
      `Personal state file was unreadable and has been quarantined to ${quarantinePath} (${causeMessage}). Your backup is preserved.`
    );
    this.name = "CorruptStateError";
  }
}

export interface TacitiaStore {
  getState(): TacitiaState;
  withLock<T>(fn: () => Promise<T> | T): Promise<T>;
  recordAnalysis(params: {
    session: SessionRecord;
    causalCatch: CausalCatch | null;
    transfers: TransferMatch[];
    watermark?: ScanWatermark;
  }): TacitiaState;
  hasUnchangedWatermark(filePath: string, mtimeMs: number, contentHash: string): boolean;
  answerMicroUnit(microUnitId: string, selectedIndex: number): TacitiaState;
  setConceptStatus(
    slug: string,
    status: ConceptRecord["status"],
    evidence?: string
  ): TacitiaState;
  dismissCatch(catchId: string): TacitiaState;
  clearToPersonal(): TacitiaState;
}

/**
 * Local hardened JSON store (`state.json.<uuid>.tmp` -> atomic rename, 0600 perms)
 * strictly dedicated to personal user state (Demo Replay is served separately).
 * Quarantines corrupt files rather than silently overwriting user history.
 */
export class LocalJsonTacitiaStore implements TacitiaStore {
  private readonly filePath: string;
  private lockChain: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    let release!: () => void;
    const prev = this.lockChain;
    this.lockChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private ensureParentDir() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  private writeAtomic(state: TacitiaState): TacitiaState {
    const validated = TacitiaStateSchema.parse({
      ...state,
      mode: "personal",
      updatedAt: new Date().toISOString(),
    });
    this.ensureParentDir();
    const tmp = `${this.filePath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(validated, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });
    fs.renameSync(tmp, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // Windows chmod no-op
    }
    return validated;
  }

  getState(): TacitiaState {
    if (!fs.existsSync(this.filePath)) {
      return this.writeAtomic(createEmptyPersonalState());
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      return TacitiaStateSchema.parse(JSON.parse(raw));
    } catch (err) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const quarantinePath = `${this.filePath}.corrupt.${stamp}`;
      try {
        fs.renameSync(this.filePath, quarantinePath);
      } catch {
        // Leave original untouched if rename fails
      }
      throw new CorruptStateError(
        this.filePath,
        quarantinePath,
        err instanceof Error ? err.message : "unknown parse error"
      );
    }
  }

  hasUnchangedWatermark(filePath: string, mtimeMs: number, contentHash: string): boolean {
    const state = this.getState();
    return state.watermarks.some(
      (w) =>
        w.filePath === filePath &&
        (w.contentHash === contentHash || Math.abs(w.mtimeMs - mtimeMs) < 1)
    );
  }

  recordAnalysis(params: {
    session: SessionRecord;
    causalCatch: CausalCatch | null;
    transfers: TransferMatch[];
    watermark?: ScanWatermark;
  }): TacitiaState {
    const state = this.getState();
    const now = new Date().toISOString();

    const sessions = [
      params.session,
      ...state.sessions.filter((s) => s.id !== params.session.id),
    ];

    const catches = params.causalCatch
      ? [
          params.causalCatch,
          ...state.catches.filter((c) => c.id !== params.causalCatch!.id),
        ]
      : state.catches;

    const concepts = [...state.concepts];
    if (params.causalCatch) {
      const c = params.causalCatch;
      const idx = concepts.findIndex((item) => item.slug === c.conceptSlug);
      if (idx >= 0) {
        const existing = concepts[idx];
        const sourceSessionIds = existing.sourceSessionIds.includes(c.sessionId)
          ? existing.sourceSessionIds
          : [...existing.sourceSessionIds, c.sessionId];
        concepts[idx] = {
          ...existing,
          encounterCount: existing.encounterCount + 1,
          lastSeenAt: now,
          sourceSessionIds,
        };
      } else {
        concepts.unshift({
          slug: c.conceptSlug,
          name: c.conceptName,
          category: c.conceptCategory,
          summary: c.conceptSummary,
          pinnableRule: c.microUnit.pinnableRule,
          status: "encountered",
          encounterCount: 1,
          firstEncounteredAt: now,
          lastSeenAt: now,
          sourceSessionIds: [c.sessionId],
        });
      }
    }

    for (const transfer of params.transfers) {
      const idx = concepts.findIndex((item) => item.slug === transfer.conceptSlug);
      if (idx >= 0 && concepts[idx].status !== "internalized") {
        concepts[idx] = {
          ...concepts[idx],
          status: "internalized",
          internalizedAt: now,
          lastSeenAt: now,
          internalizationEvidence: `Observed unprompted in "${params.session.title}": "${transfer.evidenceQuote}"`,
        };
      }
    }

    const watermarks = params.watermark
      ? [
          params.watermark,
          ...state.watermarks.filter((w) => w.filePath !== params.watermark!.filePath),
        ]
      : state.watermarks;

    let reworkTrend = state.reworkTrend;
    if (sessions.length > 0) {
      const totalRework = sessions.reduce((acc, s) => acc + s.reworkCount, 0);
      const silentCount = sessions.filter((s) => s.restraint.verdict !== "analyze").length;
      reworkTrend = [
        {
          label: "Current",
          avgReworkTurns: Number((totalRework / sessions.length).toFixed(2)),
          sessionsAnalyzed: sessions.length,
          silenceRatePct: Math.round((silentCount / sessions.length) * 100),
        },
      ];
    }

    return this.writeAtomic({
      ...state,
      sessions,
      catches,
      concepts,
      reworkTrend,
      watermarks,
    });
  }

  answerMicroUnit(microUnitId: string, selectedIndex: number): TacitiaState {
    const state = this.getState();
    const now = new Date().toISOString();
    const catches = state.catches.map((c) => {
      if (c.microUnit.id !== microUnitId) return c;
      return {
        ...c,
        microUnit: {
          ...c.microUnit,
          answeredIndex: selectedIndex,
          answeredAt: now,
        },
      };
    });
    return this.writeAtomic({ ...state, catches });
  }

  setConceptStatus(
    slug: string,
    status: ConceptRecord["status"],
    evidence?: string
  ): TacitiaState {
    const state = this.getState();
    const now = new Date().toISOString();
    const concepts = state.concepts.map((c) => {
      if (c.slug !== slug) return c;
      return {
        ...c,
        status,
        lastSeenAt: now,
        pinnedAt: status === "pinned" ? now : c.pinnedAt,
        internalizedAt: status === "internalized" ? now : c.internalizedAt,
        internalizationEvidence:
          status === "internalized"
            ? evidence || c.internalizationEvidence || "Archived/graduated manually by user."
            : c.internalizationEvidence,
      };
    });
    return this.writeAtomic({ ...state, concepts });
  }

  dismissCatch(catchId: string): TacitiaState {
    const state = this.getState();
    const catches = state.catches.map((c) =>
      c.id === catchId ? { ...c, dismissed: true } : c
    );
    return this.writeAtomic({ ...state, catches });
  }

  clearToPersonal(): TacitiaState {
    return this.writeAtomic(createEmptyPersonalState());
  }
}
