import { describe, expect, test } from "bun:test";
import {
  fullViewHref,
  pageContextLabel,
  toChatPageContext,
  type ShellPageContext,
} from "./page-context.logic";

const systemPage: ShellPageContext = {
  routeId: "catalog.systemDetail",
  path: "/systems/s1",
  params: { systemId: "s1" },
  trail: ["Systems", "checkout-api"],
  subjects: [],
};

describe("toChatPageContext", () => {
  test("maps the shell page context", () => {
    expect(toChatPageContext({ page: systemPage, enabled: true })).toEqual({
      path: "/systems/s1",
      routeId: "catalog.systemDetail",
      params: { systemId: "s1" },
      trail: ["Systems", "checkout-api"],
    });
  });

  test("sends nothing when the user turned page context off", () => {
    expect(
      toChatPageContext({ page: systemPage, enabled: false }),
    ).toBeUndefined();
  });

  test("keeps declared subjects", () => {
    const context = toChatPageContext({
      page: {
        ...systemPage,
        subjects: [
          { resourceType: "catalog.system", id: "s1", label: "checkout-api" },
        ],
      },
      enabled: true,
    });
    expect(context?.subjects).toEqual([
      { resourceType: "catalog.system", id: "s1", label: "checkout-api" },
    ]);
  });
});

describe("pageContextLabel", () => {
  test("prefers a declared subject's label", () => {
    expect(
      pageContextLabel({
        page: {
          ...systemPage,
          subjects: [{ resourceType: "x", id: "1", label: "INC-12" }],
        },
      }),
    ).toBe("INC-12");
  });

  test("falls back to the deepest crumb, then the path", () => {
    expect(pageContextLabel({ page: systemPage })).toBe("checkout-api");
    expect(
      pageContextLabel({ page: { ...systemPage, trail: [], path: "/" } }),
    ).toBe("Home");
    expect(
      pageContextLabel({ page: { ...systemPage, trail: [], path: "/x" } }),
    ).toBe("/x");
  });
});

describe("fullViewHref", () => {
  test("carries the open conversation", () => {
    expect(fullViewHref({ base: "/assistant", conversationId: "c 1" })).toBe(
      "/assistant?conversation=c%201",
    );
    expect(fullViewHref({ base: "/assistant", conversationId: undefined })).toBe(
      "/assistant",
    );
  });
});
