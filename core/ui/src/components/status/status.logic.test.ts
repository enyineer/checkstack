import { describe, expect, it } from "bun:test";
import { GLYPH_PARTS, statusGlyphSvg } from "./StatusGlyph.logic";
import {
  autoHeartbeatAxis,
  countHeartbeat,
  formatSpan,
  heartbeatAriaSummary,
  heartbeatBucketTitle,
  heartbeatTickHeight,
} from "./HeartbeatStrip.logic";
import { formatCompactAgo } from "../../formatting/relativeTime";
import { freshnessText, freshnessTickMs } from "./FreshnessIndicator.logic";
import { countPillIsProblem, countPillText } from "./CountPill";
import { clampPercent } from "./GraduatedScale";

describe("status glyph geometry", () => {
  it("gives each status a distinct shape", () => {
    expect(GLYPH_PARTS.up).toEqual([
      { kind: "rect", x: 1, y: 1, w: 10, h: 10, fill: true },
    ]);
    expect(GLYPH_PARTS.down[0]?.kind).toBe("polygon");
    expect(GLYPH_PARTS.degraded.map((p) => p.kind)).toEqual(["rect", "rect"]);
    expect(GLYPH_PARTS.maintenance.filter((p) => p.kind === "line")).toHaveLength(4);
    expect(GLYPH_PARTS.nodata).toEqual([
      { kind: "rect", x: 1.5, y: 1.5, w: 9, h: 9, fill: false, dashed: true },
    ]);
    expect(GLYPH_PARTS.paused).toHaveLength(2);
  });

  it("renders a standalone SVG string with a literal colour", () => {
    const svg = statusGlyphSvg({ status: "down", color: "#C42A1C", size: 32 });
    expect(svg).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" width="32"');
    expect(svg).toContain('<polygon points="6,0.5 11.5,6 6,11.5 0.5,6" fill="#C42A1C"/>');
    expect(svg).not.toContain("var(");
  });

  it("adds an opaque background square when asked", () => {
    const svg = statusGlyphSvg({ status: "up", color: "#000", background: "#fff" });
    expect(svg).toContain('fill="#fff"');
  });
});

describe("heartbeat logic", () => {
  it("encodes status as tick height", () => {
    expect(heartbeatTickHeight({ status: "up" })).toBe(6);
    expect(heartbeatTickHeight({ status: "degraded" })).toBe(12);
    expect(heartbeatTickHeight({ status: "down" })).toBe(20);
    expect(heartbeatTickHeight({ status: "maintenance" })).toBe(20);
    expect(heartbeatTickHeight({ status: "nodata" })).toBe(1);
    expect(heartbeatTickHeight({ status: "paused" })).toBe(1);
    expect(heartbeatTickHeight({ status: "down", height: 10 })).toBe(10);
  });

  it("counts buckets and summarises them for screen readers", () => {
    const buckets = [
      ...Array.from({ length: 92 }, () => ({ status: "up" as const })),
      ...Array.from({ length: 3 }, () => ({ status: "degraded" as const })),
      { status: "down" as const },
    ];
    expect(countHeartbeat({ buckets }).up).toBe(92);
    expect(heartbeatAriaSummary({ buckets, prefix: "24 h" })).toBe(
      "24 h: 92 up, 3 degraded, 1 down",
    );
    expect(heartbeatAriaSummary({ buckets: [] })).toBe("no data");
  });

  it("builds the automatic axis from the bucket span", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    const end = new Date("2026-01-02T00:00:00Z");
    const ticks = autoHeartbeatAxis({ buckets: [{ start, end }] });
    expect(ticks).toEqual([
      { at: 0, label: "24 h ago" },
      { at: 1, label: "now" },
    ]);
    expect(autoHeartbeatAxis({ buckets: [{}] })).toEqual([]);
  });

  it("formats spans compactly", () => {
    expect(formatSpan({ ms: 45 * 60_000 })).toBe("45 min");
    expect(formatSpan({ ms: 24 * 3_600_000 })).toBe("24 h");
    expect(formatSpan({ ms: 7 * 86_400_000 })).toBe("7 d");
  });

  it("titles a bucket with status, range and label", () => {
    const title = heartbeatBucketTitle({
      bucket: {
        status: "degraded",
        start: new Date(0),
        end: new Date(1),
        label: "3 runs",
      },
      formatTime: (d) => String(d.getTime()),
    });
    expect(title).toBe("Degraded · 0-1 · 3 runs");
    expect(
      heartbeatBucketTitle({ bucket: { status: "up" }, formatTime: String }),
    ).toBe("Up");
  });
});

describe("freshness logic", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  it("formats compact ages", () => {
    expect(formatCompactAgo({ from: new Date(now.getTime() - 2000), now })).toBe("just now");
    expect(formatCompactAgo({ from: new Date(now.getTime() - 8000), now })).toBe("8s ago");
    expect(formatCompactAgo({ from: new Date(now.getTime() - 180_000), now })).toBe("3m ago");
    expect(formatCompactAgo({ from: new Date(now.getTime() - 7_200_000), now })).toBe("2h ago");
    expect(formatCompactAgo({ from: new Date(now.getTime() - 5 * 86_400_000), now })).toBe("5d ago");
  });

  it("describes each mode", () => {
    const updatedAt = new Date(now.getTime() - 8000);
    expect(freshnessText({ mode: "live", updatedAt, now })).toBe(
      "Live · updated 8s ago",
    );
    expect(freshnessText({ mode: "live", now })).toBe("Live");
    expect(
      freshnessText({
        mode: "paused",
        pausedAt: now,
        now,
        formatTime: () => "14:22",
      }),
    ).toBe("Paused at 14:22");
    expect(freshnessText({ mode: "stale", updatedAt, now })).toBe(
      "Stale · updated 8s ago",
    );
  });

  it("ticks every second while fresh, every 10s after", () => {
    expect(freshnessTickMs({ updatedAt: new Date(now.getTime() - 5000), now })).toBe(1000);
    expect(freshnessTickMs({ updatedAt: new Date(now.getTime() - 120_000), now })).toBe(10_000);
    expect(freshnessTickMs({ now })).toBe(10_000);
  });
});

describe("count pill logic", () => {
  it("shows problems over total when there are problems", () => {
    expect(countPillText({ problems: 1, total: 4 })).toBe("1/4");
    expect(countPillIsProblem({ problems: 1 })).toBe(true);
  });

  it("shows one number when every counted item is a problem", () => {
    expect(countPillText({ problems: 8, total: 8 })).toBe("8");
  });

  it("shows a muted total otherwise", () => {
    expect(countPillText({ problems: 0, total: 4 })).toBe("4");
    expect(countPillIsProblem({ problems: 0 })).toBe(false);
    expect(countPillText({})).toBe("");
  });

  it("honours a forced variant", () => {
    expect(countPillText({ problems: 0, total: 4, variant: "problem" })).toBe("0/4");
    expect(countPillIsProblem({ problems: 3, variant: "total" })).toBe(false);
    expect(countPillText({ problems: 3, total: 4, variant: "total" })).toBe("4");
  });
});

describe("clampPercent", () => {
  it("clamps to 0..100 and maps missing to null", () => {
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(null)).toBeNull();
    expect(clampPercent(Number.NaN)).toBeNull();
  });
});
