import fs from "node:fs";
import path from "node:path";

/**
 * The third-party versions a scaffold declares, read from this package's own
 * `package.json` instead of being written into the templates. There they are
 * real dependencies of the monorepo: Renovate updates them with the rest and
 * every test runs on them, so a scaffold never asks for a version the platform
 * itself has left behind (a template once pinned a `drizzle-kit` whose
 * `generate` failed for every new plugin). The published package keeps the
 * section, and nobody installs a dependency's devDependencies.
 */
const PACKAGE_JSON = path.resolve(import.meta.dirname, "../../package.json");

/**
 * Host singletons: exactly one copy may run. The packages of the platform take
 * them as peers of any later release in the same major, so a scaffold asks for
 * the version the host runs, or later.
 */
const CARET = new Set(["react", "react-dom"]);

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

let ranges: Record<string, string> | undefined;

function readRanges(): Record<string, string> {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, "utf8")) as Manifest;
  return {
    ...pkg.peerDependencies,
    ...pkg.dependencies,
    ...pkg.devDependencies,
  };
}

/** The range a scaffolded `package.json` declares for a third-party package. */
export function dependencyRange({ name }: { name: string }): string {
  ranges ??= readRanges();
  const range = ranges[name];
  if (range === undefined || range.startsWith("workspace:")) {
    throw new Error(
      `No version is known for "${name}". Add it to the devDependencies of core/scripts/package.json, where the scaffold's versions come from.`,
    );
  }
  return CARET.has(name) && /^\d/.test(range) ? `^${range}` : range;
}
