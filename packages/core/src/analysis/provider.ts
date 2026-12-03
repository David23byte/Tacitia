import { z } from "zod";
import { ConceptCategorySchema, MicroUnitKindSchema } from "../types.js";

export type LlmProviderName = "anthropic" | "openai" | "gemini";

export class NoProviderConfiguredError extends Error {
  readonly code = "NO_PROVIDER_CONFIGURED";
  constructor(message = "No LLM API key configured. Add an Anthropic, OpenAI, or Gemini key in Settings (or env).") {
    super(message);
    this.name = "NoProviderConfiguredError";
  }
}

export class ProviderAuthError extends Error {
  readonly code = "PROVIDER_AUTH_ERROR";
  constructor(public readonly provider: LlmProviderName, status: number) {
    super(`${provider} rejected credentials (HTTP ${status}). Verify your API key in Settings.`);
    this.name = "ProviderAuthError";
  }
}

export class ProviderTimeoutError extends Error {
  readonly code = "PROVIDER_TIMEOUT";
  constructor(public readonly provider: LlmProviderName, timeoutMs: number) {
    super(`${provider} request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    this.name = "ProviderTimeoutError";
  }
}

export class ProviderResponseError extends Error {
  readonly code = "PROVIDER_RESPONSE_ERROR";
  constructor(public readonly provider: LlmProviderName, detail: string) {
    super(`${provider} returned an invalid response: ${detail}`);
    this.name = "ProviderResponseError";
  }
}

export const LlmCausalCatchPayloadSchema = z.object({
  skillCalibration: z.enum(["novice_builder", "active_builder_mid", "senior_staff"]),
  humanFraming: z.string().min(10),
  aiBehavior: z.string().min(10),
  isAiComplicity: z.boolean(),
  evidenceExcerpt: z.string().min(5),
  conceptSlug: z.string().min(2),
  conceptName: z.string().min(2),
  conceptCategory: ConceptCategorySchema,
  conceptSummary: z.string().min(10),
  microUnit: z
    .object({
      kind: MicroUnitKindSchema,
      prompt: z.string().min(10),
      choices: z.array(z.string().min(2)).length(3),
      correctIndex: z.number().int().nonnegative(),
      rationale: z.string().min(10),
      pinnableRule: z.string().min(5),
    })
    .refine((m) => m.correctIndex < m.choices.length, {
      message: "correctIndex out of bounds for choices",
    }),
});

export type LlmCausalCatchPayload = z.infer<typeof LlmCausalCatchPayloadSchema>;

/**
 * Provider-native JSON Schema enforced across Anthropic (forced tool_choice),
 * OpenAI (strict json_schema), and Gemini (responseSchema) — zero regex JSON scraping.
 */
const CAUSAL_CATCH_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "skillCalibration",
    "humanFraming",
    "aiBehavior",
    "isAiComplicity",
    "evidenceExcerpt",
    "conceptSlug",
    "conceptName",
    "conceptCategory",
    "conceptSummary",
    "microUnit",
  ],
  properties: {
    skillCalibration: {
      type: "string",
      enum: ["novice_builder", "active_builder_mid", "senior_staff"],
    },
    humanFraming: { type: "string" },
    aiBehavior: { type: "string" },
    isAiComplicity: { type: "boolean" },
    evidenceExcerpt: { type: "string" },
    conceptSlug: { type: "string" },
    conceptName: { type: "string" },
    conceptCategory: {
      type: "string",
      enum: [
        "engineering_fundamentals",
        "systems_and_infra",
        "ai_engineering",
        "agent_steering",
        "product_and_design_spec",
      ],
    },
    conceptSummary: { type: "string" },
    microUnit: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "prompt", "choices", "correctIndex", "rationale", "pinnableRule"],
      properties: {
        kind: { type: "string", enum: ["prediction", "vocab_compression", "contrastive"] },
        prompt: { type: "string" },
        choices: {
          type: "array",
          items: { type: "string" },
          minItems: 3,
          maxItems: 3,
        },
        correctIndex: { type: "integer", minimum: 0, maximum: 2 },
        rationale: { type: "string" },
        pinnableRule: { type: "string" },
      },
    },
  },
} as const;

/** Gemini responseSchema omits `additionalProperties` for strict OpenAPI 3.0 subset compatibility. */
const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  required: [...CAUSAL_CATCH_JSON_SCHEMA.required],
  properties: {
    skillCalibration: { type: "STRING", enum: ["novice_builder", "active_builder_mid", "senior_staff"] },
    humanFraming: { type: "STRING" },
    aiBehavior: { type: "STRING" },
    isAiComplicity: { type: "BOOLEAN" },
    evidenceExcerpt: { type: "STRING" },
    conceptSlug: { type: "STRING" },
    conceptName: { type: "STRING" },
    conceptCategory: {
      type: "STRING",
      enum: [
        "engineering_fundamentals",
        "systems_and_infra",
        "ai_engineering",
        "agent_steering",
        "product_and_design_spec",
      ],
    },
    conceptSummary: { type: "STRING" },
    microUnit: {
      type: "OBJECT",
      required: ["kind", "prompt", "choices", "correctIndex", "rationale", "pinnableRule"],
      properties: {
        kind: { type: "STRING", enum: ["prediction", "vocab_compression", "contrastive"] },
        prompt: { type: "STRING" },
        choices: { type: "ARRAY", items: { type: "STRING" } },
        correctIndex: { type: "INTEGER" },
        rationale: { type: "STRING" },
        pinnableRule: { type: "STRING" },
      },
    },
  },
};

export interface ProviderStatus {
  activeProvider: LlmProviderName | null;
  configuredProviders: LlmProviderName[];
  customBaseUrls: Partial<Record<LlmProviderName, string>>;
}

export function detectProviderStatus(env: NodeJS.ProcessEnv = process.env): ProviderStatus {
  const configured: LlmProviderName[] = [];
  if (env.ANTHROPIC_API_KEY) configured.push("anthropic");
  if (env.OPENAI_API_KEY) configured.push("openai");
  if (env.GEMINI_API_KEY) configured.push("gemini");

  const preferred = env.TACITIA_PROVIDER as LlmProviderName | undefined;
  const active =
    preferred && configured.includes(preferred)
      ? preferred
      : configured[0] ?? null;

  const customBaseUrls: Partial<Record<LlmProviderName, string>> = {};
  if (env.TACITIA_ANTHROPIC_BASE_URL) customBaseUrls.anthropic = env.TACITIA_ANTHROPIC_BASE_URL;
  if (env.TACITIA_OPENAI_BASE_URL) customBaseUrls.openai = env.TACITIA_OPENAI_BASE_URL;
  if (env.TACITIA_GEMINI_BASE_URL) customBaseUrls.gemini = env.TACITIA_GEMINI_BASE_URL;

  return {
    activeProvider: active,
    configuredProviders: configured,
    customBaseUrls,
  };
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export async function callLlmForCausalCatch(params: {
  provider: LlmProviderName;
  systemPrompt: string;
  userPrompt: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<LlmCausalCatchPayload> {
  const env = params.env ?? process.env;
  const fetchFn = params.fetchImpl ?? fetch;
  const timeoutMs = params.timeoutMs ?? 30_000;
  const signal = AbortSignal.timeout(timeoutMs);

  let rawStructured: unknown;

  try {
    if (params.provider === "anthropic") {
      const apiKey = env.ANTHROPIC_API_KEY;
      if (!apiKey) throw new NoProviderConfiguredError();
      const base = stripTrailingSlash(env.TACITIA_ANTHROPIC_BASE_URL || "https://api.anthropic.com");
      const res = await fetchFn(`${base}/v1/messages`, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: env.TACITIA_ANTHROPIC_MODEL || "claude-sonnet-4-20250514",
          max_tokens: 1400,
          system: params.systemPrompt,
          tools: [
            {
              name: "emit_causal_catch",
              description: "Emit the structured Tacitia Causal Catch analysis.",
              input_schema: CAUSAL_CATCH_JSON_SCHEMA,
            },
          ],
          tool_choice: { type: "tool", name: "emit_causal_catch" },
          messages: [{ role: "user", content: params.userPrompt }],
        }),
      });
      if (res.status === 401 || res.status === 403) throw new ProviderAuthError("anthropic", res.status);
      if (!res.ok) throw new ProviderResponseError("anthropic", `HTTP ${res.status}`);
      const data = (await res.json()) as {
        content?: Array<{ type: string; name?: string; input?: unknown }>;
      };
      const toolBlock = data.content?.find(
        (b) => b.type === "tool_use" && b.name === "emit_causal_catch"
      );
      if (!toolBlock || !toolBlock.input) {
        throw new ProviderResponseError("anthropic", "missing emit_causal_catch tool_use payload");
      }
      rawStructured = toolBlock.input;
    } else if (params.provider === "openai") {
      const apiKey = env.OPENAI_API_KEY;
      if (!apiKey) throw new NoProviderConfiguredError();
      const base = stripTrailingSlash(env.TACITIA_OPENAI_BASE_URL || "https://api.openai.com");
      const res = await fetchFn(`${base}/v1/chat/completions`, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: env.TACITIA_OPENAI_MODEL || "gpt-4.1",
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "causal_catch",
              strict: true,
              schema: CAUSAL_CATCH_JSON_SCHEMA,
            },
          },
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
      });
      if (res.status === 401 || res.status === 403) throw new ProviderAuthError("openai", res.status);
      if (!res.ok) throw new ProviderResponseError("openai", `HTTP ${res.status}`);
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content;
      if (!text) throw new ProviderResponseError("openai", "empty message content");
      rawStructured = JSON.parse(text);
    } else {
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) throw new NoProviderConfiguredError();
      const base = stripTrailingSlash(
        env.TACITIA_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com"
      );
      const model = env.TACITIA_GEMINI_MODEL || "gemini-2.5-flash";
      const res = await fetchFn(`${base}/v1beta/models/${model}:generateContent`, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: GEMINI_RESPONSE_SCHEMA,
          },
        }),
      });
      if (res.status === 401 || res.status === 403) throw new ProviderAuthError("gemini", res.status);
      if (!res.ok) throw new ProviderResponseError("gemini", `HTTP ${res.status}`);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new ProviderResponseError("gemini", "empty candidate text");
      rawStructured = JSON.parse(text);
    }
  } catch (err) {
    if (
      err instanceof NoProviderConfiguredError ||
      err instanceof ProviderAuthError ||
      err instanceof ProviderResponseError
    ) {
      throw err;
    }
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new ProviderTimeoutError(params.provider, timeoutMs);
    }
    throw new ProviderResponseError(
      params.provider,
      err instanceof Error ? err.message : "unknown network error"
    );
  }

  const parsed = LlmCausalCatchPayloadSchema.safeParse(rawStructured);
  if (!parsed.success) {
    throw new ProviderResponseError(params.provider, parsed.error.issues.map((i) => i.message).join("; "));
  }
  return parsed.data;
}
