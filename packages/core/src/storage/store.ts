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
  getState(nowMs?: number): TacitiaState;
  withLock<T>(fn: () => Promise<T> | T): Promise<T>;
  recordAnalysis(params: {
    session: SessionRecord;
    causalCatch: CausalCatch | null;
    transfers: TransferMatch[];
    watermark?: ScanWatermark;
  }): TacitiaState;
  hasUnchangedWatermark(filePath: string, mtimeMs: number, contentHash: string): boolean;
  answerMicroUnit(microUnitId: string, selectedIndex: number): TacitiaState;
  markUncertainReveal(microUnitId: string): TacitiaState;
  setConceptStatus(
    slug: string,
    status: ConceptRecord["status"],
    evidence?: string
  ): TacitiaState;
  markScaffoldExported(slug: string): TacitiaState;
  dismissCatch(catchId: string): TacitiaState;
  clearToPersonal(): TacitiaState;
}

const CORRUPT_BACKUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Purges expired raw diff bodies (7-day TTL) and verbatim excerpts (14-day TTL)
 * while retaining concept metadata, filePath, and diffAnnotation.
 */
export function purgeExpiredEphemeralData(state: TacitiaState, nowMs = Date.now()): {
  state: TacitiaState;
  changed: boolean;
} {
  let changed = false;
  const catches = state.catches.map((c) => {
    let next = c;
    if (
      c.citedEdit &&
      c.diffExpiresAt &&
      Date.parse(c.diffExpiresAt) <= nowMs &&
      (c.citedEdit.oldSnippet !== "" || c.citedEdit.newSnippet !== "")
    ) {
      changed = true;
      next = {
        ...next,
        citedEdit: {
          ...c.citedEdit,
          oldSnippet: "",
          newSnippet: "",
        },
      };
    }
    if (
      c.excerptExpiresAt &&
      Date.parse(c.excerptExpiresAt) <= nowMs &&
      c.evidenceExcerpt !== "[excerpt expired after 14-day privacy TTL]"
    ) {
      changed = true;
      next = {
        ...next,
        evidenceExcerpt: "[excerpt expired after 14-day privacy TTL]",
      };
    }
    return next;
  });

  return changed ? { state: { ...state, catches }, changed: true } : { state, changed: false };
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

  private pruneStaleCorruptBackups(nowMs = Date.now()) {
    const dir = path.dirname(this.filePath);
    const prefix = `${path.basename(this.filePath)}.corrupt.`;
    if (!fs.existsSync(dir)) return;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!name.startsWith(prefix)) continue;
        const full = path.join(dir, name);
        try {
          const stat = fs.statSync(full);
          if (nowMs - stat.mtimeMs > CORRUPT_BACKUP_TTL_MS) {
            fs.unlinkSync(full);
          }
        } catch {
          // Ignore individual stat/unlink races
        }
      }
    } catch {
      // Ignore directory read failures
    }
  }

  private writeAtomic(state: TacitiaState, nowMs = Date.now()): TacitiaState {
    const purged = purgeExpiredEphemeralData(state, nowMs).state;
    const validated = TacitiaStateSchema.parse({
      ...purged,
      mode: "personal",
      updatedAt: new Date(nowMs).toISOString(),
    });
    this.ensureParentDir();
    this.pruneStaleCorruptBackups(nowMs);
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

  getState(nowMs = Date.now()): TacitiaState {
    this.pruneStaleCorruptBackups(nowMs);
    if (!fs.existsSync(this.filePath)) {
      return this.writeAtomic(createEmptyPersonalState(), nowMs);
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      const parsed = TacitiaStateSchema.parse(JSON.parse(raw));
      const { state: purged, changed } = purgeExpiredEphemeralData(parsed, nowMs);
      if (changed) {
        return this.writeAtomic(purged, nowMs);
      }
      return purged;
    } catch (err) {
      const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, "-");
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
          scaffoldExported: false,
          correctPredictions: 0,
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
    let hitConceptSlug: string | null = null;

    const catches = state.catches.map((c) => {
      if (c.microUnit.id !== microUnitId) return c;
      const wasUnanswered = c.microUnit.answeredIndex === undefined;
      if (wasUnanswered && selectedIndex === c.microUnit.correctIndex) {
        hitConceptSlug = c.conceptSlug;
      }
      return {
        ...c,
        microUnit: {
          ...c.microUnit,
          answeredIndex: selectedIndex,
          answeredAt: now,
          uncertainRevealed: false,
        },
      };
    });

    const concepts = hitConceptSlug
      ? state.concepts.map((item) =>
          item.slug === hitConceptSlug
            ? { ...item, correctPredictions: (item.correctPredictions ?? 0) + 1 }
            : item
        )
      : state.concepts;

    return this.writeAtomic({ ...state, catches, concepts });
  }

  markUncertainReveal(microUnitId: string): TacitiaState {
    const state = this.getState();
    const now = new Date().toISOString();
    const catches = state.catches.map((c) => {
      if (c.microUnit.id !== microUnitId) return c;
      return {
        ...c,
        microUnit: {
          ...c.microUnit,
          uncertainRevealed: true,
          answeredAt: c.microUnit.answeredAt ?? now,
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

  markScaffoldExported(slug: string): TacitiaState {
    const state = this.getState();
    const now = new Date().toISOString();
    const concepts: ConceptRecord[] = state.concepts.map((c) => {
      if (c.slug !== slug) return c;
      const nextStatus: ConceptRecord["status"] =
        c.status === "internalized" ? "internalized" : "pinned";
      return {
        ...c,
        status: nextStatus,
        pinnedAt: c.pinnedAt ?? now,
        scaffoldExported: true,
        lastSeenAt: now,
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
