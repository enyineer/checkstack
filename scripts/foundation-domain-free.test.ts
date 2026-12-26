import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  DOMAIN_PLUGINS,
  FOUNDATION_PACKAGES,
} from "../core/scripts/src/doctor/dependency-direction.logic";

/**
 * Guard: the foundation layer (`backend-api`, `frontend-api`, `common`, `ui`)
 * and the plugin HOST (`core/backend`) never import a DOMAIN package in their
 * source, whatever their `package.json` declares.
 *
 * `check:dependency-direction` covers the declared dependencies; this guard
 * covers the source, so a domain contract that sneaks back into the foundation
 * (the health-check strategy contract lived in `@checkstack/backend-api` until
 * 1.0) or a domain special case that sneaks into the host (the plugin manager
 * removed health-check registries by name on uninstall) fails here even when
 * the import would resolve through a transitive dependency.
 */
const ROOT = path.join(import.meta.dir, "..");

const CHECKED_DIRS = [
  "core/backend-api/src",
  "core/frontend-api/src",
  "core/common/src",
  "core/ui/src",
  "core/backend/src",
];

const IMPORT_PATTERN =
  /(?:from|import)\s*\(?\s*["'](@checkstack\/([a-z0-9-]+?)-(?:common|backend-api|backend|frontend))["']/g;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules") continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/** Test files may reference domain packages to build fixtures; production source may not. */
const isTestFile = (file: string): boolean =>
  /\.(test|it\.test|fixture)\.(ts|tsx)$/.test(file);

describe("foundation and host source import no domain package", () => {
  it("names the foundation packages the guard protects", () => {
    expect(FOUNDATION_PACKAGES.length).toBeGreaterThanOrEqual(4);
  });

  it("finds no import of a domain package in foundation or host production source", () => {
    const domain = new Set(DOMAIN_PLUGINS);
    const offenders: string[] = [];
    for (const dir of CHECKED_DIRS) {
      for (const file of sourceFiles(path.join(ROOT, dir))) {
        if (isTestFile(file)) continue;
        // JSDoc and line comments show example imports; only code counts.
        const text = readFileSync(file, "utf8")
          .split("\n")
          .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
          .join("\n");
        for (const match of text.matchAll(IMPORT_PATTERN)) {
          if (domain.has(match[2]!)) {
            offenders.push(`${path.relative(ROOT, file)} imports ${match[1]}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps health-check vocabulary out of the plugin host's uninstall path", () => {
    const manager = readFileSync(
      path.join(ROOT, "core/backend/src/plugin-manager.ts"),
      "utf8",
    );
    const teardown = readFileSync(
      path.join(ROOT, "core/backend/src/plugin-manager/plugin-teardown.ts"),
      "utf8",
    );
    for (const text of [manager, teardown]) {
      expect(text).not.toMatch(
        /healthCheckRegistry|collectorRegistry|removeCollectors/,
      );
    }
  });
});
