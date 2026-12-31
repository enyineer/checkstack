/**
 * Guards for the pages of logs, metrics, traces and their sources: the three
 * kinds of streams look and read the same, a page takes its time range from the
 * top bar, and a share shown in percent is never explained as a fraction.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const read = ({ file }: { file: string }) => readFileSync(path.join(ROOT, file), "utf8");

const LISTS = [
  "core/logstream-frontend/src/pages/LogStreamListPage.tsx",
  "core/metricstream-frontend/src/pages/MetricStreamListPage.tsx",
  "core/tracestream-frontend/src/pages/TraceStreamListPage.tsx",
];

describe("the three stream lists are one page (DEF-22, DEF-66)", () => {
  it("every list renders StreamListPage and adds only its numbers", () => {
    for (const file of LISTS) {
      const text = read({ file });
      expect(text).toContain("<StreamListPage");
      // Its own table, empty state or page frame would drift from the others.
      expect(text).not.toMatch(/<(?:DataTable|EmptyState|SettingsPageLayout|PageLayout|QueryBoundary)\b/);
    }
  });
});

describe("the time range comes from the top bar (X-8)", () => {
  /** Drawers cover the top bar, so they bring their own range. */
  const DRAWERS = ["core/healthcheck-frontend/src/components/HealthCheckDrawer.tsx"];

  it("no page of any plugin has a second date picker", () => {
    const offenders = [...new Glob("{core,plugins}/*-frontend/src/**/*.tsx").scanSync({ cwd: ROOT })]
      .filter((file) => !/\.(?:test|stories)\.tsx$/.test(file) && !DRAWERS.includes(file))
      .filter((file) => /<DateRangeFilter\b/.test(read({ file })));
    expect(offenders).toEqual([]);
  });
});

describe("the current rate has one source (DEF-10)", () => {
  it("no component reads the stored rate itself", () => {
    const offenders = [...new Glob("core/metricstream-frontend/src/**/*.tsx").scanSync({ cwd: ROOT })]
      .filter((file) => !file.endsWith(".test.tsx"))
      .filter((file) => /\bapproxDatapointsPerMinute\b/.test(read({ file })));
    expect(offenders).toEqual([]);
  });
});

describe("a share in percent is not called a fraction (DEF-59)", () => {
  it("no text of the stream settings says fraction", () => {
    const offenders = [
      ...new Glob("core/{log,metric,trace}stream-{common,frontend}/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .filter((file) =>
        read({ file })
          .split("\n")
          .some((line) => /"[^"]*\bfraction\b[^"]*"/i.test(line)),
      );
    expect(offenders).toEqual([]);
  });
});

describe("the stored error of a source is a message", () => {
  it("is never the text of an Error object, which starts with a second \"Error:\"", () => {
    const files = new Glob("core/{telemetry-backend,satellite}/src/**/*.ts").scanSync({ cwd: ROOT });
    const offenders = [...files]
      .filter((file) => !file.endsWith(".test.ts") && (file.startsWith("core/telemetry-backend") || file.includes("/telemetry/")))
      .filter((file) => /(?:recordFailure|truncateError|new (?:Scrape)?Error)\([^;]*?String\(error\)|\n\s+: String\(error\);/.test(read({ file })));
    expect(offenders).toEqual([]);
  });
});

describe("logs and patterns on a phone (DEF-15, DEF-58)", () => {
  it("a log line gives its message a full-width line with two lines of text", () => {
    const row = read({ file: "core/logstream-frontend/src/components/LogEventRow.tsx" });
    expect(row).toContain("flex-wrap items-start");
    expect(row).toContain("w-full min-w-0 font-mono");
    expect(row).toContain("max-sm:line-clamp-2");
  });

  it("the patterns list is a table that turns into cards with what matters", () => {
    const tab = read({ file: "core/logstream-frontend/src/components/tabs/PatternsTab.tsx" });
    expect(tab).toContain("<DataTable");
    expect(tab.match(/\bcard: true/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("the overview of a trace stream speaks of traces and steps (DEF-65)", () => {
  it("has no span in its words and names the tiles after what they count", () => {
    const tab = read({ file: "core/tracestream-frontend/src/components/tabs/OverviewTab.tsx" });
    const words = [...tab.matchAll(/(?:label|title|description)="([^"]+)"|>([^<>{}]+)</g)].map(
      (match) => (match[1] ?? match[2] ?? "").trim(),
    );
    expect(words).toEqual(expect.arrayContaining(["Traces (24h)", "Steps not stored", "Slowest traces"]));
    expect(words.filter((word) => /\bspans?\b/i.test(word))).toEqual([]);
  });
});
