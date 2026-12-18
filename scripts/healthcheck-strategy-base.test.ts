import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Every health-check strategy extends `HealthCheckStrategyBase` from
 * `@checkstack/backend-api`, whose `createClient` validates the stored config
 * against the strategy's versioned schema before the strategy's own `connect`
 * runs. A strategy that implements the `HealthCheckStrategy` interface by hand,
 * or overrides `createClient`, can skip that validation (the script strategy
 * did). This guard scans the production sources for both.
 */
const ROOT = path.join(import.meta.dir, "..");
const INTERFACE_HOME = path.join("core", "healthcheck-backend-api", "src");

function sourceFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.name === "node_modules" ||
        entry.name === ".tsbuild" ||
        entry.name === "generated" ||
        entry.name === "dist"
      ) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (
        /\.tsx?$/.test(entry.name) &&
        !/\.(test|it\.test|spec)\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith(".d.ts")
      ) {
        files.push(full);
      }
    }
  };
  for (const top of ["core", "plugins"]) {
    for (const pkg of fs.readdirSync(path.join(ROOT, top))) {
      const src = path.join(ROOT, top, pkg, "src");
      if (fs.existsSync(src)) walk(src);
    }
  }
  return files;
}

const files = sourceFiles().map((file) => ({
  file: path.relative(ROOT, file),
  text: fs.readFileSync(file, "utf8"),
}));

describe("health-check strategies go through HealthCheckStrategyBase", () => {
  it("no strategy implements the HealthCheckStrategy interface directly", () => {
    const offenders = files
      .filter(({ file }) => !file.startsWith(INTERFACE_HOME))
      .filter(({ text }) =>
        /implements\s+HealthCheckStrategy\b|:\s*HealthCheckStrategy<[^>]*>\s*=\s*\{/.test(
          text,
        ),
      )
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("no subclass of HealthCheckStrategyBase overrides createClient", () => {
    const offenders = files
      .filter(({ file }) => !file.startsWith(INTERFACE_HOME))
      .filter(({ text }) => /extends\s+HealthCheckStrategyBase\b/.test(text))
      .filter(({ text }) => /^\s*(?:override\s+)?(?:async\s+)?createClient\s*\(/m.test(text))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("finds the strategies it guards", () => {
    const strategies = files.filter(({ text }) =>
      /extends\s+HealthCheckStrategyBase\b/.test(text),
    );
    expect(strategies.length).toBeGreaterThan(10);
  });
});
