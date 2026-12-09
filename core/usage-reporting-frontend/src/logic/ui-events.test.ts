import { describe, expect, it } from "bun:test";
import {
  isReportableRouteId,
  MAX_UI_COUNT,
  MAX_UI_ROUTE_ENTRIES,
  RecordUiEventsInputSchema,
} from "@checkstack/usage-reporting-common";
import {
  resolveCountedRouteId,
  UiEventBatcher,
} from "./ui-events";

describe("isReportableRouteId", () => {
  it("accepts <plugin>.<route> ids only", () => {
    expect(isReportableRouteId({ routeId: "catalog.systems" })).toBe(true);
    expect(isReportableRouteId({ routeId: "home" })).toBe(true);
    expect(isReportableRouteId({ routeId: "homepage" })).toBe(false);
    expect(isReportableRouteId({ routeId: "/systems/42?x=1" })).toBe(false);
    expect(isReportableRouteId({ routeId: "" })).toBe(false);
  });
});

describe("resolveCountedRouteId", () => {
  it("counts the Home page as `home`", () => {
    expect(resolveCountedRouteId({ matchedRouteId: undefined, pathname: "/" })).toBe("home");
    expect(resolveCountedRouteId({ matchedRouteId: undefined, pathname: "//" })).toBe("home");
  });

  it("prefers a registered route's id", () => {
    expect(
      resolveCountedRouteId({ matchedRouteId: "catalog.systems", pathname: "/systems" }),
    ).toBe("catalog.systems");
  });

  it("leaves other unmatched paths uncounted, and never leaks the path", () => {
    expect(resolveCountedRouteId({ matchedRouteId: undefined, pathname: "/old/url" })).toBeUndefined();
    expect(resolveCountedRouteId({ matchedRouteId: undefined, pathname: "/homepage" })).toBeUndefined();
  });
});

describe("UiEventBatcher", () => {
  it("aggregates views per route id and counts the nav source", () => {
    const batcher = new UiEventBatcher();
    batcher.recordNavigation({
      routeId: "catalog.systems",
      pathname: "/systems",
      source: "sidebar",
    });
    batcher.recordNavigation({
      routeId: "healthcheck.list",
      pathname: "/health-checks",
      source: "commandPalette",
    });
    batcher.recordNavigation({
      routeId: "catalog.systems",
      pathname: "/systems/",
      source: undefined,
    });
    const batch = batcher.drain();
    expect(batch?.routeViews).toEqual([
      { routeId: "catalog.systems", count: 2 },
      { routeId: "healthcheck.list", count: 1 },
    ]);
    expect(batch?.navSources).toEqual([
      { source: "sidebar", count: 1 },
      { source: "commandPalette", count: 1 },
      { source: "other", count: 1 },
    ]);
  });

  it("counts a Home view", () => {
    const batcher = new UiEventBatcher();
    expect(batcher.recordNavigation({ routeId: "home", pathname: "/", source: "sidebar" })).toBe(true);
    expect(batcher.drain()?.routeViews).toEqual([{ routeId: "home", count: 1 }]);
  });

  it("ignores a repeat of the same pathname and unreportable routes", () => {
    const batcher = new UiEventBatcher();
    expect(
      batcher.recordNavigation({
        routeId: "catalog.systems",
        pathname: "/systems",
        source: "link",
      }),
    ).toBe(true);
    expect(
      batcher.recordNavigation({
        routeId: "catalog.systems",
        pathname: "/systems",
        source: "link",
      }),
    ).toBe(false);
    expect(
      batcher.recordNavigation({
        routeId: undefined,
        pathname: "/nowhere",
        source: "link",
      }),
    ).toBe(false);
    expect(
      batcher.recordNavigation({
        routeId: "/systems/42?x=1",
        pathname: "/systems/42",
        source: "link",
      }),
    ).toBe(false);
    expect(batcher.drain()?.routeViews).toEqual([
      { routeId: "catalog.systems", count: 1 },
    ]);
  });

  it("counts legacy redirects and not-found hits", () => {
    const batcher = new UiEventBatcher();
    batcher.recordLegacyRedirect();
    batcher.recordLegacyRedirect();
    batcher.recordNotFound();
    expect(batcher.drain()).toMatchObject({
      legacyRedirects: 2,
      notFound: 1,
      routeViews: [],
    });
  });

  it("returns nothing and stays empty after a drain", () => {
    const batcher = new UiEventBatcher();
    expect(batcher.drain()).toBeUndefined();
    batcher.recordNotFound();
    expect(batcher.drain()).toBeDefined();
    expect(batcher.pending).toBe(false);
    expect(batcher.drain()).toBeUndefined();
  });

  it("produces batches the contract accepts, splitting oversized counts", () => {
    const batcher = new UiEventBatcher();
    for (let index = 0; index < MAX_UI_COUNT + 5; index += 1) {
      batcher.recordNavigation({
        routeId: "catalog.systems",
        pathname: `/p${index}`,
        source: "sidebar",
      });
    }
    const first = batcher.drain();
    expect(first?.routeViews).toEqual([
      { routeId: "catalog.systems", count: MAX_UI_COUNT },
    ]);
    expect(RecordUiEventsInputSchema.safeParse(first).success).toBe(true);
    const second = batcher.drain();
    expect(second?.routeViews).toEqual([
      { routeId: "catalog.systems", count: 5 },
    ]);
    expect(batcher.drain()).toBeUndefined();
  });

  it("carries entries beyond the per-batch cap to the next drain", () => {
    const batcher = new UiEventBatcher();
    for (let index = 0; index < MAX_UI_ROUTE_ENTRIES + 3; index += 1) {
      batcher.recordNavigation({
        routeId: `plugin.route${index}`,
        pathname: `/r${index}`,
        source: "link",
      });
    }
    expect(batcher.drain()?.routeViews).toHaveLength(MAX_UI_ROUTE_ENTRIES);
    expect(batcher.drain()?.routeViews).toHaveLength(3);
  });
});
