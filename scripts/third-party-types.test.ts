import { describe, expect, it } from "bun:test";
import path from "node:path";
import { publicApiPackages } from "../core/scripts/src/api-report/generate";
import {
  findThirdPartyTypes,
  type ThirdPartyTypeUse,
} from "../core/scripts/src/api-report/third-party-types";
import { discoverWorkspacePackages } from "./workspace-packages";

/**
 * A plugin compiles against every type its plugin-facing packages name. When one
 * of them belongs to another library, a new major of that library breaks every
 * plugin, although nothing of Checkstack changed. So a public declaration names
 * only Checkstack's own types, and those of the few libraries a plugin author
 * works with directly. `developer-guide/architecture/api-versioning.md` lists
 * them for plugin authors.
 */
const ROOT = path.resolve(import.meta.dir, "..");

interface AllowedLibrary {
  library: string;
  /** Why a plugin author has to see it. */
  reason: string;
  /** Allowed only below this path; without it, everywhere. */
  under?: string;
}

const BACKEND_TESTS = "core/test-utils-backend/src/";
const FRONTEND_TESTS = "core/test-utils-frontend/src/";

const ALLOWED: AllowedLibrary[] = [
  { library: "react", reason: "a frontend plugin is made of React components" },
  { library: "zod", reason: "configs, inputs and outputs are zod schemas the author writes" },
  { library: "@orpc/contract", reason: "a contract is an oRPC contract; the author writes `proc(...)`" },
  { library: "@orpc/server", reason: "the author implements the contract with `implementContract(...)`" },
  { library: "@orpc/client", reason: "a typed client of an oRPC contract, and the `ORPCError` a handler throws" },
  { library: "drizzle-orm", reason: "the plugin's own tables are drizzle tables, and its database is a drizzle database" },
  { library: "node", reason: "types of the runtime itself (sockets, buffers)" },
  {
    library: "lucide-react",
    under: "core/common/src/icons.ts",
    reason: "only the list of icon names a plugin may use, checked while writing it",
  },
  {
    library: "vite",
    under: "core/frontend-api/src/federation.ts",
    reason: "the helper returns the config that the author's own vite.config.ts exports",
  },
  { library: "bun-types", under: BACKEND_TESTS, reason: "test helper: mocks of `bun:test`" },
  { library: "pg", under: BACKEND_TESTS, reason: "test helper: hands out a real pool of the test database" },
  { library: "@testing-library/dom", under: FRONTEND_TESTS, reason: "test helper: re-exports the queries tests are written with" },
  { library: "@testing-library/react", under: FRONTEND_TESTS, reason: "test helper: `renderPlugin` returns its render result" },
  { library: "playwright", under: FRONTEND_TESTS, reason: "test helper: extends Playwright's `test` and config" },
  { library: "playwright-core", under: FRONTEND_TESTS, reason: "test helper: takes and returns Playwright pages" },
];

/** A `/host` entry is shared between the platform's own packages only. */
const isHostEntry = (subpath: string): boolean => subpath === "./host";

/**
 * Whether the exception covers a use. A re-export is declared in the library
 * itself, so its path is the library's; the package that exports it counts.
 */
function covers({ allowed, use }: { allowed: AllowedLibrary; use: ThirdPartyTypeUse }): boolean {
  if (allowed.library !== use.library) return false;
  if (allowed.under === undefined || use.file.startsWith(allowed.under)) return true;
  const exporter = `@checkstack/${allowed.under.split("/")[1]}`;
  return (
    use.file.includes("node_modules/") &&
    (use.exportedBy.startsWith(`${exporter}:`) || use.exportedBy.startsWith(`${exporter}/`))
  );
}

function leaksOf({ uses }: { uses: ThirdPartyTypeUse[] }): string[] {
  return uses
    .filter((use) => !ALLOWED.some((allowed) => covers({ allowed, use })))
    .map(
      (use) =>
        `${use.file}:${use.line} ${use.declaration} names ${use.typeName} of ${use.library} (public through ${use.exportedBy})`,
    );
}

describe("covers", () => {
  const use: ThirdPartyTypeUse = {
    library: "pg",
    typeName: "Pool",
    file: "core/test-utils-backend/src/with-test-db.ts",
    line: 1,
    declaration: "TestDb",
    exportedBy: "@checkstack/test-utils-backend: TestDb",
  };

  it("keeps a scoped exception to its path", () => {
    expect(leaksOf({ uses: [use] })).toEqual([]);
    expect(leaksOf({ uses: [{ ...use, file: "core/backend-api/src/db.ts" }] })).toHaveLength(1);
  });

  it("reports a library that is on no list", () => {
    expect(leaksOf({ uses: [{ ...use, library: "@tanstack/react-query" }] })).toHaveLength(1);
  });
});

describe("third-party types in the plugin API", () => {
  it("names only the libraries a plugin author works with", async () => {
    const workspace = await discoverWorkspacePackages(ROOT);
    const packages = publicApiPackages({ packageDirs: workspace.map((pkg) => pkg.absDir) }).map(
      (pkg) => ({ ...pkg, entries: pkg.entries.filter((entry) => !isHostEntry(entry.subpath)) }),
    );
    expect(packages.length).toBeGreaterThan(40);
    const uses = findThirdPartyTypes({ packages, root: ROOT });
    // The walk works: these are in the contract on purpose.
    expect(uses.some((use) => use.library === "zod")).toBe(true);
    expect(leaksOf({ uses })).toEqual([]);
    // An exception nothing needs any more would hide the next leak.
    const unused = ALLOWED.filter((allowed) => !uses.some((use) => covers({ allowed, use })));
    expect(unused.map((allowed) => allowed.library)).toEqual([]);
  }, 180_000);
});
