import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (L5 of the final architecture critique): the notification platform
 * names no domain resource type. `dispatchToAudienceSinks` filtered subjects
 * on a hard-coded `"catalog.system"`; an audience sink now declares its own
 * `resourceType` and the dispatcher narrows to it.
 *
 * The import guard (`check:dependency-direction`) cannot see a string
 * literal, so this scans notification-common / -backend / -frontend source
 * (not tests, not comments) for a qualified id of a domain plugin
 * (`"catalog.system"`, `'incident.incident'`, ...).
 */
const CORE = path.resolve(import.meta.dir, "../..");
const DOMAIN_PLUGINS = [
  "catalog",
  "healthcheck",
  "incident",
  "maintenance",
  "slo",
  "anomaly",
  "dependency",
  "logstream",
  "metricstream",
  "tracestream",
  "announcement",
  "dashboards",
];
const DOMAIN_LITERAL = new RegExp(`["'\`](?:${DOMAIN_PLUGINS.join("|")})\\.[a-zA-Z]`);

function codeLines(source: string): string[] {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line));
}

describe("notification platform is domain-neutral", () => {
  it("no notification source names a domain resource type", () => {
    const offenders: string[] = [];
    for (const pkg of ["notification-common", "notification-backend", "notification-frontend"]) {
      for (const file of new Glob(`${pkg}/src/**/*.{ts,tsx}`).scanSync({ cwd: CORE })) {
        if (/\.(test|stories)\.tsx?$/.test(file) || file.includes("/testing/")) continue;
        const lines = codeLines(readFileSync(path.join(CORE, file), "utf8"));
        for (const line of lines) {
          if (DOMAIN_LITERAL.test(line)) offenders.push(`${file}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
