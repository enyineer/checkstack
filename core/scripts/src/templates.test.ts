import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { registerHelpers } from "./utils/template";
import { scaffoldPluginSet } from "./scaffold/scaffold-plugin";
import {
  PLUGIN_API_VERSION,
  hostEnginesRange,
  installPackageMetadataSchema,
} from "@checkstack/common";
import { execSync } from "node:child_process";
import { rmSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TEST_BASE_NAME = "scaffoldtest";
const TEST_SCAFFOLDS_DIR = "plugins/_test-scaffolds";

// Plugin types to test - these have the most template complexity
// Order matters: common must be scaffolded before frontend (frontend depends on common),
// and the backend-api contract before the backend that implements it.
const PLUGIN_TYPES = ["common", "backend-api", "backend", "frontend"] as const;
/** The types that run a dev server (the contract and common packages have no runtime). */
const RUNTIME_TYPES = new Set<string>(["backend", "frontend"]);

describe("CLI Template Scaffolding", () => {
  const rootDir = path.resolve(__dirname, "../../..");
  const scaffoldsDir = path.join(rootDir, TEST_SCAFFOLDS_DIR);

  // bun:test gives each hook a 5s default timeout. Both `beforeAll` and
  // `afterAll` shell out to `bun install` (which dwarfs that on a cold
  // CI runner), so we extend the hook timeout to match the inner
  // execSync ceiling. Without this the hook is aborted while the
  // subprocess is still running and every `it` in the suite shows up as
  // `(unnamed) [5006.01ms]` — the source of past CI flakes.
  beforeAll(async () => {
    registerHelpers();

    // Clean up any previous test scaffolds
    if (existsSync(scaffoldsDir)) {
      rmSync(scaffoldsDir, { recursive: true });
    }

    // Ensure the test scaffolds directory exists
    mkdirSync(scaffoldsDir, { recursive: true });

    // Scaffold the full plugin through the same composition `bun run create`
    // uses (common -> backend -> frontend, bundle lists only real siblings).
    await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir, location: TEST_SCAFFOLDS_DIR },
      baseName: TEST_BASE_NAME,
      description: "Test plugin for template validation",
      types: PLUGIN_TYPES,
      io: { log: () => {}, warn: () => {} },
    });

    // Run bun install ONCE after all plugins are scaffolded
    // This ensures workspace dependencies are resolved correctly
    execSync("bun install", {
      cwd: rootDir,
      stdio: "pipe",
      timeout: 120_000,
    });
  }, 180_000);

  afterAll(() => {
    // Cleanup all test packages
    if (existsSync(scaffoldsDir)) {
      rmSync(scaffoldsDir, { recursive: true });
    }

    // Re-run bun install to remove stale entries from bun.lock
    execSync("bun install", {
      cwd: rootDir,
      stdio: "pipe",
      timeout: 60_000,
    });
  }, 120_000);

  describe("doctor on a fresh scaffold", () => {
    it("reports zero findings for the full plugin (common, backend, frontend)", async () => {
      const { runDoctor } = await import("./doctor/doctor");
      const report = await runDoctor({
        dir: path.join(scaffoldsDir, `${TEST_BASE_NAME}-backend`),
      });
      // The backend's checkstack.bundle pulls in its common and frontend siblings.
      expect(report.packages.map((pkg) => pkg.type).toSorted()).toEqual([
        "backend",
        "backend-api",
        "common",
        "frontend",
      ]);
      expect(report.findings).toEqual([]);
    }, 120_000);

    it("the scaffold's package.json leaves the plugin id to the code", () => {
      for (const type of PLUGIN_TYPES) {
        const pkg = JSON.parse(
          readFileSync(
            path.join(scaffoldsDir, `${TEST_BASE_NAME}-${type}`, "package.json"),
            "utf8",
          ),
        ) as { checkstack: { pluginId?: string } };
        expect(pkg.checkstack.pluginId).toBeUndefined();
      }
    });

    it("plugin-pack validate-only passes on the scaffold (doctor runs inside it)", () => {
      const output = execSync(
        `bun run core/scripts/src/commands/plugin-pack.ts --validate-only --cwd ${TEST_SCAFFOLDS_DIR}/${TEST_BASE_NAME}-backend`,
        { cwd: rootDir, stdio: "pipe", timeout: 120_000 },
      ).toString();
      expect(output).toContain("Plugin valid");
    }, 150_000);
  });

  for (const pluginType of PLUGIN_TYPES) {
    const pluginName = `${TEST_BASE_NAME}-${pluginType}`;
    const targetDir = path.join(scaffoldsDir, pluginName);

    describe(`${pluginType} plugin template`, () => {
      it("should have scaffolded files", () => {
        expect(existsSync(path.join(targetDir, "package.json"))).toBe(true);
        expect(existsSync(path.join(targetDir, "src"))).toBe(true);
        expect(existsSync(path.join(targetDir, "tsconfig.json"))).toBe(true);
      });

      // The SUBPROCESS budget (execSync timeout: 60s) is the real enforcement
      // for these two; the bun-test timeout must sit ABOVE it or the test
      // kills itself while its child is still inside its own budget (a cold
      // eslint run over a scaffold took 48.5s under the parallel suite -
      // legal per the exec budget, past a 30s test timeout). 90s = exec
      // budget + teardown headroom; a genuinely hung child still dies at 60s.
      const SUBPROCESS_TEST_CEILING_MS = 90_000;

      it(
        "should pass typecheck",
        () => {
          try {
            execSync(
              `bun run --filter '@checkstack/${pluginName}' typecheck`,
              {
                cwd: rootDir,
                stdio: "pipe",
                timeout: 60_000,
              }
            );
          } catch (error) {
            const execError = error as { stderr?: Buffer; stdout?: Buffer };
            const stderr = execError.stderr?.toString() ?? "";
            const stdout = execError.stdout?.toString() ?? "";
            throw new Error(
              `Typecheck failed for ${pluginName}:\n${stderr}\n${stdout}`
            );
          }
        },
        { timeout: SUBPROCESS_TEST_CEILING_MS }
      );

      it(
        "should pass lint",
        () => {
          try {
            execSync(`bun run eslint ${TEST_SCAFFOLDS_DIR}/${pluginName}`, {
              cwd: rootDir,
              stdio: "pipe",
              timeout: 60_000,
            });
          } catch (error) {
            const execError = error as { stderr?: Buffer; stdout?: Buffer };
            const stderr = execError.stderr?.toString() ?? "";
            const stdout = execError.stdout?.toString() ?? "";
            throw new Error(
              `Lint failed for ${pluginName}:\n${stderr}\n${stdout}`
            );
          }
        },
        { timeout: SUBPROCESS_TEST_CEILING_MS }
      );

      // ────────────────────────────────────────────────────────────
      // Dev-server compatibility — one-click `bun run dev` works
      // out of the box. These tests run synchronously against the
      // rendered package.json; no further `bun install` needed
      // because they only inspect static metadata.
      // ────────────────────────────────────────────────────────────

      it("renders a package.json that the install-time validator accepts", () => {
        // Validate against the same schema dev-server and the runtime
        // plugin installer use. Inlined here (rather than imported from
        // dev-server) so `@checkstack/scripts` doesn't take a dep on
        // `@checkstack/dev-server`.
        const pkgJsonPath = path.join(targetDir, "package.json");
        const raw = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as unknown;
        const result = installPackageMetadataSchema.safeParse(raw);
        if (!result.success) {
          throw new Error(
            `Generated package.json fails install-time validation:\n${result.error.issues
              .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
              .join("\n")}`,
          );
        }
        // Sanity-check the metadata shape so a later schema change
        // surfaces here too.
        expect(result.data.name).toBe(`@checkstack/${pluginName}`);
        expect(result.data.checkstack.type).toBe(pluginType);
        // The id lives in code (plugin-metadata.ts); plugin-pack writes it.
        expect(result.data.checkstack.pluginId).toBeUndefined();
        // The plugin API generation it was built against, from the host contract.
        expect(result.data.checkstack.apiVersion).toBe(PLUGIN_API_VERSION);
        // The host range is derived from the checkout's release at scaffold time.
        const release = JSON.parse(
          readFileSync(path.join(rootDir, "core", "release", "package.json"), "utf8"),
        ) as { version: string };
        expect(result.data.checkstack.engines).toBe(
          hostEnginesRange({ hostVersion: release.version }),
        );
        expect(result.data.author).toBeDefined();
        expect(result.data.license).toBe("Elastic-2.0");
      });

      it("includes the @checkstack/scripts devDependency so `bunx @checkstack/scripts plugin-pack` resolves", () => {
        const pkg = JSON.parse(
          readFileSync(path.join(targetDir, "package.json"), "utf8"),
        ) as { devDependencies?: Record<string, string> };
        expect(pkg.devDependencies?.["@checkstack/scripts"]).toBeDefined();
      });

      it("includes @checkstack/dev-server (backend/frontend only) so the local dev loop is one-click", () => {
        const pkg = JSON.parse(
          readFileSync(path.join(targetDir, "package.json"), "utf8"),
        ) as { devDependencies?: Record<string, string> };
        if (!RUNTIME_TYPES.has(pluginType)) {
          // Common and contract packages have no runtime, so the dev server
          // makes no sense for them.
          expect(pkg.devDependencies?.["@checkstack/dev-server"]).toBeUndefined();
        } else {
          expect(pkg.devDependencies?.["@checkstack/dev-server"]).toBeDefined();
        }
      });

      it("includes the `pack` script (and the `dev` script for backend/frontend)", () => {
        const pkg = JSON.parse(
          readFileSync(path.join(targetDir, "package.json"), "utf8"),
        ) as { scripts?: Record<string, string> };
        // Uses the installed `checkstack-scripts` bin (from the
        // @checkstack/scripts devDependency), NOT `bunx @checkstack/scripts`:
        // bunx re-resolves/caches by version and can run a stale copy, whereas
        // the local bin always matches the pinned devDependency.
        expect(pkg.scripts?.pack).toBe("checkstack-scripts plugin-pack");
        if (RUNTIME_TYPES.has(pluginType)) {
          // Backend/frontend templates pin the dev script to the
          // `checkstack-dev` bin (provided by `@checkstack/dev-server`,
          // which the template adds as a devDependency).
          expect(pkg.scripts?.dev).toBe("checkstack-dev");
        }
      });

      if (pluginType === "backend-api") {
        it("declares the contract type and imports only the allowed packages", () => {
          const pkg = JSON.parse(
            readFileSync(path.join(targetDir, "package.json"), "utf8"),
          ) as { dependencies: Record<string, string> };
          expect(Object.keys(pkg.dependencies).toSorted()).toEqual([
            "@checkstack/backend-api",
            "@checkstack/common",
            `@checkstack/${TEST_BASE_NAME}-common`,
            "zod",
          ]);
        });

        it("exports an extension point, a contributor interface and a hook", () => {
          const src = readFileSync(path.join(targetDir, "src", "index.ts"), "utf8");
          expect(src).toContain("createExtensionPoint");
          expect(src).toContain("defineHook");
          expect(src).toContain("interface ScaffoldtestContributor");
        });

        it("passes the dependency-direction audit", async () => {
          const { auditDependencyDirection } = await import("./doctor/dependencies");
          const { readPackageManifest } = await import("./doctor/dependencies");
          const manifest = readPackageManifest({ dir: targetDir });
          expect(manifest).toBeDefined();
          expect(auditDependencyDirection({ packages: [manifest!] })).toEqual([]);
        });
      }

      if (pluginType === "backend") {
        it("imports its contract from the -backend-api package and depends on it", () => {
          const pkg = JSON.parse(
            readFileSync(path.join(targetDir, "package.json"), "utf8"),
          ) as {
            dependencies: Record<string, string>;
            checkstack: { bundle?: string[] };
          };
          expect(pkg.dependencies[`@checkstack/${TEST_BASE_NAME}-backend-api`]).toBe(
            "workspace:*",
          );
          expect(pkg.checkstack.bundle).toContain(
            `@checkstack/${TEST_BASE_NAME}-backend-api`,
          );
          const src = readFileSync(path.join(targetDir, "src", "index.ts"), "utf8");
          expect(src).toContain(`from "@checkstack/${TEST_BASE_NAME}-backend-api"`);
        });
      }

      if (pluginType === "common") {
        // Regression guard (#251 Phase 3): the common package's
        // `definePluginMetadata({ pluginId })` MUST be the bare base name —
        // the same value the backend's `checkstack.pluginId` uses for
        // `/api/<pluginId>/*` routing. If this drifts to `<base>-common`
        // (the `pluginName`), the plugin-metadata registry is keyed
        // differently from the route and every request 500s with
        // "Plugin metadata not found in registry". The end-to-end
        // `*.it.test.ts` lane catches it too, but this pins it in the fast
        // lane so the fix can't silently regress.
        it("declares the routing pluginId (base name) in plugin-metadata.ts", () => {
          const metaSrc = readFileSync(
            path.join(targetDir, "src", "plugin-metadata.ts"),
            "utf8",
          );
          expect(metaSrc).toContain(`pluginId: "${TEST_BASE_NAME}",`);
          expect(metaSrc).not.toContain(`"${TEST_BASE_NAME}-common"`);
        });
      }
    });
  }
});
