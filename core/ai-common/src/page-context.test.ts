import { describe, expect, test } from "bun:test";
import {
  ChatPageContextSchema,
  PAGE_CONTEXT_LIMITS,
  clampPageContext,
} from "./page-context";

describe("clampPageContext", () => {
  test("keeps a normal page context and validates against the schema", () => {
    const context = clampPageContext({
      path: "/systems/s1",
      routeId: "catalog.systemDetail",
      trail: ["Systems", "checkout-api"],
      params: { systemId: "s1" },
      subjects: [
        { resourceType: "catalog.system", id: "s1", label: "checkout-api" },
      ],
    });
    expect(context).toEqual({
      path: "/systems/s1",
      routeId: "catalog.systemDetail",
      trail: ["Systems", "checkout-api"],
      params: { systemId: "s1" },
      subjects: [
        { resourceType: "catalog.system", id: "s1", label: "checkout-api" },
      ],
    });
    expect(ChatPageContextSchema.safeParse(context).success).toBe(true);
  });

  test("drops empty fields", () => {
    expect(
      clampPageContext({
        path: "/",
        trail: [" "],
        params: { tab: "" },
        subjects: [],
      }),
    ).toEqual({ path: "/" });
  });

  test("returns undefined for an empty path", () => {
    expect(clampPageContext({ path: "  " })).toBeUndefined();
  });

  test("trims oversized input so the schema still accepts it", () => {
    const long = "x".repeat(1000);
    const context = clampPageContext({
      path: `/${long}`,
      routeId: long,
      trail: Array.from({ length: 20 }, (_, i) => `${i}-${long}`),
      params: Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [`p${i}`, long]),
      ),
      subjects: Array.from({ length: 30 }, (_, i) => ({
        resourceType: "catalog.system",
        id: `s${i}`,
        label: long,
      })),
    });
    expect(context?.trail).toHaveLength(PAGE_CONTEXT_LIMITS.trail);
    // The deepest crumbs are kept (the current page is last).
    expect(context?.trail?.at(-1)?.startsWith("19-")).toBe(true);
    expect(context?.subjects).toHaveLength(PAGE_CONTEXT_LIMITS.subjects);
    expect(Object.keys(context?.params ?? {})).toHaveLength(
      PAGE_CONTEXT_LIMITS.params,
    );
    expect(ChatPageContextSchema.safeParse(context).success).toBe(true);
  });

  test("keeps a trimmed, clamped subject summary and drops an empty one", () => {
    const context = clampPageContext({
      path: "/x",
      subjects: [
        {
          resourceType: "catalog.system",
          id: "s1",
          summary: `  ${"y".repeat(1000)}  `,
        },
        { resourceType: "catalog.system", id: "s2", summary: "   " },
      ],
    });
    expect(context?.subjects?.[0]?.summary).toHaveLength(
      PAGE_CONTEXT_LIMITS.summary,
    );
    expect(context?.subjects?.[1]).not.toHaveProperty("summary");
    expect(ChatPageContextSchema.safeParse(context).success).toBe(true);
  });

  test("drops subjects with an oversized id rather than truncating it", () => {
    const context = clampPageContext({
      path: "/x",
      subjects: [{ resourceType: "t", id: "i".repeat(300) }],
    });
    expect(context?.subjects).toBeUndefined();
  });
});
