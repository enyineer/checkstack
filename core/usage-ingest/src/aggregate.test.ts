import { describe, expect, it } from "bun:test";
import {
  aggregateReports,
  foldSmallBuckets,
  statsToDailyRows,
} from "./aggregate";
import type { StoredReport } from "./stored-reports";
import { installationUuid, makeReport } from "./fixtures";

function stored({ n, ...rest }: { n: number } & Parameters<typeof makeReport>[0]): StoredReport {
  const report = makeReport({ installationId: installationUuid({ n }), ...rest });
  return {
    installationId: report.installationId,
    periodStart: report.periodStart,
    payload: JSON.stringify(report),
  };
}

describe("foldSmallBuckets", () => {
  it("folds buckets under the threshold into other, other last", () => {
    const result = foldSmallBuckets({
      counts: new Map([["1.0.0", 7], ["0.9.0", 2], ["0.8.0", 1], ["1.1.0", 5]]),
    });
    expect(result).toEqual([
      { key: "1.0.0", installations: 7 },
      { key: "1.1.0", installations: 5 },
      { key: "other", installations: 3 },
    ]);
  });
});

describe("aggregateReports", () => {
  it("folds every breakdown below 5 installations into other", async () => {
    const rows = [
      ...[1, 2, 3, 4, 5].map((n) => stored({ n })),
      ...[6, 7].map((n) => stored({ n, version: "0.9.0", deployment: "kubernetes" })),
    ];
    const stats = await aggregateReports({ rows, generatedAt: "x" });
    expect(stats.activeInstallations).toBe(7);
    expect(stats.versions).toEqual([
      { key: "1.0.0", installations: 5 },
      { key: "other", installations: 2 },
    ]);
    expect(stats.deployments.map((d) => d.key)).toEqual(["docker", "other"]);
    expect(stats.features.find((f) => f.key === "healthcheck.runs")).toEqual({
      key: "healthcheck.runs",
      total: 70,
      installations: 7,
    });
  });

  it("keeps only the latest report per installation for breakdowns", async () => {
    const rows = [
      stored({ n: 1, periodStart: "2026-12-01T00:00:00.000Z", version: "0.9.0" }),
      stored({ n: 1, periodStart: "2026-12-08T00:00:00.000Z", version: "1.0.0" }),
    ];
    const stats = await aggregateReports({ rows, generatedAt: "x" });
    expect(stats.activeInstallations).toBe(1);
    expect(stats.versions).toEqual([{ key: "other", installations: 1 }]);
    // Totals sum every report in the window.
    expect(stats.features[0]?.total).toBe(20);
  });

  it("folds rare features and routes", async () => {
    const rows = [
      ...[1, 2, 3, 4, 5].map((n) => stored({ n })),
      stored({ n: 6, features: { "rare.thing": 99 }, routeViews: { "rare.page": 4 } }),
    ];
    const stats = await aggregateReports({ rows, generatedAt: "x" });
    expect(stats.features.map((f) => f.key)).not.toContain("rare.thing");
    expect(stats.features.at(-1)?.key).toBe("other");
    expect(stats.routes.map((r) => r.key)).not.toContain("rare.page");
  });

  it("never publishes a rarely reported size, alone or summed", async () => {
    const rareSizes = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`catalog.rare${i}`, "1001+"]),
      );
    const withSizes = ({ n, sizes }: { n: number; sizes: Record<string, string> }) => {
      const row = stored({ n });
      const report = JSON.parse(row.payload);
      Object.assign(report.basic.sizes, sizes);
      return { ...row, payload: JSON.stringify(report) };
    };

    // One installation with six rare sizes must not add up to a published 6.
    const alone = await aggregateReports({
      rows: [
        withSizes({ n: 1, sizes: rareSizes(6) }),
        ...[2, 3, 4, 5].map((n) => stored({ n })),
      ],
      generatedAt: "x",
    });
    expect(alone.sizes.other).toBeUndefined();

    // Enough installations: only their number, never a bucket.
    const many = await aggregateReports({
      rows: [1, 2, 3, 4, 5].map((n) =>
        withSizes({ n, sizes: { [`catalog.only${n}`]: "1001+" } }),
      ),
      generatedAt: "x",
    });
    expect(many.sizes.other).toEqual([{ key: "other", installations: 5 }]);
  });

  it("skips unparseable payloads and flattens to daily rows", async () => {
    const rows = [
      { installationId: "a", periodStart: "2026-12-08T00:00:00.000Z", payload: "{" },
      ...[1, 2, 3, 4, 5].map((n) => stored({ n })),
    ];
    const stats = await aggregateReports({ rows, generatedAt: "x" });
    expect(stats.activeInstallations).toBe(5);
    const daily = statsToDailyRows({ day: "2026-12-08", stats });
    expect(daily).toContainEqual({
      day: "2026-12-08",
      metric: "active_installations",
      key: "total",
      value: 5,
    });
  });
});
