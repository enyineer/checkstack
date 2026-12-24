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
  it("no page or tab of logs, metrics and traces has a second date picker", () => {
    const offenders = [...new Glob("core/{telemetry,logstream,metricstream,tracestream}-frontend/src/**/*.tsx").scanSync({ cwd: ROOT })]
      .filter((file) => !/\.(?:test|stories)\.tsx$/.test(file))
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
