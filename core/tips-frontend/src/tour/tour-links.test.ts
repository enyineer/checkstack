import { describe, expect, it } from "bun:test";
import { resolveRoute } from "@checkstack/common";
import { widgetsRoutes } from "../testing/fixture-plugin.test-utils";
import { stepTarget, withTourPanel } from "./tour-links";

describe("withTourPanel", () => {
  it("adds the panel and chapter to a plain path", () => {
    expect(withTourPanel({ href: "/incidents", chapterId: "incident.respond" })).toBe(
      "/incidents?panel=tour&chapter=incident.respond",
    );
  });

  it("keeps the target's own query", () => {
    expect(
      withTourPanel({ href: "/widgets?create=true", chapterId: "widgets.map" }),
    ).toBe("/widgets?create=true&panel=tour&chapter=widgets.map");
  });
});

describe("stepTarget", () => {
  const route = widgetsRoutes.routes.galleries;
  const action = { label: "New widget", gate: {} as never, href: "/widgets/new" };

  it("gives a step one button: its action when allowed, else its page (LATE-39)", () => {
    expect(stepTarget({ step: { route, action }, actionAllowed: true })).toEqual({
      label: "New widget",
      href: "/widgets/new",
    });
    expect(stepTarget({ step: { route, action }, actionAllowed: false })).toEqual({
      label: "Open it",
      href: resolveRoute(route),
    });
    expect(stepTarget({ step: { action }, actionAllowed: false })).toBeUndefined();
    expect(stepTarget({ step: {}, actionAllowed: true })).toBeUndefined();
  });
});
