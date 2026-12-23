import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { installPackageMetadataSchema } from "@checkstack/common";
import { PLUGIN_API_VERSION } from "@checkstack/common/host";
import { runDoctor } from "../doctor/doctor";
import { registerHelpers } from "../utils/template";
import { PLUGIN_FAMILIES } from "./families";
import {
  createFixtureWorkspace,
  REPO_ROOT,
  repoWorkspacePackages,
  type FixtureWorkspace,
} from "./fixture-workspace";
import { auditPublicImports } from "./public-imports";
import { scaffoldFamily } from "./scaffold-family";
import { scaffoldPluginSet, scaffoldSinglePackage } from "./scaffold-plugin";

/**
 * THE SCAFFOLD GUARD (extensibility 1.0, guard 7).
 *
 * Every plugin the scaffolder can produce is rendered into a throwaway
 * workspace that looks like a third-party author's repo (own scope, the
 * platform's packages in `node_modules`), then the real tools run on it:
 *
 * - `tsgo` typechecks every package (one program per tsconfig base);
 * - `bun test` runs the tests the scaffold ships;
 * - `doctor` reports zero findings;
 * - the package imports ONLY the public surface of the platform: every
 *   `@checkstack/*` import is a declared dependency, of a published package,
 *   and every imported name exists in that package's export snapshot.
 *
 * It covers the single-package layout, the three-package layout (with its
 * `backend-api` contract package) and every plugin family in the registry, so
 * a template that drifts from the platform's contracts fails here, not in a
 * plugin author's editor.
 */

/** The fixtures are a third party's, so doctor holds them to what it asks of one. */
const OWNERSHIP = { author: "Acme", license: "MIT" };
const SCOPE = "acme";
/** Names of the two plain layouts in the workspace. */
const SINGLE_NAME = "solo";
const PACKAGES_NAME = "trio";

const TSGO = path.join(REPO_ROOT, "node_modules", ".bin", "tsgo");

const tsconfigSchema = z.looseObject({
  extends: z.string(),
  include: z.array(z.string()).optional(),
});

interface Command {
  cwd: string;
  command: string[];
}

async function run({ cwd, command }: Command): Promise<{ code: number; output: string }> {
  const proc = Bun.spawn(command, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, CHECKSTACK_IT: "" },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, output: `${stdout}\n${stderr}`.trim() };
}

/** What a family/layout scaffold wrote: a label for the report and the package dirs. */
interface Scaffolded {
  label: string;
  /** The package whose doctor run covers the plugin (its bundle pulls in the siblings). */
  doctorDir: string;
  packageDirs: string[];
}

const NO_IO = { log: () => {}, warn: () => {} };

describe("scaffolded plugins: typecheck, tests, doctor and public imports", () => {
  let workspace: FixtureWorkspace;
  const scaffolded: Scaffolded[] = [];
  const platform = repoWorkspacePackages();

  beforeAll(async () => {
    registerHelpers();
    workspace = createFixtureWorkspace({ id: "scaffold-guard" });
    const mode = {
      kind: "monorepo",
      rootDir: REPO_ROOT,
      location: workspace.location,
      ownership: OWNERSHIP,
    } as const;

    const single = await scaffoldSinglePackage({
      mode,
      baseName: SINGLE_NAME,
      description: "Single-package fixture",
      packageScope: SCOPE,
      io: NO_IO,
    });
    scaffolded.push({
      label: "single layout",
      doctorDir: single.targetDir,
      packageDirs: [single.targetDir],
    });

    const trio = await scaffoldPluginSet({
      mode,
      baseName: PACKAGES_NAME,
      description: "Three-package fixture",
      types: ["common", "backend-api", "backend", "frontend"],
      packageScope: SCOPE,
      io: NO_IO,
    });
    scaffolded.push({
      label: "packages layout",
      doctorDir: trio.results.find((result) => result.templateData.pluginType === "backend")!
        .targetDir,
      packageDirs: trio.results.map((result) => result.targetDir),
    });

    for (const family of PLUGIN_FAMILIES) {
      const result = await scaffoldFamily({
        mode,
        family,
        name: "acme",
        description: `Fixture of the ${family.id} family`,
        packageScope: SCOPE,
        io: NO_IO,
      });
      scaffolded.push({
        label: `family ${family.id}`,
        doctorDir: result.results.find(
          (entry) => entry.templateData.pluginType === "backend",
        )!.targetDir,
        packageDirs: result.results.map((entry) => entry.targetDir),
      });
    }
    workspace.linkDependencies();
  }, 120_000);

  afterAll(() => {
    workspace?.dispose();
  });

  it("renders every family and both layouts", () => {
    expect(scaffolded.map((entry) => entry.label)).toEqual([
      "single layout",
      "packages layout",
      ...PLUGIN_FAMILIES.map((family) => `family ${family.id}`),
    ]);
    for (const entry of scaffolded) {
      for (const dir of entry.packageDirs) {
        expect(fs.existsSync(path.join(dir, "package.json"))).toBe(true);
      }
    }
  });

  it("typechecks every scaffolded package", async () => {
    // One program per tsconfig base (backend, common, frontend): the packages
    // keep their own `extends` and `include`, only emit is switched off.
    const programs = new Map<string, string[]>();
    for (const dir of workspace.packageDirs()) {
      const tsconfig = tsconfigSchema.parse(
        JSON.parse(fs.readFileSync(path.join(dir, "tsconfig.json"), "utf8")),
      );
      const includes = (tsconfig.include ?? ["src"]).map((entry) =>
        path.join(path.basename(dir), entry),
      );
      programs.set(tsconfig.extends, [...(programs.get(tsconfig.extends) ?? []), ...includes]);
    }
    expect(programs.size).toBeGreaterThan(0);

    const results = await Promise.all(
      [...programs].map(async ([base, include], index) => {
        const file = path.join(workspace.root, `tsconfig.check-${index}.json`);
        fs.writeFileSync(
          file,
          JSON.stringify({
            extends: base,
            compilerOptions: {
              composite: false,
              incremental: false,
              declaration: false,
              emitDeclarationOnly: false,
              noEmit: true,
            },
            include,
          }),
        );
        return { base, ...(await run({ cwd: workspace.root, command: [TSGO, "-p", file] })) };
      }),
    );
    const failures = results.filter((result) => result.code !== 0);
    expect(
      failures.map((failure) => `${failure.base}\n${failure.output}`),
    ).toEqual([]);
  }, 240_000);

  it("imports only the public surface of the platform (declared, published, exported)", () => {
    const findings = workspace.packageDirs().flatMap((dir) =>
      auditPublicImports({ packageDir: dir, workspace: platform }).map(
        (finding) => `${path.basename(dir)}/${finding.file}: ${finding.specifier}: ${finding.message}`,
      ),
    );
    expect(findings).toEqual([]);
  });

  it("writes the API generation, the plugin id and no family marker into every manifest", () => {
    for (const entry of scaffolded) {
      for (const dir of entry.packageDirs) {
        const pkg: unknown = JSON.parse(
          fs.readFileSync(path.join(dir, "package.json"), "utf8"),
        );
        const parsed = installPackageMetadataSchema.safeParse(pkg);
        expect(parsed.success).toBe(true);
        const checkstack = (pkg as { checkstack: Record<string, unknown> }).checkstack;
        expect(checkstack.apiVersion).toBe(PLUGIN_API_VERSION);
        // `checkstack.family` is scaffolding input, never part of the manifest.
        expect(checkstack).not.toHaveProperty("family");
        if (entry.label.startsWith("family ")) {
          expect(typeof checkstack.pluginId).toBe("string");
        }
      }
    }
  });

  for (const label of [
    "single layout",
    "packages layout",
    ...PLUGIN_FAMILIES.map((family) => `family ${family.id}`),
  ]) {
    it(`doctor reports zero findings: ${label}`, async () => {
      const entry = scaffolded.find((candidate) => candidate.label === label)!;
      const report = await runDoctor({ dir: entry.doctorDir });
      expect(report.findings).toEqual([]);
    }, 120_000);
  }

  it("the scaffolds' own tests pass", async () => {
    // `bun test` per package, a few at a time: each is a fresh process on a
    // package that only sees the workspace's node_modules, like an author's.
    const packages = workspace.packageDirs();
    const results: Array<{ name: string; code: number; output: string }> = [];
    const queue = [...packages];
    const worker = async (): Promise<void> => {
      for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
        const pkg = z
          .object({ scripts: z.record(z.string(), z.string()) })
          .parse(JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")));
        expect(pkg.scripts.test).toBeDefined();
        const result = await run({ cwd: dir, command: ["bun", "run", "test"] });
        results.push({ name: path.basename(dir), ...result });
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    const failures = results.filter((result) => result.code !== 0);
    expect(
      failures.map((failure) => `${failure.name}\n${failure.output.slice(-3000)}`),
    ).toEqual([]);
    expect(results.map((result) => result.name).toSorted()).toEqual(
      packages.map((dir) => path.basename(dir)).toSorted(),
    );
  }, 300_000);
});

describe("doctor on a single-package plugin that imports another plugin's backend", () => {
  let workspace: FixtureWorkspace;
  let nosyDir: string;

  beforeAll(async () => {
    registerHelpers();
    workspace = createFixtureWorkspace({ id: "scaffold-guard-direction" });
    const single = await scaffoldSinglePackage({
      mode: {
        kind: "monorepo",
        rootDir: REPO_ROOT,
        location: workspace.location,
        ownership: OWNERSHIP,
      },
      baseName: "nosy",
      description: "Single-package fixture that reaches into a neighbour",
      packageScope: SCOPE,
      io: NO_IO,
    });
    nosyDir = single.targetDir;
    // The neighbour: a single-package plugin of another author with a backend entry point.
    const gadget = path.join(workspace.root, "gadget");
    fs.mkdirSync(path.join(gadget, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(gadget, "package.json"),
      JSON.stringify({
        name: `@${SCOPE}/gadget`,
        exports: { "./backend": "./src/backend.ts", "./common": "./src/common.ts" },
      }),
    );
    fs.writeFileSync(path.join(gadget, "src", "backend.ts"), "export const gadgetBackend = 1;\n");
    fs.writeFileSync(path.join(gadget, "src", "common.ts"), "export const gadgetCommon = 1;\n");
    const manifestFile = path.join(nosyDir, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as {
      dependencies: Record<string, string>;
    };
    manifest.dependencies[`@${SCOPE}/gadget`] = "workspace:*";
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, undefined, 2));
    workspace.linkDependencies();
  }, 60_000);

  afterAll(() => {
    workspace?.dispose();
  });

  it("is clean while it only imports the neighbour's common part", async () => {
    fs.appendFileSync(
      path.join(nosyDir, "src", "backend", "gadget-reader.ts"),
      `import { gadgetCommon } from "@${SCOPE}/gadget/common";\nexport const read = gadgetCommon;\n`,
    );
    const report = await runDoctor({ dir: nosyDir });
    expect(report.findings).toEqual([]);
  }, 60_000);

  it("flags the import of the neighbour's backend part like a -backend dependency", async () => {
    fs.appendFileSync(
      path.join(nosyDir, "src", "backend", "gadget-reader.ts"),
      `import { gadgetBackend } from "@${SCOPE}/gadget/backend";\nexport const readBackend = gadgetBackend;\n`,
    );
    const report = await runDoctor({ dir: nosyDir });
    const direction = report.findings.filter(
      (finding) => finding.check === "dependency-direction",
    );
    expect(direction).toHaveLength(1);
    expect(direction[0]?.message).toContain(`@${SCOPE}/gadget/backend`);
    expect(direction[0]?.message).toContain(`@${SCOPE}/gadget/common`);
  }, 60_000);
});
