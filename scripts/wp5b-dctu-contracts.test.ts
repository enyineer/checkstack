import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guards for the dashboards / command / usage-reporting / tips contracts
 * (extensibility 1.0, WP5b). Each test pins a bug class that was found once:
 *
 * 1. a contributor depending on the implementation package instead of its
 *    `*-backend-api` contract package (heavy transitive deps, internals leak);
 * 2. the dashboards plugin naming a contributor's data source id;
 * 3. property sniffing (`"x" in block`) instead of an explicit `kind`;
 * 4. a registry living in module scope instead of being instance-owned.
 */
const ROOT = path.join(import.meta.dir, "..");

function walk(dir: string, filter: (file: string) => boolean): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".tsbuild", "generated", "dist"].includes(entry.name))
      continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, filter));
    else if (filter(full)) out.push(full);
  }
  return out;
}

const isSource = (file: string) =>
  /\.tsx?$/.test(file) &&
  !/\.(test|it\.test)\.tsx?$/.test(file) &&
  !file.endsWith(".d.ts");

/** `<package dir name>` -> implementation package whose contract moved to `-backend-api`. */
const MOVED = [
  "@checkstack/command-backend",
  "@checkstack/usage-reporting-backend",
  "@checkstack/tips-backend",
] as const;

describe("contracts live in *-backend-api", () => {
  it("no other package imports the implementation package of command, usage-reporting or tips", () => {
    const offenders: string[] = [];
    for (const area of ["core", "plugins"]) {
      for (const file of walk(path.join(ROOT, area), (f) =>
        /\.tsx?$/.test(f),
      )) {
        const rel = path.relative(ROOT, file);
        if (/^core\/(command|usage-reporting|tips)-backend\//.test(rel))
          continue;
        const text = fs.readFileSync(file, "utf8");
        for (const pkg of MOVED) {
          if (new RegExp(`from "${pkg}"`).test(text))
            offenders.push(`${rel} imports ${pkg}`);
        }
      }
      for (const file of walk(path.join(ROOT, area), (f) =>
        f.endsWith("package.json"),
      )) {
        const rel = path.relative(ROOT, file);
        if (/^core\/(command|usage-reporting|tips)-backend\//.test(rel))
          continue;
        // It runs the platform's plugins next to an author's; it imports none.
        if (rel === "core/dev-server/package.json") continue;
        const json = JSON.parse(fs.readFileSync(file, "utf8")) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        for (const pkg of MOVED) {
          if (json.dependencies?.[pkg] || json.devDependencies?.[pkg]) {
            offenders.push(`${rel} depends on ${pkg}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("dashboards names no contributor's ids", () => {
  it("dashboards-backend and dashboards-frontend sources hold no healthcheck.* / slo.* data source id literal", () => {
    const offenders: string[] = [];
    const pattern =
      /["'`](healthcheck|slo|metricstream|logstream|tracestream)\.(metrics|status|objectives|metric|logs|traces)["'`]/;
    for (const pkg of [
      "core/dashboards-backend/src",
      "core/dashboards-frontend/src",
      "core/dashboards-common/src",
    ]) {
      for (const file of walk(path.join(ROOT, pkg), isSource)) {
        if (file.endsWith("test-fixtures.ts")) continue;
        // Only code counts: a doc comment may illustrate with a real id.
        const code = fs
          .readFileSync(file, "utf8")
          .split("\n")
          .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
          .join("\n");
        if (pattern.test(code)) offenders.push(path.relative(ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the building block registration dispatches on an explicit kind, never on a sniffed property", () => {
    const text = fs.readFileSync(
      path.join(ROOT, "core/dashboards-backend/src/index.ts"),
      "utf8",
    );
    expect(text).not.toMatch(/"dataSourceId" in /);
    expect(text).toMatch(/switch \(block\.kind\)/);
  });
});

describe("registries are instance-owned", () => {
  it("command-backend and usage-reporting-backend keep no module-scope registry", () => {
    const offenders: string[] = [];
    for (const pkg of [
      "core/command-backend/src/registry.ts",
      "core/usage-reporting-backend/src/extension-point.ts",
    ]) {
      const text = fs.readFileSync(path.join(ROOT, pkg), "utf8");
      if (/^(export )?const \w+ = createOwned(Registry|List)/m.test(text))
        offenders.push(pkg);
    }
    expect(offenders).toEqual([]);
  });
});
