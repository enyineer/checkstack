import { describe, expect, it } from "bun:test";
import {
  BOUNCE_MS,
  FindabilityTracker,
  HOME_ROUTE_ID,
  SEARCH_ATTRIBUTION_MS,
  findabilityRouteId,
} from "./findability.logic";

function tracker({ recordSearchTerms = false } = {}) {
  return new FindabilityTracker({ startedAt: 0, recordSearchTerms });
}

const sorted = (t: FindabilityTracker) =>
  t
    .drain()
    .map((c) => `${c.metric}|${c.routeId}|${c.bucket}|${c.count}|${c.totalMs}`)
    .toSorted();

describe("FindabilityTracker", () => {
  it("counts page views and ignores re-renders of the same path", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 5 });
    expect(sorted(t)).toEqual(["page_view|a||1|0"]);
  });

  it("counts the page view once a late-loading route resolves", () => {
    const t = tracker();
    t.onNavigate({ routeId: "", pathname: "/a", isBack: false, at: 0 });
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 50 });
    expect(sorted(t)).toEqual(["page_view|a||1|0"]);
  });

  it("records time to reach from app start, skipping the landing page", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 100 });
    t.onNavigate({ routeId: "b", pathname: "/b", isBack: false, at: 20_000 });
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 40_000 });
    t.onNavigate({ routeId: "b", pathname: "/b", isBack: false, at: 60_000 });
    expect(sorted(t)).toEqual([
      "page_view|a||2|0",
      "page_view|b||2|0",
      "reach_from_start|b||1|20000",
    ]);
  });

  it("records time to reach from Home, once per route per Home visit", () => {
    const t = tracker();
    t.onNavigate({ routeId: HOME_ROUTE_ID, pathname: "/", isBack: false, at: 0 });
    t.onNavigate({ routeId: "x", pathname: "/x", isBack: false, at: 30_000 });
    t.onNavigate({ routeId: "y", pathname: "/y", isBack: false, at: 50_000 });
    t.onNavigate({ routeId: "x", pathname: "/x/2", isBack: false, at: 60_000 });
    t.onNavigate({ routeId: HOME_ROUTE_ID, pathname: "/", isBack: false, at: 70_000 });
    t.onNavigate({ routeId: "x", pathname: "/x", isBack: false, at: 75_000 });
    const lines = sorted(t).filter((line) => line.startsWith("reach_from_home"));
    expect(lines).toEqual([
      "reach_from_home|x||2|35000",
      "reach_from_home|y||1|50000",
    ]);
  });

  it("drops implausibly slow arrivals", () => {
    const t = tracker();
    t.onNavigate({ routeId: HOME_ROUTE_ID, pathname: "/", isBack: false, at: 0 });
    t.onNavigate({ routeId: "x", pathname: "/x", isBack: false, at: 31 * 60_000 });
    expect(sorted(t).some((line) => line.startsWith("reach_"))).toBe(false);
  });

  it("counts a quick back-out as a bounce of the page left", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onNavigate({ routeId: "b", pathname: "/b", isBack: false, at: 20_000 });
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: true, at: 22_000 });
    expect(sorted(t)).toContain("dead_end_bounce|b||1|0");
  });

  it("does not count a slow back or a forward move as a bounce", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onNavigate({ routeId: "b", pathname: "/b", isBack: false, at: 1000 });
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: true, at: 1000 + BOUNCE_MS });
    t.onNavigate({ routeId: "c", pathname: "/c", isBack: false, at: 30_000 });
    t.onNavigate({ routeId: "d", pathname: "/d", isBack: false, at: 31_000 });
    expect(sorted(t).some((line) => line.startsWith("dead_end"))).toBe(false);
  });

  it("counts a quick exit from an empty state", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onEvent({ event: { type: "page.emptyState" }, pathname: "/a", at: 10 });
    t.onNavigate({ routeId: "b", pathname: "/b", isBack: false, at: 3000 });
    expect(sorted(t)).toContain("dead_end_empty|a||1|0");
  });

  it("counts not-found once per arrival with a coarse path pattern", () => {
    const t = tracker();
    t.onNavigate({ routeId: "", pathname: "/old/123", isBack: false, at: 0 });
    t.onEvent({ event: { type: "page.notFound" }, pathname: "/old/123", at: 1 });
    t.onEvent({ event: { type: "page.notFound" }, pathname: "/old/123", at: 2 });
    expect(sorted(t)).toEqual(["dead_end_not_found||/old/*|1|0"]);
  });

  it("applies a page event that arrives before the navigation it belongs to", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onEvent({ event: { type: "page.notFound" }, pathname: "/gone", at: 5 });
    t.onNavigate({ routeId: "", pathname: "/gone", isBack: false, at: 6 });
    expect(sorted(t)).toContain("dead_end_not_found||/gone|1|0");
  });

  it("attributes a palette choice to the next navigation", () => {
    const t = tracker({ recordSearchTerms: true });
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onEvent({
      event: { type: "search.selected", query: "Alert Rules", resultCount: 3 },
      pathname: "/a",
      at: 100,
    });
    t.onNavigate({ routeId: "b", pathname: "/b", isBack: false, at: 200 });
    expect(sorted(t)).toContain("search_navigate|b|alert rules|1|0");
  });

  it("does not attribute a late navigation to an old palette choice", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onEvent({
      event: { type: "search.selected", query: "x", resultCount: 1 },
      pathname: "/a",
      at: 100,
    });
    t.onNavigate({
      routeId: "b",
      pathname: "/b",
      isBack: false,
      at: 101 + SEARCH_ATTRIBUTION_MS,
    });
    expect(sorted(t).some((line) => line.startsWith("search_navigate"))).toBe(false);
  });

  it("splits searches that led nowhere into zero-result and abandoned, without terms by default", () => {
    const t = tracker();
    t.onNavigate({ routeId: "a", pathname: "/a", isBack: false, at: 0 });
    t.onEvent({
      event: { type: "search.abandoned", query: "secret", resultCount: 0 },
      pathname: "/a",
      at: 1,
    });
    t.onEvent({
      event: { type: "search.abandoned", query: "other", resultCount: 4 },
      pathname: "/a",
      at: 2,
    });
    expect(sorted(t)).toEqual([
      "page_view|a||1|0",
      "search_abandoned|a||1|0",
      "search_zero_results|a||1|0",
    ]);
  });

  it("drains in batches and empties the buffer", () => {
    const t = tracker();
    for (let i = 0; i < 5; i++) {
      t.onNavigate({ routeId: `r${i}`, pathname: `/r${i}`, isBack: false, at: i * 60_000 });
    }
    expect(t.drain({ max: 3 })).toHaveLength(3);
    expect(t.pending).toBeGreaterThan(0);
    t.drain();
    expect(t.pending).toBe(0);
  });
});

describe("findabilityRouteId", () => {
  it("prefers the matched route, maps / to Home and others to empty", () => {
    expect(findabilityRouteId({ matchedRouteId: "c.x", pathname: "/x" })).toBe("c.x");
    expect(findabilityRouteId({ matchedRouteId: undefined, pathname: "/" })).toBe(
      HOME_ROUTE_ID,
    );
    expect(findabilityRouteId({ matchedRouteId: undefined, pathname: "/nope" })).toBe("");
  });
});
