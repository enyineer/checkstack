import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Guards for the automation contract (`@checkstack/automation-backend-api`)
 * and the platform's independence from the plugins that contribute to it.
 *
 * Each test names the bug class it keeps out:
 * 1. the contract package grows an implementation dependency (a third-party
 *    contributor would again pull in the whole plugin);
 * 2. automation-backend re-exports the contract (two import paths, so a move
 *    after 1.0 breaks plugins);
 * 3. the platform names a domain plugin's hook / trigger id as a literal (the
 *    next domain plugin then needs a core edit);
 * 4. a registry that persists a contributed id falls back to an unqualified
 *    "global" id without a recorded reason.
 */
const ROOT = path.join(import.meta.dir, "..");

function read(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8");
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = path.join(dir, name);
    if (statSync(path.join(ROOT, rel)).isDirectory()) {
      if (name === "node_modules" || name === ".tsbuild" || name === "drizzle")
        continue;
      out.push(...walk(rel));
    } else if (/\.tsx?$/.test(name)) {
      out.push(rel);
    }
  }
  return out;
}

const isTest = (file: string) =>
  /\.(test|it\.test)\.tsx?$/.test(file) ||
  /(test-fixtures|fake-[a-z-]+|-fixtures|\.test-fakes)\.tsx?$/.test(file);

describe("automation contract package", () => {
  it("carries no implementation dependency", () => {
    const pkg = JSON.parse(
      read("core/automation-backend-api/package.json"),
    ) as {
      dependencies?: Record<string, string>;
    };
    const names = Object.keys(pkg.dependencies ?? {});
    expect(names).not.toContain("@checkstack/automation-backend");
    expect(names).not.toContain("drizzle-orm");
    for (const file of walk("core/automation-backend-api/src").filter(
      (f) => !isTest(f),
    )) {
      expect(read(file)).not.toMatch(
        /from "(@checkstack\/automation-backend|drizzle-orm)"/,
      );
    }
  });

  it("is not re-exported from automation-backend", () => {
    const index = read("core/automation-backend/src/index.ts");
    expect(index).not.toMatch(
      /export \* from "@checkstack\/automation-backend-api"/,
    );
    expect(index).not.toMatch(
      /export \{[^}]*\} from "@checkstack\/automation-backend-api"/s,
    );
  });

  it("is the only home of the extension points", () => {
    const offenders = walk("core/automation-backend/src")
      .filter((f) => !isTest(f))
      .filter((f) => /createExtensionPoint(<[^>]*>)?\(/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});

describe("the platform names no domain plugin", () => {
  // Legacy ids a migration rewrites, and prose, are not references.
  const SOURCE = walk("core/automation-backend/src").filter(
    (f) => !isTest(f) && !f.includes("/migration/") && !f.includes("/ai/"),
  );
  const DOMAIN_ID =
    /["'`](healthcheck|incident|maintenance|slo|anomaly|dependency|satellite|oncall)\.[a-z_.]+["'`]/;

  it("contains no hook, trigger or action id of a domain plugin as a literal", () => {
    const offenders: string[] = [];
    for (const file of SOURCE) {
      read(file)
        .split("\n")
        .forEach((line, index) => {
          const code = line.trim();
          if (
            code.startsWith("*") ||
            code.startsWith("//") ||
            code.startsWith("/*")
          )
            return;
          if (DOMAIN_ID.test(line))
            offenders.push(`${file}:${index + 1}: ${code}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});

describe("persisted contributed ids", () => {
  // Registries that keep an unqualified id, each with the reason it is safe.
  const GLOBAL_ALLOWED: Record<string, string> = {
    "core/automation-backend/src/entity/registry.ts":
      "an entity kind is the user-facing scope key (`state.incident.<id>`) persisted in transition history, wake refs, artifact lifecycle markers and stored conditions, so the first-party kinds keep their short names; `validate` makes every kind name its owning plugin (see isEntityKindOwnedBy)",
    "core/automation-backend/src/outcomes/target-registry.ts":
      "the four built-in dimension ids are persisted in every stored target; any other dimension is validated as qualified by its owner in `validate`",
    "core/automation-backend/src/health-state-provider.ts":
      "a single slot, not a namespaced id",
  };

  it('keeps every `idMode: "global"` registry on the reviewed list', () => {
    const using = walk("core/automation-backend/src")
      .filter((f) => !isTest(f))
      .filter((f) => /idMode: "global"/.test(read(f)));
    expect(using.toSorted()).toEqual(Object.keys(GLOBAL_ALLOWED).toSorted());
  });

  it("leaves no `WP5: qualify` marker in the automation packages", () => {
    const markers = [
      ...walk("core/automation-backend/src"),
      ...walk("core/automation-backend-api/src"),
      ...walk("core/automation-common/src"),
    ].filter(
      (f) =>
        /WP5: qualify/.test(read(f)) &&
        !isTest(f) &&
        !f.endsWith("automation-contract-surface.test.ts"),
    );
    expect(markers).toEqual([]);
  });
});
