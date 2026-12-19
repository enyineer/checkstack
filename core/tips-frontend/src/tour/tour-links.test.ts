import { describe, expect, it } from "bun:test";
import { resolveRoute } from "@checkstack/common";
import { widgetsRoutes } from "../testing/fixture-plugin.test-utils";
import { hasDistinctOpenTarget, withTourPanel } from "./tour-links";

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

describe("hasDistinctOpenTarget", () => {
  const route = widgetsRoutes.routes.galleries;
  const gate = {} as never;

  it("drops 'Open it' when the action goes to the same page", () => {
    expect(
      hasDistinctOpenTarget({
        step: { route, action: { label: "Open galleries", gate, href: resolveRoute(route) } },
      }),
    ).toBe(false);
  });

  it("keeps it when the action goes elsewhere, or there is no action", () => {
    expect(
      hasDistinctOpenTarget({
        step: { route, action: { label: "Add", gate, href: "/widgets?create=true" } },
      }),
    ).toBe(true);
    expect(hasDistinctOpenTarget({ step: { route } })).toBe(true);
    expect(hasDistinctOpenTarget({ step: {} })).toBe(false);
  });
});
