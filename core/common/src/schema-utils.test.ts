import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { configString, secret, withConfigMeta } from "./zod-config";
import { toInputJsonSchema, toJsonSchema } from "./schema-utils";

describe("toJsonSchema x-* metadata", () => {
  test("propagates x-script-testable and x-editor-types onto the field", () => {
    const schema = z.object({
      script: configString({
        "x-editor-types": ["typescript"],
        "x-script-testable": true,
      }),
    });

    const json = toJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };

    expect(json.properties.script?.["x-script-testable"]).toBe(true);
    expect(json.properties.script?.["x-editor-types"]).toEqual(["typescript"]);
  });

  test("omits x-script-testable when not set", () => {
    const schema = z.object({
      plain: configString({}),
    });
    const json = toJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect("x-script-testable" in (json.properties.plain ?? {})).toBe(false);
  });

  test("propagates x-secret-env onto a record field via withConfigMeta", () => {
    const schema = z.object({
      secretEnv: withConfigMeta({
        schema: z.record(z.string(), z.string()),
        meta: {
          "x-secret-env": true,
        },
      }),
    });
    const json = toJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.properties.secretEnv?.["x-secret-env"]).toBe(true);
  });

  test("propagates x-destination onto a destination field", () => {
    const schema = z.object({
      host: configString({ "x-destination": true }),
      label: configString({}),
    });
    const json = toJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.properties.host?.["x-destination"]).toBe(true);
    expect("x-destination" in (json.properties.label ?? {})).toBe(false);
  });

  test("propagates x-help so the form and AI agents read the same help", () => {
    const help = {
      summary: "Where the message goes.",
      example: "#ops",
    };
    const schema = z.object({
      channel: configString({ "x-help": help }),
      other: configString({}),
    });
    const json = toJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.properties.channel?.["x-help"]).toEqual(help);
    expect("x-help" in (json.properties.other ?? {})).toBe(false);
  });
});

describe("toJsonSchema unrepresentable types", () => {
  // Regression: Zod v4 throws "Date cannot be represented in JSON Schema" for
  // `z.date()` by default. This converter feeds the OpenAPI generator AND the
  // AI tool projection, so a single date field (timestamps are everywhere)
  // would crash the whole AI chat. Dates must serialize as date-time strings.
  test("represents z.date() as a date-time string instead of throwing", () => {
    const schema = z.object({
      createdAt: z.date(),
      note: z.string(),
    });

    const json = toJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };

    expect(json.properties.createdAt?.type).toBe("string");
    expect(json.properties.createdAt?.format).toBe("date-time");
    expect(json.properties.note?.type).toBe("string");
  });

  test("handles a top-level / optional / array date without throwing", () => {
    expect(() => toJsonSchema(z.date())).not.toThrow();
    const json = toJsonSchema(
      z.object({ seen: z.array(z.date()), at: z.date().optional() }),
    ) as { properties: Record<string, Record<string, unknown>> };
    expect(
      (json.properties.seen?.items as Record<string, unknown> | undefined)
        ?.format,
    ).toBe("date-time");
    expect(json.properties.at?.format).toBe("date-time");
  });
});

describe("toInputJsonSchema", () => {
  const schema = z.object({
    id: z.string(),
    limit: z.number().default(50),
    note: z.string().optional(),
    secret: secret().default("x"),
  });

  test("leaves defaulted and optional fields out of required", () => {
    const json = toInputJsonSchema(schema) as { required?: string[] };
    expect(json.required).toEqual(["id"]);
  });

  test("toJsonSchema stays in output mode (defaults are required)", () => {
    const json = toJsonSchema(schema) as { required?: string[] };
    expect(json.required).toEqual(["id", "limit", "secret"]);
  });

  test("still stamps x-* metadata on defaulted fields", () => {
    const json = toInputJsonSchema(schema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(json.properties.secret?.["x-secret"]).toBe(true);
  });
});

describe("toJsonSchema through .prefault()", () => {
  // A nested settings object is often `.prefault({})` (so an omitted object
  // still gets its per-field defaults). Its hints and its fields' hints must
  // survive the wrapper; they were silently dropped before.
  test("keeps the wrapped field's and its nested fields' hints", () => {
    const inner = z.object({
      timeoutMs: withConfigMeta({ schema: z.number(), meta: { "x-duration": { storedAs: "ms" } } }).default(1000),
    });
    const schema = z.object({
      policy: withConfigMeta({ schema: inner.clone(), meta: { "x-field-kind": "demo.policy" } }).prefault({}),
    });
    const json = toJsonSchema(schema) as {
      properties: Record<string, { "x-field-kind"?: string; properties: Record<string, Record<string, unknown>> }>;
    };
    expect(json.properties.policy?.["x-field-kind"]).toBe("demo.policy");
    expect(json.properties.policy?.properties.timeoutMs?.["x-duration"]).toEqual({ storedAs: "ms" });
  });
});
