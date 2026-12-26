import { describe, expect, it } from "bun:test";
import type { FindabilityCounter } from "@checkstack/navigation-common";
import {
  buildFindabilityReport,
  sanitizeCounters,
  utcDay,
  windowStartDay,
  type FindabilityRow,
} from "./logic";

const counter = (
  partial: Partial<FindabilityCounter> & Pick<FindabilityCounter, "metric">,
): FindabilityCounter => ({
  routeId: "",
  bucket: "",
  count: 1,
  totalMs: 0,
  ...partial,
});

describe("sanitizeCounters", () => {
  it("drops search terms unless the admin keeps them", () => {
    const counters = [
      counter({ metric: "search_zero_results", bucket: "Secret Project 42" }),
    ];
    expect(
      sanitizeCounters({ counters, recordSearchTerms: false })[0].bucket,
    ).toBe("");
    expect(
      sanitizeCounters({ counters, recordSearchTerms: true })[0].bucket,
    ).toBe("secret project #");
  });

  it("re-derives not-found path patterns and drops buckets elsewhere", () => {
    const rows = sanitizeCounters({
      counters: [
        counter({ metric: "dead_end_not_found", bucket: "/incidents/abc/edit" }),
        counter({ metric: "page_view", routeId: "catalog.systems", bucket: "x" }),
      ],
      recordSearchTerms: true,
    });
    expect(rows.map((row) => row.bucket)).toEqual(["/incidents/*", ""]);
  });

  it("zeroes totalMs on untimed metrics and clamps timed sums", () => {
    const rows = sanitizeCounters({
      counters: [
        counter({ metric: "page_view", routeId: "a", totalMs: 5000 }),
        counter({
          metric: "reach_from_home",
          routeId: "a",
          count: 1,
          totalMs: 999_999_999,
        }),
      ],
      recordSearchTerms: false,
    });
    expect(rows[0].totalMs).toBe(0);
    expect(rows[1].totalMs).toBe(30 * 60 * 1000);
  });

  it("merges duplicate keys so one upsert per key suffices", () => {
    const rows = sanitizeCounters({
      counters: [
        counter({ metric: "search_abandoned", bucket: "Foo" }),
        counter({ metric: "search_abandoned", bucket: "BAR", count: 2 }),
      ],
      recordSearchTerms: false,
    });
    expect(rows).toEqual([
      { metric: "search_abandoned", routeId: "", bucket: "", count: 3, totalMs: 0 },
    ]);
  });
});

describe("days", () => {
  it("computes UTC days and window starts", () => {
    const now = new Date("2026-03-01T23:30:00Z");
    expect(utcDay({ now })).toBe("2026-03-01");
    expect(windowStartDay({ now, days: 1 })).toBe("2026-03-01");
    expect(windowStartDay({ now, days: 2 })).toBe("2026-02-28");
  });
});

describe("buildFindabilityReport", () => {
  const rows: FindabilityRow[] = [
    { metric: "page_view", routeId: "a", bucket: "", count: 10, totalMs: 0 },
    { metric: "page_view", routeId: "b", bucket: "", count: 4, totalMs: 0 },
    { metric: "dead_end_bounce", routeId: "a", bucket: "", count: 2, totalMs: 0 },
    { metric: "dead_end_empty", routeId: "b", bucket: "", count: 3, totalMs: 0 },
    { metric: "dead_end_bounce", routeId: "b", bucket: "", count: 1, totalMs: 0 },
    {
      metric: "dead_end_not_found",
      routeId: "",
      bucket: "/old",
      count: 7,
      totalMs: 0,
    },
    { metric: "reach_from_start", routeId: "a", bucket: "", count: 2, totalMs: 4000 },
    { metric: "reach_from_home", routeId: "b", bucket: "", count: 1, totalMs: 9000 },
    { metric: "search_navigate", routeId: "b", bucket: "x", count: 3, totalMs: 0 },
    { metric: "search_navigate", routeId: "b", bucket: "y", count: 2, totalMs: 0 },
    { metric: "search_zero_results", routeId: "a", bucket: "q", count: 5, totalMs: 0 },
    { metric: "search_abandoned", routeId: "b", bucket: "q", count: 1, totalMs: 0 },
    { metric: "search_abandoned", routeId: "b", bucket: "z", count: 1, totalMs: 0 },
    { metric: "something_new", routeId: "a", bucket: "", count: 1, totalMs: 0 },
  ];
  const report = buildFindabilityReport({ rows, enabled: true, since: "2026-01-01" });

  it("totals every metric", () => {
    expect(report.totals).toEqual({
      pageViews: 14,
      searchNavigations: 5,
      searchesAbandoned: 2,
      searchesWithoutResults: 5,
      deadEnds: 13,
    });
  });

  it("ranks dead ends by total with page views alongside", () => {
    expect(report.deadEnds).toEqual([
      {
        routeId: "",
        pathPattern: "/old",
        notFound: 7,
        bounces: 0,
        emptyStateExits: 0,
        total: 7,
        pageViews: 0,
      },
      {
        routeId: "b",
        pathPattern: "",
        notFound: 0,
        bounces: 1,
        emptyStateExits: 3,
        total: 4,
        pageViews: 4,
      },
      {
        routeId: "a",
        pathPattern: "",
        notFound: 0,
        bounces: 2,
        emptyStateExits: 0,
        total: 2,
        pageViews: 10,
      },
    ]);
  });

  it("averages time to reach, slowest first", () => {
    expect(report.slowestToReach).toEqual([
      {
        routeId: "b",
        avgMsFromStart: null,
        samplesFromStart: 0,
        avgMsFromHome: 9000,
        samplesFromHome: 1,
      },
      {
        routeId: "a",
        avgMsFromStart: 2000,
        samplesFromStart: 2,
        avgMsFromHome: null,
        samplesFromHome: 0,
      },
    ]);
  });

  it("sums search destinations over terms and groups searches that led nowhere", () => {
    expect(report.searchDestinations).toEqual([{ routeId: "b", count: 5 }]);
    expect(report.searchesLedNowhere).toEqual([
      { term: "q", withoutResults: 5, abandoned: 1 },
      { term: "z", withoutResults: 0, abandoned: 1 },
    ]);
  });

  it("limits each list", () => {
    const limited = buildFindabilityReport({
      rows,
      enabled: true,
      since: "2026-01-01",
      limit: 1,
    });
    expect(limited.deadEnds).toHaveLength(1);
    expect(limited.searchesLedNowhere).toHaveLength(1);
  });
});
