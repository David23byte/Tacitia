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
/** A store lock held by a crashed process is treated as stale after this long. */
const STORE_LOCK_STALE_MS = 30_000;
/** How long a process waits for another process's store lock before giving up. */
const STORE_LOCK_TIMEOUT_MS = 10_000;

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
  /** Re-entrancy depth for the cross-process file lock (same instance only). */
  private fileLockDepth = 0;
  private fileLockToken: string | null = null;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private get lockFilePath(): string {
    return `${this.filePath}.lock`;
  }

  /**
   * Cross-process file lock (C3). The old `withLock()` only chained promises
   * inside one process, so the CLI and the companion server — separate
   * processes sharing one `state.json` — could both read-modify-write and
   * silently lose the other process's sessions/catches.
   *
   * The lock is an exclusive-create (`wx`) file next to `state.json`
   * holding `pid:uuid:timestamp`. A lock older than STORE_LOCK_STALE_MS is
   * treated as stale (crashed holder) and removed. Acquisition blocks the
   * calling thread briefly via Atomics.wait — store writes are milliseconds,
   * and contention is rare — so a waiting process reads fresh state after
   * the holder releases, instead of overwriting it.
   *
   * Re-entrant within one store instance: public methods that already hold
   * the lock (e.g. recordAnalysis -> getState) just increment the depth.
   */
  private acquireFileLockSync(timeoutMs = STORE_LOCK_TIMEOUT_MS): void {
    if (this.fileLockDepth > 0) {
      this.fileLockDepth += 1;
      return;
    }
    this.ensureParentDir();
    const token = `${process.pid}:${crypto.randomUUID()}:${Date.now()}`;
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try {
        const fd = fs.openSync(this.lockFilePath, "wx", 0o600);
        try {
          fs.writeFileSync(fd, token, "utf-8");
        } finally {
          fs.closeSync(fd);
        }
        this.fileLockDepth = 1;
        this.fileLockToken = token;
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code !== "EEXIST") throw err;
        // A stale lock (crashed holder) may be removed and retried.
        try {
          const content = fs.readFileSync(this.lockFilePath, "utf-8");
          const stamp = Number(content.split(":").pop());
          if (Number.isFinite(stamp) && Date.now() - stamp > STORE_LOCK_STALE_MS) {
            fs.unlinkSync(this.lockFilePath);
            continue;
          }
        } catch {
          // Lock vanished between checks; retry.
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error(
            `Timed out waiting for the Tacitia store lock (${this.lockFilePath}). ` +
              `Another Tacitia process may be writing, or a stale lock file needs removing.`
          );
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    }
  }

  private releaseFileLockSync(): void {
    if (this.fileLockDepth > 1) {
      this.fileLockDepth -= 1;
      return;
    }
    if (this.fileLockDepth === 0) return;
    this.fileLockDepth = 0;
    try {
      const content = fs.readFileSync(this.lockFilePath, "utf-8");
      // Only remove the lock if it is still ours.
      if (content === this.fileLockToken) fs.unlinkSync(this.lockFilePath);
    } catch {
      // Lock already gone (e.g. removed as stale); nothing to do.
    }
    this.fileLockToken = null;
  }

  /** Run `fn` while holding the cross-process file lock (re-entrant). */
  private withFileLock<T>(fn: () => T): T {
    this.acquireFileLockSync();
    try {
      return fn();
    } finally {
      this.releaseFileLockSync();
    }
  }

  async withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    let release!: () => void;
    const prev = this.lockChain;
    this.lockChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    // In-process chain + cross-process file lock: a caller holding withLock
    // now serialises against both same-process and other-process writers.
    // If acquiring the file lock throws (e.g. 10 s timeout), the chain
    // promise MUST still be released — otherwise every later withLock on
    // this instance would await a never-resolving promise forever.
    try {
      this.acquireFileLockSync();
    } catch (err) {
      release();
      throw err;
    }
    try {
      return await fn();
    } finally {
      this.releaseFileLockSync();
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
    // Held under the file lock: getState can write (create-on-missing and
    // TTL purge), so an unlocked read could race another process's write.
    // Re-entrant, so callers already inside withLock/recordAnalysis are fine.
    return this.withFileLock(() => this.getStateLocked(nowMs));
  }

  private getStateLocked(nowMs = Date.now()): TacitiaState {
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
    // C2: hash-only comparison. The old `|| mtime` shortcut treated a file
    // whose content changed but whose mtime was preserved (git checkout,
    // `cp -p`, restore from backup) as unchanged, so it was never
    // re-analysed. `mtimeMs` is kept in the signature for callers, but no
    // longer participates in the decision. The hash is already computed by
    // every caller, so this costs nothing.
    void mtimeMs;
    const state = this.getState();
    return state.watermarks.some(
      (w) => w.filePath === filePath && w.contentHash === contentHash
    );
  }

  recordAnalysis(params: {
    session: SessionRecord;
    causalCatch: CausalCatch | null;
    transfers: TransferMatch[];
    watermark?: ScanWatermark;
  }): TacitiaState {
    // The whole read-modify-write holds the file lock (C3), so a concurrent
    // CLI/server process cannot interleave and lose this write.
    return this.withFileLock(() => this.recordAnalysisLocked(params));
  }

  private recordAnalysisLocked(params: {
    session: SessionRecord;
    causalCatch: CausalCatch | null;
    transfers: TransferMatch[];
    watermark?: ScanWatermark;
  }): TacitiaState {
    const state = this.getStateLocked();
    const now = new Date().toISOString();

    const sessions = [
      params.session,
      ...state.sessions.filter((s) => s.id !== params.session.id),
    ];

    // C12: re-analysis is non-destructive. A new analysis of the same
    // session + concept gets a fresh catch id (see analyzer.ts), so the old
    // catch is no longer overwritten by id. When the old catch for this
    // session + concept was already answered (or dismissed), carry that
    // micro-unit history onto the new catch instead of discarding it, and
    // replace the old catch so the session does not accumulate duplicates.
    let incomingCatch = params.causalCatch;
    if (incomingCatch) {
      const previous = state.catches.find(
        (c) => c.sessionId === incomingCatch!.sessionId && c.conceptSlug === incomingCatch!.conceptSlug
      );
      if (previous) {
        const wasDismissed = previous.dismissed;
        // Remap the previous answer by CHOICE TEXT, not position: the new
        // catch's choices are re-shuffled with a seed derived from the new
        // (unique-per-run) catch id, so the same position almost always
        // points at a different choice. Carrying the raw index would turn
        // a correct answer into a wrong one. If the choice text is gone
        // (choices changed), drop the answer rather than carry a wrong one.
        let carriedIndex: number | undefined;
        let carriedAt: string | undefined;
        const prevIdx = previous.microUnit.answeredIndex;
        if (prevIdx !== undefined) {
          const prevChoice = previous.microUnit.choices[prevIdx];
          const newIdx =
            prevChoice !== undefined
              ? incomingCatch.microUnit.choices.indexOf(prevChoice)
              : -1;
          if (newIdx >= 0) {
            carriedIndex = newIdx;
            carriedAt = previous.microUnit.answeredAt;
          }
        }
        if (carriedIndex !== undefined || wasDismissed || previous.microUnit.uncertainRevealed) {
          incomingCatch = {
            ...incomingCatch,
            dismissed: wasDismissed || incomingCatch.dismissed,
            microUnit: {
              ...incomingCatch.microUnit,
              answeredIndex: incomingCatch.microUnit.answeredIndex ?? carriedIndex,
              answeredAt: incomingCatch.microUnit.answeredAt ?? carriedAt,
              uncertainRevealed:
                incomingCatch.microUnit.uncertainRevealed || previous.microUnit.uncertainRevealed,
            },
          };
        }
      }
    }

    const catches = incomingCatch
      ? [
          incomingCatch,
          ...state.catches.filter(
            (c) =>
              c.id !== incomingCatch!.id &&
              !(c.sessionId === incomingCatch!.sessionId && c.conceptSlug === incomingCatch!.conceptSlug)
          ),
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
