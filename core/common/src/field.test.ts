import { describe, expect, it } from "bun:test";
import { z } from "zod";

import { foreignResourceType } from "./access-utils";
import {
  defineConfigRegistry,
  defineFieldKind,
  defineForm,
  defineOptionsResolver,
  field,
  getRegistryConfigHint,
  listDefinedFieldKinds,
  listDefinedOptionsResolvers,
  registryConfig,
} from "./field";
import { toJsonSchema } from "./schema-utils";
import { defineMessages } from "./text";
import { MAX_RESOURCE_ID_CHARS } from "./ids";
import { getConfigMeta, getSecretId, isSecretSchema } from "./zod-config";

type Json = Record<string, unknown>;

function props(schema: z.ZodObject): Record<string, Json> {
  return (toJsonSchema(schema) as { properties: Record<string, Json> }).properties;
}

const systemType = foreignResourceType({ qualified: "catalog.system" });

describe("field helpers serialize their hints into JSON Schema", () => {
  it("maps the standard hints onto title, description, examples and x-* keys", () => {
    const schema = z.object({
      host: field.text({
        label: "Host",
        description: "Where the check connects.",
        placeholder: "example.com",
        example: "api.example.com",
        section: "target",
        order: 2,
        width: "md",
        help: { summary: "The host name." },
        templatable: true,
        destination: true,
      }),
    });
    expect(props(schema).host).toMatchObject({
      type: "string",
      title: "Host",
      description: "Where the check connects.",
      examples: ["api.example.com"],
      "x-placeholder": "example.com",
      "x-section": "target",
      "x-order": 2,
      "x-width": "md",
      "x-help": { summary: "The host name." },
      "x-templatable": true,
      "x-destination": true,
    });
  });

  it("serves message refs as resolved strings and records their keys in x-messages", () => {
    const messages = defineMessages({
      plugin: { pluginId: "demo" },
      messages: { host: "Host", hostHelp: "Where it connects", hostPlaceholder: "example.com" },
    });
    const schema = z.object({
      host: field.text({
        label: messages.host,
        placeholder: messages.hostPlaceholder,
        help: { summary: messages.hostHelp },
        description: "Plain string",
      }),
    });
    const host = props(schema).host;
    expect(host).toMatchObject({
      title: "Host",
      description: "Plain string",
      "x-placeholder": "example.com",
      "x-help": { summary: "Where it connects" },
      "x-messages": {
        title: "demo.host",
        placeholder: "demo.hostPlaceholder",
        help: "demo.hostHelp",
      },
    });
    expect(Object.keys((host["x-messages"] as Json) ?? {})).not.toContain("description");
  });

  it("keeps hints through .optional() and .default()", () => {
    const schema = z.object({
      note: field.textarea({ label: "Note", advanced: true }).optional(),
      count: field.number({ label: "Count", unit: "requests", min: 1 }).default(5),
    });
    const json = props(schema);
    expect(json.note).toMatchObject({ "x-multiline": true, "x-advanced": true, title: "Note" });
    expect(json.count).toMatchObject({ "x-unit": "requests", minimum: 1, default: 5 });
  });

  it("labels every enum value and rejects unknown values", () => {
    const method = field.enum(["GET", "POST"], {
      label: "Method",
      labels: { GET: "Get", POST: { label: "Post", description: "Sends a body." } },
      style: "segmented",
    });
    const json = props(z.object({ method })).method;
    expect(json["x-enum-labels"]).toEqual({
      GET: { label: "Get" },
      POST: { label: "Post", description: "Sends a body." },
    });
    expect(json["x-enum-style"]).toBe("segmented");
    expect(method.safeParse("PUT").success).toBe(false);
  });

  it("keeps the secret marker and extraction id and adds the reference hint", () => {
    const token = field.secret({ label: "Token", id: "token", allowReference: true });
    expect(isSecretSchema(token)).toBe(true);
    expect(getSecretId(token)).toBe("token");
    expect(props(z.object({ token })).token).toMatchObject({
      "x-secret": true,
      "x-secret-reference": true,
      title: "Token",
    });
  });

  it("describes code and key-value fields", () => {
    const json = props(
      z.object({
        script: field.code({ label: "Script", languages: ["typescript", "shell"], testable: true }),
        headers: field.keyValue({ label: "Headers", keyLabel: "Header", valueLabel: "Value" }),
      }),
    );
    expect(json.script).toMatchObject({
      "x-editor-types": ["typescript", "shell"],
      "x-script-testable": true,
    });
    expect(json.headers).toMatchObject({
      type: "object",
      "x-key-value": { keyLabel: "Header", valueLabel: "Value" },
    });
  });

  it("describes single and multiple resource fields", () => {
    const one = field.resource({ label: "System", type: systemType, action: "read" });
    const many = field.resource({
      label: "Systems",
      type: systemType,
      action: "manage",
      multiple: true,
    });
    const json = props(z.object({ one, many }));
    expect(json.one["x-resource"]).toEqual({ type: "catalog.system", action: "read" });
    expect(json.many).toMatchObject({
      type: "array",
      "x-resource": { type: "catalog.system", action: "manage", multiple: true },
    });
    expect(one.safeParse("").success).toBe(false);
    expect(many.parse(["a", "b"])).toEqual(["a", "b"]);
    // Ids are bounded (check:input-bounds): an oversized id is rejected.
    const tooLong = "x".repeat(MAX_RESOURCE_ID_CHARS + 1);
    expect(one.safeParse(tooLong).success).toBe(false);
    expect(many.safeParse([tooLong]).success).toBe(false);
  });

  it("references options resolvers and custom kinds by their typed ids", () => {
    const spans = defineOptionsResolver({ plugin: { pluginId: "test" }, id: "spans" });
    const scopeKind = defineFieldKind({ plugin: { pluginId: "test" }, id: "scope", valueSchema: z.array(z.string()) });
    const json = props(
      z.object({
        span: field.options(spans, { label: "Span", dependsOn: ["service"], searchable: true }),
        scope: field.custom(scopeKind, { label: "Scope", options: { depth: 2 } }),
      }),
    );
    expect(json.span).toMatchObject({
      "x-options-resolver": "test.spans",
      "x-depends-on": ["service"],
      "x-searchable": true,
    });
    expect(json.scope).toMatchObject({
      type: "array",
      "x-field-kind": "test.scope",
      "x-field-options": { depth: 2 },
    });
    // The kind's own schema is never polluted by one field's hints.
    expect(getConfigMeta(scopeKind.valueSchema as z.ZodTypeAny)).toBeUndefined();
    expect(listDefinedOptionsResolvers().map((ref) => String(ref.id))).toContain("test.spans");
    expect(listDefinedFieldKinds().map((kind) => String(kind.id))).toContain("test.scope");
  });

  it("validates text formats", () => {
    expect(field.text({ format: "url" }).safeParse("not a url").success).toBe(false);
    expect(field.text({ format: "url" }).safeParse("https://example.com").success).toBe(true);
    expect(field.text({ format: "email" }).safeParse("a@example.com").success).toBe(true);
    expect(field.text({ format: "regex" }).safeParse("(").success).toBe(false);
    expect(field.text({ format: "regex" }).safeParse("^a+$").success).toBe(true);
  });
});

describe("field.duration", () => {
  it("stores a number in its unit and enforces min / max in that unit", () => {
    const timeout = field.duration({
      label: "Timeout",
      storedAs: "ms",
      presets: ["1s", "5s"],
      min: "100ms",
      max: "5m",
    });
    expect(timeout.safeParse(50).success).toBe(false);
    expect(timeout.safeParse(5000).success).toBe(true);
    expect(timeout.safeParse(300_001).success).toBe(false);
    const json = props(z.object({ timeout })).timeout;
    expect(json).toMatchObject({
      type: "integer",
      minimum: 100,
      maximum: 300_000,
      "x-duration": { storedAs: "ms", presets: ["1s", "5s"], min: "100ms", max: "5m" },
    });
  });

  it("converts bounds into seconds and days storage", () => {
    const interval = field.duration({ storedAs: "s", min: "30s", max: "1d" });
    expect(interval.safeParse(29).success).toBe(false);
    expect(interval.safeParse(86_400).success).toBe(true);
    const retention = field.duration({ storedAs: "d", min: "1d", max: "365d" });
    expect(retention.safeParse(0).success).toBe(false);
    expect(retention.safeParse(30).success).toBe(true);
  });

  it("keeps a whole-number column whole with `integer`", () => {
    const days = field.duration({ storedAs: "d", integer: true, min: "1d", max: "365d" });
    expect(days.safeParse(30).success).toBe(true);
    const fractional = days.safeParse(1.5);
    expect(fractional.success).toBe(false);
    expect(fractional.error?.issues[0]?.message).toBe("Must be a whole number of days.");
    expect(props(z.object({ days })).days).toMatchObject({ type: "integer" });
    // Without it a fraction of the unit is allowed, as before.
    expect(field.duration({ storedAs: "min" }).safeParse(1.5).success).toBe(true);
  });

  it("stores the single-unit object form without changing stored data", () => {
    const dwell = field.duration({ storedAs: "object", min: "1m" });
    expect(dwell.safeParse({ minutes: 5 }).success).toBe(true);
    expect(dwell.safeParse({ seconds: 30 }).success).toBe(false);
    expect(dwell.safeParse({ hours: 1 }).success).toBe(true);
    expect(dwell.safeParse(60).success).toBe(false);
  });

  it("rejects an invalid literal when the schema is authored", () => {
    expect(() =>
      // @ts-expect-error - "5 minutes" is not a duration literal
      field.duration({ storedAs: "s", min: "5 minutes" }),
    ).toThrow(/not a duration/);
  });
});

describe("defineForm", () => {
  it("serializes sections on the root and keeps the summary", () => {
    const form = defineForm(
      z.object({
        url: field.text({ label: "URL", section: "target" }),
        retries: field.number({ label: "Retries", section: "advanced" }).default(0),
      }),
      {
        sections: [
          { id: "target", title: "What to check" },
          { id: "advanced", title: "More" },
        ],
        summary: (value) => `Checks ${value.url}`,
      },
    );
    expect(form.toJsonSchema()["x-sections"]).toEqual([
      { id: "target", title: "What to check" },
      { id: "advanced", title: "More" },
    ]);
    expect(form.summary?.({ url: "https://a.test", retries: 1 })).toBe("Checks https://a.test");
  });

  it("refuses a field that names an undeclared section", () => {
    expect(() =>
      defineForm(z.object({ url: field.text({ section: "tagret" }) }), {
        sections: [{ id: "target", title: "Target" }],
      }),
    ).toThrow(/undeclared section "tagret"/);
  });

  it("serializes a resource field that searches within a sibling, and refuses an unknown sibling", () => {
    const system = foreignResourceType({ qualified: "catalog.system" });
    const check = foreignResourceType({ qualified: "healthcheck.healthcheck" });
    const form = defineForm(
      z.object({
        systemId: field.resource({ type: system, action: "manage" }),
        checkId: field.resource({ type: check, action: "read", within: "systemId" }).optional(),
      }),
    );
    const properties = form.toJsonSchema().properties as Record<string, Record<string, unknown>>;
    expect(properties.checkId["x-resource"]).toEqual({
      type: "healthcheck.healthcheck",
      action: "read",
      within: "systemId",
    });
    expect(() =>
      defineForm(
        z.object({ checkId: field.resource({ type: check, action: "read", within: "sytemId" }) }),
      ),
    ).toThrow(/searches within unknown field "sytemId"/);
  });
});

describe("registryConfig", () => {
  const providers = defineConfigRegistry({ plugin: { pluginId: "test" }, id: "providers", label: "Provider" });

  it("marks an opaque config with where its part type comes from", () => {
    const input = z.object({
      providerId: z.string(),
      config: registryConfig({ registry: providers, typeField: "providerId" }),
    });
    expect(getRegistryConfigHint(input.shape.config)).toEqual({
      registry: "test.providers",
      typeField: "providerId",
      mode: "replace",
    });
    expect(props(input).config["x-registry-config"]).toMatchObject({ registry: "test.providers" });
    expect(input.parse({ providerId: "p", config: { a: 1 } }).config).toEqual({ a: 1 });
  });

  it("keeps the hint through optional and supports patch updates by object id", () => {
    const update = registryConfig({ registry: providers, objectIdField: "id", mode: "patch" }).optional();
    expect(getRegistryConfigHint(update)).toEqual({
      registry: "test.providers",
      objectIdField: "id",
      mode: "patch",
    });
  });

  it("names the part through a sibling key for configs inside array items", () => {
    const block = z.object({
      type: z.string(),
      config: registryConfig({ registry: providers, typeKey: "type" }),
    });
    expect(getRegistryConfigHint(block.shape.config)).toEqual({
      registry: "test.providers",
      typeKey: "type",
      mode: "replace",
    });
  });

  it("requires a way to find the part", () => {
    expect(() => registryConfig({ registry: providers })).toThrow(/typeField, objectIdField or typeKey/);
  });
});

describe("type safety", () => {
  it("rejects wrong shapes at compile time", () => {
    // @ts-expect-error - a resource type must be a branded ResourceType, not a string
    field.resource({ type: "catalog.system", action: "read" });
    // @ts-expect-error - every enum value needs a label
    field.enum(["a", "b"], { labels: { a: "A" } });
    // @ts-expect-error - an options field takes a defined resolver ref, not a string
    field.options("catalog.systems");
    const kind = defineFieldKind({ plugin: { pluginId: "test" }, id: "typed", valueSchema: z.number() });
    const schema = field.custom(kind);
    const value: number = schema.parse(1);
    expect(value).toBe(1);
  });
});
