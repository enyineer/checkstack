import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { registerHelpers } from "./utils/template";
import { scaffoldPluginSet } from "./scaffold/scaffold-plugin";
import { execSync } from "node:child_process";
import { rmSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BASE_NAME = "scaffoldlib";
const SCAFFOLDS_DIR = "plugins/_test-scaffolds";
const LIBRARY_TYPES = ["node", "react"] as const;

/**
 * The plain-library scaffolds (`bun run create` kinds `node` and `react`) live
 * in the monorepo workspace, so they must pass the same `bun run lint`
 * (`checkstack/enforce-package-metadata`, ...) as any package.
 */
describe("plain library scaffolds (node, react)", () => {
  const rootDir = path.resolve(__dirname, "../../..");
  const scaffoldsDir = path.join(rootDir, SCAFFOLDS_DIR);

  // The folder is shared with the other scaffold suites, so remove only the
  // packages this suite created.
  const removeScaffolds = () => {
    for (const type of LIBRARY_TYPES) {
      const dir = path.join(scaffoldsDir, `${BASE_NAME}-${type}`);
      if (existsSync(dir)) rmSync(dir, { recursive: true });
    }
  };

  beforeAll(async () => {
    registerHelpers();
    removeScaffolds();
    mkdirSync(scaffoldsDir, { recursive: true });

    for (const type of LIBRARY_TYPES) {
      await scaffoldPluginSet({
        mode: { kind: "monorepo", rootDir, location: SCAFFOLDS_DIR },
        baseName: BASE_NAME,
        description: "Test library for template validation",
        types: [type],
        io: { log: () => {}, warn: () => {} },
      });
    }
    execSync("bun install", { cwd: rootDir, stdio: "pipe", timeout: 120_000 });
  }, 180_000);

  afterAll(() => {
    removeScaffolds();
    execSync("bun install", { cwd: rootDir, stdio: "pipe", timeout: 60_000 });
  }, 120_000);

  for (const type of LIBRARY_TYPES) {
    const pluginName = `${BASE_NAME}-${type}`;
    const targetDir = path.join(scaffoldsDir, pluginName);

    describe(`${type} library`, () => {
      it("declares a checkstack.type the lint rule accepts", () => {
        const pkg = JSON.parse(
          readFileSync(path.join(targetDir, "package.json"), "utf8"),
        ) as { checkstack?: { type?: string } };
        expect(pkg.checkstack?.type).toBe("tooling");
      });

      it("passes lint", () => {
        try {
          execSync(`bun run eslint ${SCAFFOLDS_DIR}/${pluginName}`, {
            cwd: rootDir,
            stdio: "pipe",
            timeout: 60_000,
          });
        } catch (error) {
          const execError = error as { stderr?: Buffer; stdout?: Buffer };
          throw new Error(
            `Lint failed for ${pluginName}:\n${execError.stderr?.toString() ?? ""}\n${execError.stdout?.toString() ?? ""}`,
          );
        }
      }, 90_000);
    });
  }
});
