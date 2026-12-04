/**
 * Single-source flat-object schema compiler for Anthropic (`input_schema`),
 * OpenAI (`strict: true` JSON Schema), and Gemini OpenAPI 3.0 (`responseSchema`).
 * Eliminates 3-way schema drift and avoids `oneOf`/`anyOf` breakage on Gemini/OpenAI.
 */

export type FlatFieldSpec =
  | {
      kind: "string";
      enum?: readonly string[];
      nullable?: boolean;
      description?: string;
    }
  | { kind: "boolean"; nullable?: boolean; description?: string }
  | {
      kind: "integer";
      minimum?: number;
      maximum?: number;
      nullable?: boolean;
      description?: string;
    }
  | {
      kind: "string_array";
      minItems?: number;
      maxItems?: number;
      description?: string;
    }
  | {
      kind: "object";
      properties: Record<string, FlatFieldSpec>;
      description?: string;
    };

export interface FlatObjectSpec {
  kind: "object";
  properties: Record<string, FlatFieldSpec>;
}

/** Compiles a flat descriptor into strict JSON Schema for Anthropic & OpenAI (`strict: true`). */
export function compileStrictJsonSchema(spec: FlatFieldSpec): Record<string, unknown> {
  if (spec.kind === "object") {
    const keys = Object.keys(spec.properties);
    const properties: Record<string, unknown> = {};
    for (const k of keys) {
      properties[k] = compileStrictJsonSchema(spec.properties[k]);
    }
    return {
      type: "object",
      additionalProperties: false,
      required: keys,
      properties,
    };
  }

  if (spec.kind === "string") {
    const base: Record<string, unknown> = {
      type: spec.nullable ? ["string", "null"] : "string",
    };
    if (spec.enum) base.enum = spec.nullable ? [...spec.enum, null] : [...spec.enum];
    if (spec.description) base.description = spec.description;
    return base;
  }

  if (spec.kind === "boolean") {
    const base: Record<string, unknown> = {
      type: spec.nullable ? ["boolean", "null"] : "boolean",
    };
    if (spec.description) base.description = spec.description;
    return base;
  }

  if (spec.kind === "integer") {
    const base: Record<string, unknown> = {
      type: spec.nullable ? ["integer", "null"] : "integer",
    };
    if (typeof spec.minimum === "number") base.minimum = spec.minimum;
    if (typeof spec.maximum === "number") base.maximum = spec.maximum;
    if (spec.description) base.description = spec.description;
    return base;
  }

  // string_array
  const arr: Record<string, unknown> = {
    type: "array",
    items: { type: "string" },
  };
  if (typeof spec.minItems === "number") arr.minItems = spec.minItems;
  if (typeof spec.maxItems === "number") arr.maxItems = spec.maxItems;
  if (spec.description) arr.description = spec.description;
  return arr;
}

/** Compiles the exact same flat descriptor into Gemini OpenAPI 3.0 `responseSchema` (no `additionalProperties`, uppercase types, `nullable: true`). */
export function compileGeminiResponseSchema(spec: FlatFieldSpec): Record<string, unknown> {
  if (spec.kind === "object") {
    const keys = Object.keys(spec.properties);
    const properties: Record<string, unknown> = {};
    for (const k of keys) {
      properties[k] = compileGeminiResponseSchema(spec.properties[k]);
    }
    return {
      type: "OBJECT",
      required: keys,
      properties,
    };
  }

  if (spec.kind === "string") {
    const base: Record<string, unknown> = { type: "STRING" };
    if (spec.nullable) base.nullable = true;
    if (spec.enum) base.enum = [...spec.enum];
    if (spec.description) base.description = spec.description;
    return base;
  }

  if (spec.kind === "boolean") {
    const base: Record<string, unknown> = { type: "BOOLEAN" };
    if (spec.nullable) base.nullable = true;
    if (spec.description) base.description = spec.description;
    return base;
  }

  if (spec.kind === "integer") {
    const base: Record<string, unknown> = { type: "INTEGER" };
    if (spec.nullable) base.nullable = true;
    if (spec.description) base.description = spec.description;
    return base;
  }

  // string_array (Gemini OpenAPI 3.0 subset omits minItems/maxItems cleanly)
  const arr: Record<string, unknown> = {
    type: "ARRAY",
    items: { type: "STRING" },
  };
  if (spec.description) arr.description = spec.description;
  return arr;
}
