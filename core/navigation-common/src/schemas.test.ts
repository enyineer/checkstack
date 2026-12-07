import { describe, expect, it } from "bun:test";
import {
  NAV_KEY_MAX_LENGTH,
  NavPreferencesSchema,
  NavTargetSchema,
  navTargetKey,
} from "./schemas";

describe("navTargetKey", () => {
  it("keys a resource target by qualified type and id", () => {
    expect(
      navTargetKey({
        target: {
          kind: "resource",
          resourceType: "catalog.system",
          resourceId: "sys-1",
        },
      }),
    ).toBe("r:catalog.system:sys-1");
  });

  it("keys a bare page target by route id", () => {
    expect(
      navTargetKey({ target: { kind: "page", routeId: "catalog.config" } }),
    ).toBe("p:catalog.config");
  });

  it("is independent of param insertion order", () => {
    const a = navTargetKey({
      target: { kind: "page", routeId: "x.detail", params: { b: "2", a: "1" } },
    });
    const b = navTargetKey({
      target: { kind: "page", routeId: "x.detail", params: { a: "1", b: "2" } },
    });
    expect(a).toBe(b);
    expect(a).toBe("p:x.detail?a=1&b=2");
  });

  it("encodes params so separators in values cannot collide", () => {
    const key = navTargetKey({
      target: { kind: "page", routeId: "r", params: { a: "1&b=2" } },
    });
    expect(key).toBe("p:r?a=1%26b%3D2");
    expect(key).not.toBe(
      navTargetKey({
        target: { kind: "page", routeId: "r", params: { a: "1", b: "2" } },
      }),
    );
  });

  it("appends search, ignoring a leading question mark", () => {
    const withMark = navTargetKey({
      target: { kind: "page", routeId: "r", search: "?tab=groups" },
    });
    const without = navTargetKey({
      target: { kind: "page", routeId: "r", search: "tab=groups" },
    });
    expect(withMark).toBe("p:r#tab=groups");
    expect(without).toBe(withMark);
  });

  it("treats empty params and search like absent ones", () => {
    expect(
      navTargetKey({
        target: { kind: "page", routeId: "r", params: {}, search: "" },
      }),
    ).toBe("p:r");
  });

  it("never collides a page with a resource", () => {
    const page = navTargetKey({ target: { kind: "page", routeId: "a" } });
    const resource = navTargetKey({
      target: { kind: "resource", resourceType: "a", resourceId: "a" },
    });
    expect(page.startsWith("p:")).toBe(true);
    expect(resource.startsWith("r:")).toBe(true);
    expect(page).not.toBe(resource);
  });
});

describe("NavTargetSchema", () => {
  it("accepts both kinds", () => {
    expect(
      NavTargetSchema.safeParse({
        kind: "resource",
        resourceType: "catalog.system",
        resourceId: "s1",
      }).success,
    ).toBe(true);
    expect(
      NavTargetSchema.safeParse({
        kind: "page",
        routeId: "catalog.config",
        params: { id: "1" },
        search: "?tab=groups",
      }).success,
    ).toBe(true);
  });

  it("rejects empty ids and unknown kinds", () => {
    expect(
      NavTargetSchema.safeParse({
        kind: "resource",
        resourceType: "",
        resourceId: "s1",
      }).success,
    ).toBe(false);
    expect(NavTargetSchema.safeParse({ kind: "link", url: "x" }).success).toBe(
      false,
    );
  });

  it("rejects a page whose key would exceed the key limit", () => {
    const params: Record<string, string> = {};
    for (let i = 0; i < 20; i++) params[`p${i}`] = "x".repeat(150);
    const result = NavTargetSchema.safeParse({
      kind: "page",
      routeId: "r",
      params,
    });
    expect(result.success).toBe(false);
    expect(NAV_KEY_MAX_LENGTH).toBeGreaterThan(200);
  });
});

describe("NavPreferencesSchema", () => {
  it("allows a null default environment", () => {
    expect(
      NavPreferencesSchema.safeParse({ defaultEnvironmentId: null }).success,
    ).toBe(true);
  });

  it("partial input allows omitting the field", () => {
    expect(NavPreferencesSchema.partial().safeParse({}).success).toBe(true);
  });
});
