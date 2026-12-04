# CLAUDE.md — Tacitia Engineering & Product Guardrails

Read [`THESIS.md`](./THESIS.md) before proposing any UX, prompt, or scoring changes.
Read [`HANDOFF.md`](./HANDOFF.md) for current build status and next milestones.

---

## Product & Pedagogy Invariants

1. **Restraint is 80% of credibility (~71% silence):**
   - Never grade every prompt or notify on `0` catches.
   - Respect the **Mandatory Cooling-Off Rule** in [`restraintGate.ts`](./packages/core/src/gate/restraintGate.ts): do not re-introduce standalone terse-approval triggers (`TERSE_APPROVAL_RE`) or fake keyword-transfer regexes (`CONCEPT_TRANSFER_KEYWORDS` was removed intentionally).
2. **Hard Format Bans (from empirical user & 5-lens reviews):**
   - **Never synthesize "corrected" fix code in LLM prompts.** Code fixes hallucinate bugs. All diff reveals (`annotated_diff`) MUST come deterministically from local `EditEvent[]` snippets via `citedEditId` verification in [`analyzer.ts`](./packages/core/src/analysis/analyzer.ts) — drop unverified `citedEditId` values cleanly.
   - **Never add generic box-and-arrow SVG diagrams or DevTools cosplay widgets (`state_inspector`).** Stick to the locked 4-zone Editorial + Terminal card in [`MirrorCard.tsx`](./apps/web/src/components/MirrorCard.tsx): symptom header → 1-line quote → unspoiled file strip + `Not sure — show me` → verbatim diff + 10s check + `Save Rule`.
3. **Calm Scheduling Only:**
   - Default to `Whisper` style and `Morning` anchor cadence in [`alerts.ts`](./packages/core/src/daemon/alerts.ts). Do not add arbitrary frequency sliders or pixel-size knobs.
   - **Never include `sessionTitle` or repository names in OS notification banners** — default notifications must be safe during Zoom/Teams screen sharing.

---

## Security, Privacy & Local Storage Rules

1. **Separate secrets from preferences:**
   - API keys & bridge token live in `~/.tacitia/config.json` (`0600`).
   - Notification cadence, styles, sizes, and window coordinates live separately in `~/.tacitia/alerts.json` ([`storage/alerts.ts`](./packages/core/src/storage/alerts.ts)).
2. **Ephemeral TTLs:** Keep the `7-day` raw diff snippet TTL (+ `.corrupt.*` backup cleanup) and `14-day` verbatim excerpt TTL enforced inside [`store.ts`](./packages/core/src/storage/store.ts).
3. **Least-privilege Chrome Bridge auth:**
   - Requests bearing `X-Tacitia-Bridge-Token` in [`apps/web/server/index.ts`](./apps/web/server/index.ts) are restricted strictly to `GET /api/companion/status` and `POST /api/ingest/upload`, and bridge upload responses must omit `personalState`. Never loosen this allowlist.
4. **LLM schema compatibility:**
   - Edit schemas in **one place** ([`schemaCompiler.ts`](./packages/core/src/analysis/schemaCompiler.ts)). Do not emit `oneOf`/`anyOf` (breaks Gemini OpenAPI 3.0 `responseSchema`), and normalize concept slugs against [`taxonomy.ts`](./packages/core/src/analysis/taxonomy.ts).
5. **No Node built-ins in frontend code:**
   - Files under `apps/web/src/**` may ONLY import **types** (`import type ...`) from `@tacitia/core`. Never import runtime functions that transitively pull `node:fs` or `node:child_process` into Vite.
6. **GitHub Push Protection (`GH013`) hygiene:**
   - Never commit literal test strings matching provider secret prefixes (Stripe, GitHub, Anthropic, Slack, OpenAI tokens). Assemble synthetic tokens dynamically in tests with `.join("-")` or `.join("_")`.

---

## Cross-Platform & Windows Compatibility Rules

1. **Windows + macOS + Linux first-class:**
   - Never write POSIX-only env prefixes (`VAR=1 node ...`) in root `package.json` scripts — use CLI flags (like `--daemon`).
   - Always normalize backslashes (`\` → `/`) before checking `process.argv[1]` paths.
   - Never spawn `powershell.exe -EncodedCommand`, `.vbs` wrappers, or `HKCU\...\Run` registry entries for autostart or popups (avoids EDR false positives and Constrained Language Mode blocks). Spawn binaries directly with `spawn`/`execFile` and explicit argument arrays — zero shell interpolation.
2. **Express v5 is installed:**
   - Never write `app.get("*", ...)` wildcards (`path-to-regexp` throws at boot). Use middleware `app.use((req, res, next) => ...)` for SPA fallback.

---

## Verification Before Any Commit

Before submitting any change (commit, push, or pull request), run all four and confirm zero errors and zero vulnerabilities:

```bash
npm run typecheck      # core, web UI, web server, and tests
npm run build          # production build
npm test               # hermetic Vitest suite (no API keys, network, or real ~/.tacitia state)
npm audit --omit=dev   # production dependency security audit
```

These mirror the required GitHub Actions checks in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) (Windows, macOS, Linux × Node LTS 22/24/26). Never weaken, skip, or delete tests to make CI pass — fix the underlying issue.

Local run & CLI shortcuts:
- Start companion + Mini-Mirror daemon: `npm run companion`
- Test bottom-right Mini-Mirror right now: `npm run tacitia -- test-alert`
- Generate/install login autostart: `npm run tacitia -- autostart`
- Print Chrome Bridge pairing token: `npm run tacitia -- bridge-token`
