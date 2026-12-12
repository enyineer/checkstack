import { describe, expect, it } from "bun:test";
import type { Stats } from "./aggregate";
import { renderStatsPage, trendChart } from "./render";

function stats(overrides: Partial<Stats> = {}): Stats {
  return {
    generatedAt: "2026-12-09T12:00:00.000Z",
    windowDays: 30,
    activeInstallations: 12,
    versions: [
      { key: "1.0.0", installations: 9 },
      { key: "other", installations: 3 },
    ],
    deployments: [{ key: "docker", installations: 12 }],
    levels: [
      { key: "basic", installations: 6 },
      { key: "usage", installations: 6 },
    ],
    plugins: [],
    sizes: { "catalog.systems": [{ key: "51-200", installations: 5 }, { key: "1-10", installations: 7 }] },
    features: [{ key: "incident.incidents_opened", total: 40, installations: 6 }],
    routes: [],
    ...overrides,
  };
}

describe("renderStatsPage", () => {
  it("renders a static page without scripts", () => {
    const html = renderStatsPage({ stats: stats() });
    expect(html).not.toContain("<script");
    expect(html).toContain("12</b>");
    expect(html).toContain("Top features");
    expect(html).toContain("40 total");
  });

  it("shows the share of installations that send feature usage", () => {
    expect(renderStatsPage({ stats: stats() })).toContain("50%</b>");
  });

  it("orders size buckets naturally, not by count", () => {
    const html = renderStatsPage({ stats: stats() });
    expect(html.indexOf("1-10: 7")).toBeLessThan(html.indexOf("51-200: 5"));
  });

  it("shows an empty state before the first report", () => {
    const html = renderStatsPage({
      stats: stats({ activeInstallations: 0, versions: [], deployments: [], levels: [], sizes: {}, features: [] }),
    });
    expect(html).toContain("No reports yet.");
    expect(html).not.toContain("NaN");
  });

  it("escapes every value it prints", () => {
    const html = renderStatsPage({ stats: stats({ versions: [{ key: "<b>x</b>", installations: 5 }] }) });
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>x</b>");
  });

  it("marks the folded bucket", () => {
    expect(renderStatsPage({ stats: stats() })).toContain('<span class="muted">other</span>');
  });
});

describe("trendChart", () => {
  it("waits for two days of data", () => {
    expect(trendChart({ points: [{ day: "2026-12-08", value: 3 }] })).toContain("two days");
  });

  it("draws a line from the first to the last day", () => {
    const svg = trendChart({
      points: [
        { day: "2026-12-07", value: 2 },
        { day: "2026-12-08", value: 4 },
      ],
    });
    expect(svg).toStartWith("<svg");
    expect(svg).toContain("<polyline");
    expect(svg).toContain("2026-12-07");
    expect(svg).toContain("2026-12-08");
    expect(svg).not.toContain("NaN");
  });
});
