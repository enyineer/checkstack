import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { registerHelpers } from "./utils/template";
import { scaffoldSinglePackage } from "./scaffold/scaffold-plugin";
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

const TEST_BASE_NAME = "scaffoldsingle";
const TEST_SCAFFOLDS_DIR = "plugins/_test-scaffolds";
const PACKAGE_NAME = `@checkstack/${TEST_BASE_NAME}`;

/**
 * The single-package scaffold (`checkstack.type: "plugin"`): scaffolded into the
 * monorepo's test-scaffold workspace, then doctor / typecheck / lint / tests are
 * run on it, like `templates.test.ts` does for the three-package form.
 */
describe("CLI template scaffolding: single-package plugin", () => {
  const rootDir = path.resolve(__dirname, "../../..");
  const scaffoldsDir = path.join(rootDir, TEST_SCAFFOLDS_DIR);
  const targetDir = path.join(scaffoldsDir, TEST_BASE_NAME);

  beforeAll(async () => {
    registerHelpers();
    if (existsSync(targetDir)) rmSync(targetDir, { recursive: true });
    mkdirSync(scaffoldsDir, { recursive: true });

    await scaffoldSinglePackage({
      mode: { kind: "monorepo", rootDir, location: TEST_SCAFFOLDS_DIR },
      baseName: TEST_BASE_NAME,
      description: "Single-package test plugin for template validation",
      io: { log: () => {}, warn: () => {} },
    });

    execSync("bun install", { cwd: rootDir, stdio: "pipe", timeout: 120_000 });
  }, 180_000);

  afterAll(() => {
    if (existsSync(targetDir)) rmSync(targetDir, { recursive: true });
    execSync("bun install", { cwd: rootDir, stdio: "pipe", timeout: 60_000 });
  }, 120_000);

  it("renders a package.json the install-time validator accepts", () => {
    const raw = JSON.parse(
      readFileSync(path.join(targetDir, "package.json"), "utf8"),
    ) as unknown;
    const result = installPackageMetadataSchema.safeParse(raw);
    if (!result.success) {
      throw new Error(
        result.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("\n"),
      );
    }
    expect(result.data.name).toBe(PACKAGE_NAME);
    expect(result.data.checkstack.type).toBe("plugin");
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
  });

  it("reports zero doctor findings across the three parts", async () => {
    const { runDoctor } = await import("./doctor/doctor");
    const report = await runDoctor({ dir: targetDir });
    expect(report.packages.map((pkg) => pkg.type)).toEqual([
      "common",
      "backend",
      "frontend",
    ]);
    expect(report.findings).toEqual([]);
  }, 120_000);

  it("plugin-pack validate-only passes (doctor runs inside it)", () => {
    const output = execSync(
      `bun run core/scripts/src/commands/plugin-pack.ts --validate-only --cwd ${TEST_SCAFFOLDS_DIR}/${TEST_BASE_NAME}`,
      { cwd: rootDir, stdio: "pipe", timeout: 120_000 },
    ).toString();
    expect(output).toContain("Plugin valid");
  }, 150_000);

  it("passes typecheck", () => {
    try {
      execSync(`bun run --filter '${PACKAGE_NAME}' typecheck`, {
        cwd: rootDir,
        stdio: "pipe",
        timeout: 60_000,
      });
    } catch (error) {
      const e = error as { stderr?: Buffer; stdout?: Buffer };
      throw new Error(
        `Typecheck failed:\n${e.stderr?.toString() ?? ""}\n${e.stdout?.toString() ?? ""}`,
      );
    }
  }, 90_000);

  it("passes lint", () => {
    try {
      execSync(`bun run eslint ${TEST_SCAFFOLDS_DIR}/${TEST_BASE_NAME}`, {
        cwd: rootDir,
        stdio: "pipe",
        timeout: 60_000,
      });
    } catch (error) {
      const e = error as { stderr?: Buffer; stdout?: Buffer };
      throw new Error(
        `Lint failed:\n${e.stderr?.toString() ?? ""}\n${e.stdout?.toString() ?? ""}`,
      );
    }
  }, 90_000);

  it("ships working tests: the scaffold's own `test` script passes", () => {
    try {
      execSync("bun run test", {
        cwd: targetDir,
        stdio: "pipe",
        timeout: 120_000,
      });
    } catch (error) {
      const e = error as { stderr?: Buffer; stdout?: Buffer };
      throw new Error(
        `Scaffold tests failed:\n${e.stderr?.toString() ?? ""}\n${e.stdout?.toString() ?? ""}`,
      );
    }
  }, 150_000);

  it("includes the dev, pack, build and generate scripts", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(targetDir, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.dev).toBe("checkstack-dev");
    expect(pkg.scripts.pack).toBe("checkstack-scripts plugin-pack");
    expect(pkg.scripts.generate).toBe("checkstack-migrate-generate");
    expect(pkg.scripts.build).toContain("vite build");
  });
});
