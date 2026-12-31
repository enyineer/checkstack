import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { mergePartialUpdate, partialUpdate, wholeValue } from "./partial-update";
import { getConfigMeta, withConfigMeta } from "./zod-config";

const Schema = z.object({
  name: z.string().min(1).describe("The name"),
  days: z.number().int().min(1).default(30).describe("Days to keep"),
  note: z.string().nullable().default(null),
  tags: z.array(z.object({ id: z.string(), on: z.boolean().default(true) })).default([]),
  sampling: z
    .object({
      rate: z.number().default(0.1),
      keepErrors: z.boolean().default(true),
      label: z.string().optional(),
    })
    .default({ rate: 0.1, keepErrors: true }),
  rules: z.object({ map: z.string().optional() }).optional(),
});

describe("partialUpdate", () => {
  it("documents the bug it replaces: .partial() re-applies defaults", () => {
    expect(Schema.partial().parse({})).not.toEqual({});
  });

  it("parses {} to {} at every level", () => {
    const update = partialUpdate(Schema);
    expect(update.parse({})).toEqual({});
    expect(update.parse({ sampling: {} })).toEqual({ sampling: {} });
  });

  it("keeps the constraints, the null and the defaults of list elements", () => {
    const update = partialUpdate(Schema);
    expect(update.safeParse({ days: 0 }).success).toBe(false);
    expect(update.parse({ note: null })).toEqual({ note: null });
    expect(update.parse({ tags: [{ id: "a" }] })).toEqual({ tags: [{ id: "a", on: true }] });
  });

  it("types the result without the defaults", () => {
    const parsed = partialUpdate(Schema).parse({ sampling: { rate: 1 } });
    const days: number | undefined = parsed.days;
    const keep: boolean | undefined = parsed.sampling?.keepErrors;
    expect([days, keep]).toEqual([undefined, undefined]);
  });

  it("keeps descriptions and config metadata set on the default wrapper", () => {
    const base = z.object({
      days: withConfigMeta({ schema: z.number().default(3), meta: { "x-unit": "days" } }).describe("Days"),
    });
    const json = z.toJSONSchema(partialUpdate(base), { io: "input" });
    expect(json).toMatchObject({ properties: { days: { description: "Days" } } });
    expect(json).not.toMatchObject({ properties: { days: { default: 3 } } });
    expect(getConfigMeta(partialUpdate(base).shape.days)).toMatchObject({ "x-unit": "days" });
    // The source schema is untouched.
    expect(base.parse({})).toEqual({ days: 3 });
  });
});

describe("partialUpdate: strict and whole-value objects", () => {
  it("keeps a strict object strict", () => {
    const update = partialUpdate(z.object({ a: z.number().default(1) }).strict());
    expect(update.safeParse({ b: 1 }).success).toBe(false);
  });

  it("leaves an object marked as a whole value complete", () => {
    const base = z.object({ doc: wholeValue(z.object({ mode: z.string().default("single") })) });
    expect(partialUpdate(base).parse({ doc: {} })).toEqual({ doc: { mode: "single" } });
    const current: { doc: Record<string, unknown> } = {
      doc: { mode: "queued", extra: 1 },
    };
    expect(
      mergePartialUpdate({
        schema: base,
        current,
        update: { doc: { mode: "single" } },
      }),
    ).toEqual({ doc: { mode: "single" } });
  });
});

describe("mergePartialUpdate", () => {
  const current = Schema.parse({
    name: "a",
    days: 7,
    note: "keep",
    tags: [{ id: "x" }],
    sampling: { rate: 0.9, keepErrors: false, label: "l" },
    rules: { map: "m" },
  });

  it("leaves every omitted field untouched, nested ones too", () => {
    const update = partialUpdate(Schema).parse({ sampling: { rate: 0.5 } });
    expect(mergePartialUpdate({ schema: Schema, current, update })).toEqual({
      ...current,
      sampling: { rate: 0.5, keepErrors: false, label: "l" },
    });
  });

  it("replaces lists and default-free objects as one value, and applies null", () => {
    const update = partialUpdate(Schema).parse({ tags: [], note: null, rules: {} });
    const next = mergePartialUpdate({ schema: Schema, current, update });
    expect(next.tags).toEqual([]);
    expect(next.note).toBeNull();
    expect(next.rules).toEqual({});
  });

  it("does not modify the stored value", () => {
    const before = structuredClone(current);
    mergePartialUpdate({ schema: Schema, current, update: { sampling: { rate: 0 } } });
    expect(current).toEqual(before);
  });
});
