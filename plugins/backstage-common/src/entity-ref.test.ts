import { describe, expect, it } from "bun:test";

import {
  BACKSTAGE_SOURCE_REF_PREFIX,
  backstageEntityRefSchema,
  backstageSourceRef,
  formatBackstageEntityRef,
  parseBackstageEntityRef,
  parseBackstageSourceRef,
} from "./index";

describe("parseBackstageEntityRef", () => {
  it("parses a well-formed ref", () => {
    expect(parseBackstageEntityRef({ ref: "component:default/payments-api" })).toEqual({
      kind: "component",
      namespace: "default",
      name: "payments-api",
    });
  });

  it("rejects malformed refs", () => {
    for (const ref of [
      "",
      "component",
      "component:default",
      "component:/payments-api",
      ":default/payments-api",
      "component:default/",
      "component:default/a/b",
      "component:def ault/payments",
    ]) {
      expect(parseBackstageEntityRef({ ref }), `ref ${ref} should not parse`).toBeUndefined();
    }
  });

  it("round-trips through the formatter", () => {
    const ref = { kind: "system", namespace: "acme", name: "payments" };
    expect(formatBackstageEntityRef({ ref })).toBe("system:acme/payments");
  });

  it("validates with the schema", () => {
    expect(backstageEntityRefSchema.safeParse("component:default/payments-api").success).toBe(true);
    expect(backstageEntityRefSchema.safeParse("not a ref").success).toBe(false);
  });
});

describe("backstage source refs", () => {
  it("derives a source-agnostic identity", () => {
    const sourceRef = backstageSourceRef({
      ref: { kind: "component", namespace: "default", name: "payments-api" },
    });
    expect(sourceRef).toBe(`${BACKSTAGE_SOURCE_REF_PREFIX}default/component/payments-api`);
  });

  it("parses a source ref back to its entity ref", () => {
    expect(parseBackstageSourceRef({ sourceRef: "backstage:default/component/payments-api" })).toEqual(
      { kind: "component", namespace: "default", name: "payments-api" },
    );
  });

  it("rejects a source ref that is not a Backstage one", () => {
    expect(parseBackstageSourceRef({ sourceRef: "github:owner/repo/file.yaml" })).toBeUndefined();
    expect(parseBackstageSourceRef({ sourceRef: "backstage:default/component" })).toBeUndefined();
    expect(parseBackstageSourceRef({ sourceRef: "backstage:default/component/a/b" })).toBeUndefined();
  });
});
