import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guards for the sign-in strategy contract (extensibility 1.0, WP2).
 *
 * 1. The platform never branches on a strategy id. How a method is wired
 *    (`kind`), whether it is on by default (`defaultEnabled`), whether it can be
 *    connected (`supportsLinkIntent`) are DECLARED by the strategy; a literal
 *    `=== "credential"` / `"github"` / `"ldap"` / `"saml"` in the platform
 *    packages is the bug class that made a new method need a core edit.
 *    better-auth's own password account provider id is the one framework
 *    constant, used through `PASSWORD_ACCOUNT_PROVIDER_ID` /
 *    `isPasswordAccountProvider`, never as a literal.
 * 2. Strategy plugins (and every other consumer) depend on
 *    `@checkstack/auth-backend-api`, never on the implementation package
 *    `@checkstack/auth-backend`.
 * 3. `@checkstack/auth-backend-api/host` is shared only between the platform's
 *    own sign-in packages.
 * 4. Cluster-internal hooks are not exported from the auth-backend entry.
 */
const ROOT = path.join(import.meta.dir, "..");

const PLATFORM_PACKAGES = [
  "core/auth-backend/src",
  "core/auth-backend-api/src",
  "core/auth-common/src",
  "core/auth-frontend/src",
  "core/backend/src",
  "core/backend-api/src",
  "core/notification-backend/src",
  "core/notification-backend-api/src",
  "core/notification-frontend/src",
  "core/frontend/src",
  "core/ui/src",
];

const STRATEGY_IDS = ["credential", "github", "ldap", "saml"];

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      ["node_modules", ".tsbuild", "generated", "stories"].includes(entry.name)
    )
      continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(test|it\.test|stories)\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts") &&
      entry.name !== "test-strategies.ts"
    ) {
      out.push(full);
    }
  }
  return out;
}

/** The literal comparisons of a strategy id: `=== "x"`, `"x" ===`, `case "x":`. */
export function strategyIdBranches({ source }: { source: string }): string[] {
  const ids = STRATEGY_IDS.join("|");
  const patterns = [
    new RegExp(`(?:===|!==|==|!=)\\s*["'\`](?:${ids})["'\`]`, "g"),
    new RegExp(`["'\`](?:${ids})["'\`]\\s*(?:===|!==|==|!=)`, "g"),
    new RegExp(`case\\s+["'\`](?:${ids})["'\`]\\s*:`, "g"),
  ];
  return patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((m) => m[0]),
  );
}

describe("strategyIdBranches (the detector)", () => {
  it("finds comparisons and cases, not data", () => {
    expect(
      strategyIdBranches({ source: 'if (s.id === "credential") {}' }),
    ).toHaveLength(1);
    expect(
      strategyIdBranches({ source: 'if ("saml" !== id) {}' }),
    ).toHaveLength(1);
    expect(
      strategyIdBranches({ source: 'switch (x) { case "ldap": break; }' }),
    ).toHaveLength(1);
    expect(
      strategyIdBranches({
        source: 'const owners = { credential: "auth-credential" };',
      }),
    ).toHaveLength(0);
    expect(
      strategyIdBranches({
        source: "isPasswordAccountProvider({ providerId })",
      }),
    ).toHaveLength(0);
  });
});

describe("sign-in strategy contract", () => {
  it("no platform source branches on a strategy id", () => {
    const findings: string[] = [];
    for (const pkg of PLATFORM_PACKAGES) {
      for (const file of sourceFiles(path.join(ROOT, pkg))) {
        const hits = strategyIdBranches({
          source: fs.readFileSync(file, "utf8"),
        });
        for (const hit of hits) {
          findings.push(
            `${path.relative(ROOT, file)}: ${hit} (declare the behaviour on the strategy: kind, defaultEnabled, supportsLinkIntent, ...)`,
          );
        }
      }
    }
    expect(findings.toSorted()).toEqual([]);
  });

  it("nothing but auth-backend itself imports the implementation package", () => {
    const offenders: string[] = [];
    for (const group of ["core", "plugins"]) {
      for (const dir of fs.readdirSync(path.join(ROOT, group))) {
        if (dir === "auth-backend" || dir === "dev-server") continue;
        const pkgFile = path.join(ROOT, group, dir, "package.json");
        if (!fs.existsSync(pkgFile)) continue;
        const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8")) as {
          dependencies?: Record<string, string>;
          peerDependencies?: Record<string, string>;
        };
        const names = [
          ...Object.keys(pkg.dependencies ?? {}),
          ...Object.keys(pkg.peerDependencies ?? {}),
        ];
        if (names.includes("@checkstack/auth-backend")) {
          offenders.push(`${group}/${dir}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("only the platform's own sign-in packages import auth-backend-api/host", () => {
    const mayImport = new Set(["core/auth-backend-api", "core/auth-backend", "plugins/auth-github-backend"]);
    const offenders: string[] = [];
    for (const group of ["core", "plugins"]) {
      for (const dir of fs.readdirSync(path.join(ROOT, group))) {
        if (mayImport.has(`${group}/${dir}`)) continue;
        for (const file of sourceFiles(path.join(ROOT, group, dir, "src"))) {
          if (fs.readFileSync(file, "utf8").includes("@checkstack/auth-backend-api/host")) {
            offenders.push(path.relative(ROOT, file));
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("auth-backend exports no cluster-internal hook", () => {
    const index = fs.readFileSync(
      path.join(ROOT, "core/auth-backend/src/index.ts"),
      "utf8",
    );
    expect(index).not.toMatch(/export\s*\{[^}]*authHooks/);
    expect(index).not.toMatch(/export\s*\{[^}]*authInternalHooks/);
    expect(index).not.toMatch(/export\s+\*\s+from\s+["']\.\/hooks["']/);
  });

  it("the extension points live in auth-backend-api, not in auth-backend", () => {
    const index = fs.readFileSync(
      path.join(ROOT, "core/auth-backend/src/index.ts"),
      "utf8",
    );
    expect(index).not.toMatch(/export const authStrategyExtensionPoint/);
    expect(index).not.toMatch(/export const linkCodeChannelExtensionPoint/);
    const api = fs.readFileSync(
      path.join(ROOT, "core/auth-backend-api/src/index.ts"),
      "utf8",
    );
    expect(api).toContain("export const authStrategyExtensionPoint");
    expect(api).toContain("export const linkCodeChannelExtensionPoint");
  });
});
