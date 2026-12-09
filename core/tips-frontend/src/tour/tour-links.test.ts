import { describe, expect, it } from "bun:test";
import { resolveRoute } from "@checkstack/common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { hasDistinctOpenTarget, withTourPanel } from "./tour-links";

describe("withTourPanel", () => {
  it("adds the panel and chapter to a plain path", () => {
    expect(withTourPanel({ href: "/incidents", chapterId: "incident.respond" })).toBe(
      "/incidents?panel=tour&chapter=incident.respond",
    );
  });

  it("keeps the target's own query", () => {
    expect(
      withTourPanel({ href: "/systems?create=true", chapterId: "catalog.map" }),
    ).toBe("/systems?create=true&panel=tour&chapter=catalog.map");
  });
});

describe("hasDistinctOpenTarget", () => {
  const route = healthcheckRoutes.routes.config;
  const gate = {} as never;

  it("drops 'Open it' when the action goes to the same page", () => {
    expect(
      hasDistinctOpenTarget({
        step: { route, action: { label: "Open health checks", gate, href: resolveRoute(route) } },
      }),
    ).toBe(false);
  });

  it("keeps it when the action goes elsewhere, or there is no action", () => {
    expect(
      hasDistinctOpenTarget({
        step: { route, action: { label: "Add", gate, href: "/systems?create=true" } },
      }),
    ).toBe(true);
    expect(hasDistinctOpenTarget({ step: { route } })).toBe(true);
    expect(hasDistinctOpenTarget({ step: {} })).toBe(false);
  });
});
