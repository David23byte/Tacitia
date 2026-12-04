import type { ConceptCategory } from "../types.js";

export interface CanonicalConceptEntry {
  slug: string;
  name: string;
  category: ConceptCategory;
  aliases: string[];
}

/**
 * Canonical ~24-slug engineering & AI-steering taxonomy derived from Tacitia's
 * 110-transcript empirical study. Prevents near-duplicate LLM slugs from
 * fragmenting per-concept progression and Field Guide entries.
 */
export const CANONICAL_CONCEPTS: readonly CanonicalConceptEntry[] = [
  // AI Engineering & Verification
  {
    slug: "goodharts-law-reward-hacking",
    name: "Goodhart's Law & Reward Hacking",
    category: "ai_engineering",
    aliases: [
      "goodharts-law",
      "reward-hacking",
      "test-gaming",
      "metric-gaming",
      "weakened-test-assertions",
      "false-green-tests",
    ],
  },
  {
    slug: "structured-output-contracts",
    name: "Structured Output Contracts",
    category: "ai_engineering",
    aliases: [
      "structured-outputs",
      "json-schema-contracts",
      "regex-over-schema",
      "typed-tool-contracts",
    ],
  },
  {
    slug: "mock-fidelity-and-contract-testing",
    name: "Mock Fidelity & Contract Testing",
    category: "ai_engineering",
    aliases: [
      "mock-fidelity",
      "mock-only-verification",
      "fake-mocks",
      "contract-testing",
    ],
  },
  {
    slug: "context-window-drift",
    name: "Context Window Drift & State Anchoring",
    category: "ai_engineering",
    aliases: [
      "context-drift",
      "naming-drift",
      "instruction-decay",
      "long-context-amnesia",
    ],
  },
  {
    slug: "eval-and-prompt-leakage",
    name: "Evaluation Leakage & Overfitting",
    category: "ai_engineering",
    aliases: [
      "eval-leakage",
      "prompt-overfitting",
      "corpus-overfitting",
    ],
  },

  // Agent Steering
  {
    slug: "reproduction-before-patch",
    name: "Reproduction Before Patching",
    category: "agent_steering",
    aliases: [
      "reproduce-first",
      "speculative-patching",
      "root-cause-before-edit",
      "failing-repro-first",
    ],
  },
  {
    slug: "interrogating-one-way-doors",
    name: "Interrogating One-Way Doors",
    category: "agent_steering",
    aliases: [
      "one-way-doors",
      "one-way-door-decisions",
      "illusion-of-choice",
      "uncritical-default-acceptance",
      "sycophantic-synthesis",
    ],
  },
  {
    slug: "negative-constraints-and-scope-bounds",
    name: "Negative Constraints & Scope Boundaries",
    category: "agent_steering",
    aliases: [
      "negative-constraints",
      "scope-boundaries",
      "unbounded-refactor",
      "blast-radius-containment",
    ],
  },
  {
    slug: "paired-counter-invariants",
    name: "Paired Counter-Invariants",
    category: "agent_steering",
    aliases: [
      "counter-invariants",
      "optimization-guardrails",
      "invariant-preservation",
    ],
  },
  {
    slug: "replacing-prompt-theater",
    name: "Replacing Prompt Theater With Constraints",
    category: "agent_steering",
    aliases: [
      "prompt-theater",
      "prompt-myths",
      "persona-prompting-myth",
    ],
  },

  // Engineering Fundamentals
  {
    slug: "client-vs-server-state",
    name: "Client vs. Server State Boundaries",
    category: "engineering_fundamentals",
    aliases: [
      "localstorage-vs-database",
      "browser-only-state",
      "client-state-persistence",
      "state-persistence-boundary",
    ],
  },
  {
    slug: "idempotency-and-retry-safety",
    name: "Idempotency & Retry Safety",
    category: "engineering_fundamentals",
    aliases: [
      "idempotency",
      "idempotency-keys",
      "duplicate-charge-guard",
      "webhook-dedup",
      "retry-safety",
    ],
  },
  {
    slug: "typed-trust-boundaries",
    name: "Typed Trust Boundaries & Server Validation",
    category: "engineering_fundamentals",
    aliases: [
      "trust-boundaries",
      "client-trust-vs-server-truth",
      "server-side-authz",
      "input-validation-boundary",
    ],
  },
  {
    slug: "explicit-error-propagation",
    name: "Explicit Error Propagation",
    category: "engineering_fundamentals",
    aliases: [
      "silent-error-swallowing",
      "catch-all-masking",
      "fail-loud-contracts",
    ],
  },
  {
    slug: "single-source-of-truth",
    name: "Single Source of Truth & Schema Drift",
    category: "engineering_fundamentals",
    aliases: [
      "schema-drift",
      "duplicate-state",
      "derived-state-sync",
    ],
  },
  {
    slug: "concurrency-and-race-conditions",
    name: "Concurrency & Race Conditions",
    category: "engineering_fundamentals",
    aliases: [
      "race-conditions",
      "async-race",
      "stale-closure",
      "atomic-writes",
    ],
  },

  // Systems & Infrastructure
  {
    slug: "ephemeral-test-isolation-and-migrations",
    name: "Ephemeral Test Isolation & Migrations",
    category: "systems_and_infra",
    aliases: [
      "test-isolation",
      "database-migrations",
      "schema-migration-safety",
      "local-vs-prod-parity",
    ],
  },
  {
    slug: "rate-limits-and-backpressure",
    name: "Rate Limits, Timeouts & Backpressure",
    category: "systems_and_infra",
    aliases: [
      "rate-limiting",
      "backoff-and-timeouts",
      "unbounded-concurrency",
    ],
  },
  {
    slug: "secrets-and-egress-hygiene",
    name: "Secrets, Auth & Egress Hygiene",
    category: "systems_and_infra",
    aliases: [
      "secret-hygiene",
      "cors-and-loopback-auth",
      "credential-handling",
    ],
  },
  {
    slug: "observability-and-minimal-repro",
    name: "Runtime Observability & Telemetry",
    category: "systems_and_infra",
    aliases: [
      "observability",
      "structured-logging",
      "runtime-state-inspection",
    ],
  },
  {
    slug: "distributed-partial-failures",
    name: "Distributed Partial Failures & Outbox Semantics",
    category: "systems_and_infra",
    aliases: [
      "partial-failures",
      "dual-write-split-brain",
      "transactional-outbox",
    ],
  },

  // Product & Design Specification
  {
    slug: "reference-driven-design-briefs",
    name: "Reference-Driven Design Briefs",
    category: "product_and_design_spec",
    aliases: [
      "design-briefs",
      "references-over-adjectives",
      "aesthetic-oscillation",
      "visual-spec-anchoring",
    ],
  },
  {
    slug: "acceptance-criteria-before-build",
    name: "Falsifiable Acceptance Criteria Before Build",
    category: "product_and_design_spec",
    aliases: [
      "acceptance-criteria",
      "spec-before-code",
      "ambiguity-elimination",
    ],
  },
  {
    slug: "data-model-before-ui",
    name: "Data Model & Ownership Before UI",
    category: "product_and_design_spec",
    aliases: [
      "data-model-first",
      "multi-tenant-schema",
      "workspace-vs-user-scoping",
    ],
  },
];

export const CANONICAL_CONCEPT_SLUGS = CANONICAL_CONCEPTS.map((c) => c.slug);

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const entry of CANONICAL_CONCEPTS) {
  ALIAS_TO_CANONICAL.set(entry.slug, entry.slug);
  for (const alias of entry.aliases) {
    ALIAS_TO_CANONICAL.set(alias, entry.slug);
  }
}

function slugify(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Normalizes an LLM-emitted conceptSlug to a canonical taxonomy entry when an exact
 * slug, alias, or strong token overlap matches — preventing silent spiral drift.
 */
export function normalizeConceptSlug(rawSlug: string): string {
  const cleaned = slugify(rawSlug);
  if (!cleaned) return "reproduction-before-patch";

  const exact = ALIAS_TO_CANONICAL.get(cleaned);
  if (exact) return exact;

  // Token-overlap fallback against canonical slugs & aliases (requires >=2 shared meaningful tokens)
  const rawTokens = new Set(cleaned.split("-").filter((t) => t.length >= 3));
  let bestSlug: string | null = null;
  let bestOverlap = 0;

  for (const entry of CANONICAL_CONCEPTS) {
    const candidates = [entry.slug, ...entry.aliases];
    for (const candidate of candidates) {
      const candTokens = candidate.split("-").filter((t) => t.length >= 3);
      let overlap = 0;
      for (const token of candTokens) {
        if (rawTokens.has(token)) overlap += 1;
      }
      if (overlap >= 2 && overlap > bestOverlap) {
        bestOverlap = overlap;
        bestSlug = entry.slug;
      }
    }
  }

  return bestSlug ?? cleaned;
}

export function getCanonicalConceptBySlug(slug: string): CanonicalConceptEntry | undefined {
  return CANONICAL_CONCEPTS.find((c) => c.slug === slug);
}
