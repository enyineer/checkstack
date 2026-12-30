import { describe, expect, it } from "bun:test";
import {
  entityRefSchema,
  extractEntityRefs,
  type EntityRef,
} from "./entity-ref";
import { z } from "zod";
import { entityRefTo } from "./entity-ref";

const V = "checkstack.dev/v1";

describe("entityRefSchema", () => {
  it("validates a well-formed entity ref", () => {
    const result = entityRefSchema.safeParse({
      apiVersion: V,
      kind: "Healthcheck",
      name: "payment-db-check",
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing kind", () => {
    const result = entityRefSchema.safeParse({ apiVersion: V, name: "foo" });
    expect(result.success).toBe(false);
  });

  it("rejects missing name", () => {
    const result = entityRefSchema.safeParse({ apiVersion: V, kind: "System" });
    expect(result.success).toBe(false);
  });

  it("rejects empty kind", () => {
    const result = entityRefSchema.safeParse({ apiVersion: V, kind: "", name: "foo" });
    expect(result.success).toBe(false);
  });

  it("rejects empty name", () => {
    const result = entityRefSchema.safeParse({ apiVersion: V, kind: "System", name: "" });
    expect(result.success).toBe(false);
  });
});

describe("extractEntityRefs", () => {
  it("extracts a single ref from a flat object", () => {
    const spec = {
      ref: { apiVersion: V, kind: "Healthcheck", name: "db-check" },
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([{ apiVersion: V, kind: "Healthcheck", name: "db-check" }]);
  });

  it("extracts multiple refs from an array", () => {
    const spec = {
      healthchecks: [
        { ref: { apiVersion: V, kind: "Healthcheck", name: "db-check" } },
        { ref: { apiVersion: V, kind: "Healthcheck", name: "api-check" } },
      ],
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([
      { apiVersion: V, kind: "Healthcheck", name: "db-check" },
      { apiVersion: V, kind: "Healthcheck", name: "api-check" },
    ]);
  });

  it("extracts refs from deeply nested structures", () => {
    const spec = {
      level1: {
        level2: {
          level3: { apiVersion: V, kind: "System", name: "nested-sys" },
        },
      },
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([{ apiVersion: V, kind: "System", name: "nested-sys" }]);
  });

  it("ignores objects with non-string kind or name", () => {
    const spec = {
      notARef1: { apiVersion: V, kind: 123, name: "foo" },
      notARef2: { apiVersion: V, kind: "System", name: 456 },
      notARef3: { apiVersion: V, kind: true, name: false },
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([]);
  });

  it("ignores objects with empty kind or name", () => {
    const spec = {
      emptyKind: { apiVersion: V, kind: "", name: "foo" },
      emptyName: { apiVersion: V, kind: "System", name: "" },
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([]);
  });

  it("ignores primitives, nulls, and strings", () => {
    const spec = {
      str: "just a string",
      num: 42,
      bool: true,
      nil: null,
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([]);
  });

  it("does not recurse into matched refs (no double-counting)", () => {
    const ref: EntityRef = { apiVersion: V, kind: "Healthcheck", name: "db-check" };
    const spec = { ref };
    const refs = extractEntityRefs(spec);
    // Should find exactly one ref, not recurse into it
    expect(refs).toHaveLength(1);
  });

  it("handles mixed valid and invalid entries", () => {
    const spec = {
      items: [
        { ref: { apiVersion: V, kind: "Healthcheck", name: "valid" } },
        { ref: "invalid-string" },
        { ref: { apiVersion: V, kind: "System", name: "also-valid" } },
        { ref: null },
      ],
    };
    const refs = extractEntityRefs(spec);
    expect(refs).toEqual([
      { apiVersion: V, kind: "Healthcheck", name: "valid" },
      { apiVersion: V, kind: "System", name: "also-valid" },
    ]);
  });
});

describe("entityRefTo", () => {
  it("requires the apiVersion of the target kind", () => {
    const ref = entityRefTo({ kind: "System" });
    expect(ref.safeParse({ kind: "System", name: "a" }).success).toBe(false);
    expect(ref.safeParse({ apiVersion: V, kind: "System", name: "a" }).success).toBe(true);
    expect(ref.safeParse({ apiVersion: "acme.com/v1", kind: "System", name: "a" }).success).toBe(false);
  });

  it("targets a kind of another namespace", () => {
    const ref = entityRefTo({ apiVersion: "acme.com/v1", kind: "System" });
    expect(ref.safeParse({ apiVersion: "acme.com/v1", kind: "System", name: "a" }).success).toBe(true);
    expect(ref.safeParse({ apiVersion: V, kind: "System", name: "a" }).success).toBe(false);
  });

  it("does not compile without apiVersion or with another kind", () => {
    const schema = entityRefTo({ kind: "System" });
    // @ts-expect-error: a reference always names its apiVersion.
    const missing: z.infer<typeof schema> = { kind: "System", name: "a" };
    // @ts-expect-error: the kind is fixed.
    const wrong: z.infer<typeof schema> = { apiVersion: V, kind: "Group", name: "a" };
    expect([missing, wrong]).toHaveLength(2);
  });
});
