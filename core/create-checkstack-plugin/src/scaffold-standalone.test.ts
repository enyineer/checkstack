import { describe, it, expect, afterAll, beforeAll } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  scaffoldStandaloneWorkspace,
  localSiblingNames,
} from "./scaffold-standalone";
import { PLUGIN_API_VERSION, type FamilyId } from "@checkstack/scripts/scaffold";
import { createNpmViewResolver } from "./npm-view-resolver";

const OWNERSHIP = {
  author: "Ada <ada@acme.example>",
  license: "MIT",
  repository: "https://git.example/acme/widget",
};

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccp-standalone-"));
  tmpDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function readPkg(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** A resolver that pins every published @checkstack/* dep to a fixed version. */
function fixedResolver(
  baseName: string,
  packageScope: string,
  layout: "single" | "packages" = "packages",
) {
  return createNpmViewResolver({
    runNpmView: ({ packageName }) =>
      Promise.resolve({ version: `9.9.9-${packageName.length}` }),
    localSiblings: localSiblingNames({ baseName, packageScope, layout }),
  });
}

// The scaffold tests assert over the emitted tree WITHOUT mutating it, and
// there are only two distinct input configs across every test: a scoped
// ("acme") and an unscoped ("") workspace. Scaffolding each ONCE and sharing
// the result collapses this heavy, FS-syscall-bound work (a full workspace
// tree per test) from per-test to twice — which is what let a ~110ms test
// balloon past the 30s suite timeout under the parallel suite's tmpdir I/O
// contention. The resolver is deterministic (version by name length), so a
// shared scaffold is byte-identical to a per-test one.
let acmeRoot: string;
let unscopedRoot: string;

beforeAll(async () => {
  acmeRoot = makeTmpDir();
  await scaffoldStandaloneWorkspace({
    rootDir: acmeRoot,
    baseName: "widget",
    description: "Widget plugin",
    packageScope: "acme",
    ownership: OWNERSHIP,
    layout: "packages",
    resolveVersion: fixedResolver("widget", "acme"),
  });

  unscopedRoot = makeTmpDir();
  await scaffoldStandaloneWorkspace({
    rootDir: unscopedRoot,
    baseName: "widget",
    description: "Widget plugin",
    packageScope: "",
    ownership: OWNERSHIP,
    layout: "packages",
    resolveVersion: fixedResolver("widget", ""),
  });
});

describe("localSiblingNames", () => {
  it("builds scoped sibling names", () => {
    expect(
      localSiblingNames({
        baseName: "widget",
        packageScope: "acme",
        layout: "packages",
      }),
    ).toEqual(
      new Set([
        "@acme/widget-common",
        "@acme/widget-backend",
        "@acme/widget-frontend",
      ]),
    );
  });

  it("a single-package plugin has no local siblings besides itself", () => {
    expect(
      localSiblingNames({
        baseName: "widget",
        packageScope: "acme",
        layout: "single",
      }),
    ).toEqual(new Set(["@acme/widget"]));
  });

  it("builds unscoped sibling names", () => {
    expect(
      localSiblingNames({
        baseName: "widget",
        packageScope: "",
        layout: "packages",
      }),
    ).toEqual(
      new Set(["widget-common", "widget-backend", "widget-frontend"]),
    );
  });
});

describe("scaffoldStandaloneWorkspace — layout", () => {
  it("emits a root workspace + the trio under packages/", () => {
    const root = acmeRoot;
    expect(fs.existsSync(path.join(root, "package.json"))).toBe(true);
    expect(fs.existsSync(path.join(root, "tsconfig.json"))).toBe(true);
    expect(fs.existsSync(path.join(root, "eslint.config.mjs"))).toBe(true);
    expect(fs.existsSync(path.join(root, ".gitignore"))).toBe(true);
    expect(fs.existsSync(path.join(root, "README.md"))).toBe(true);
    expect(fs.existsSync(path.join(root, ".changeset", "config.json"))).toBe(
      true,
    );

    for (const type of ["common", "backend", "frontend"]) {
      expect(
        fs.existsSync(
          path.join(root, "packages", `widget-${type}`, "package.json"),
        ),
      ).toBe(true);
    }
  });

  it("makes the root a private Bun workspace with forwarding scripts", () => {
    const pkg = readPkg(path.join(acmeRoot, "package.json"));
    expect(pkg.private).toBe(true);
    expect(pkg.workspaces).toEqual(["packages/*"]);
    const scripts = pkg.scripts as Record<string, string>;
    expect(scripts.dev).toContain("@acme/widget-backend");
    expect(scripts.pack).toContain("--bundle");
  });
});

describe("scaffoldStandaloneWorkspace — lint config", () => {
  it("lists @checkstack/eslint-plugin as a root devDependency", () => {
    const pkg = readPkg(path.join(acmeRoot, "package.json"));
    const devDeps = pkg.devDependencies as Record<string, string>;
    // Resolved from the registry like every package dep, never hand-pinned.
    expect(devDeps["@checkstack/eslint-plugin"]).toBe(
      `^9.9.9-${"@checkstack/eslint-plugin".length}`,
    );
  });

  it("applies checkstack.configs.recommended to the frontend package only", () => {
    const config = fs.readFileSync(
      path.join(acmeRoot, "eslint.config.mjs"),
      "utf8",
    );
    expect(config).toContain(
      'import checkstack from "@checkstack/eslint-plugin"',
    );
    expect(config).toContain("...checkstack.configs.recommended");
    expect(config).toContain('files: ["packages/*-frontend/**/*.{ts,tsx}"]');
  });
});

describe("scaffoldStandaloneWorkspace — versions", () => {
  it("rewrites every published @checkstack/* dep to a concrete version", () => {
    const backend = readPkg(
      path.join(acmeRoot, "packages", "widget-backend", "package.json"),
    );
    const deps = backend.dependencies as Record<string, string>;
    const devDeps = backend.devDependencies as Record<string, string>;
    // A published @checkstack/* dep is now a concrete caret.
    expect(deps["@checkstack/backend-api"]).toMatch(/^\^9\.9\.9/);
    expect(devDeps["@checkstack/scripts"]).toMatch(/^\^9\.9\.9/);
  });

  it("leaves the local trio siblings as workspace:* and no published workspace:* survives", () => {
    const root = acmeRoot;
    const backend = readPkg(
      path.join(root, "packages", "widget-backend", "package.json"),
    );
    const deps = backend.dependencies as Record<string, string>;
    // The local common sibling stays a workspace range (installs locally).
    expect(deps["@acme/widget-common"]).toBe("workspace:*");

    // No @checkstack/* (published) range is left as workspace:* in any
    // trio package.
    for (const type of ["common", "backend", "frontend"]) {
      const pkg = readPkg(
        path.join(root, "packages", `widget-${type}`, "package.json"),
      );
      const sections = ["dependencies", "devDependencies", "peerDependencies"];
      for (const section of sections) {
        const block = pkg[section] as Record<string, string> | undefined;
        if (!block) continue;
        for (const [name, range] of Object.entries(block)) {
          if (name.startsWith("@checkstack/")) {
            expect(range.startsWith("workspace:")).toBe(false);
          }
        }
      }
    }
  });
});

describe("scaffoldStandaloneWorkspace — bundle emission", () => {
  it("sets checkstack.bundle on the backend listing the scoped siblings", () => {
    const backend = readPkg(
      path.join(acmeRoot, "packages", "widget-backend", "package.json"),
    );
    const checkstack = backend.checkstack as { bundle?: string[] };
    expect(checkstack.bundle).toEqual([
      "@acme/widget-common",
      "@acme/widget-frontend",
    ]);
  });

  it("does NOT set checkstack.bundle on the common/frontend siblings", () => {
    for (const type of ["common", "frontend"]) {
      const pkg = readPkg(
        path.join(unscopedRoot, "packages", `widget-${type}`, "package.json"),
      );
      const checkstack = pkg.checkstack as { bundle?: unknown };
      expect(checkstack.bundle).toBeUndefined();
    }
  });

  it("emits unscoped sibling bundle names when no scope is given", () => {
    const backend = readPkg(
      path.join(unscopedRoot, "packages", "widget-backend", "package.json"),
    );
    expect(backend.name).toBe("widget-backend");
    const checkstack = backend.checkstack as { bundle?: string[] };
    expect(checkstack.bundle).toEqual(["widget-common", "widget-frontend"]);
  });
});

describe("scaffoldStandaloneWorkspace - single package (the default layout)", () => {
  let single: string;

  beforeAll(async () => {
    single = makeTmpDir();
    await scaffoldStandaloneWorkspace({
      rootDir: single,
      baseName: "widget",
      description: "Widget plugin",
      packageScope: "acme",
      ownership: OWNERSHIP,
      layout: "single",
      resolveVersion: fixedResolver("widget", "acme", "single"),
    });
  });

  it("emits the root workspace and ONE package under packages/<name>", () => {
    expect(fs.readdirSync(path.join(single, "packages"))).toEqual(["widget"]);
    const dir = path.join(single, "packages", "widget");
    for (const file of [
      "package.json",
      "tsconfig.json",
      "vite.config.ts",
      "src/common/index.ts",
      "src/backend/index.ts",
      "src/backend/schema.ts",
      "src/frontend/index.tsx",
      "src/frontend/bunfig.toml",
      "drizzle/0000_init.sql",
    ]) {
      expect(fs.existsSync(path.join(dir, file))).toBe(true);
    }
  });

  it("declares a plugin package with the three entry points and no bundle", () => {
    const pkg = readPkg(path.join(single, "packages", "widget", "package.json"));
    expect(pkg.name).toBe("@acme/widget");
    // The host range comes from the (stubbed) registry resolution of the SDK.
    expect(pkg.checkstack).toEqual({
      type: "plugin",
      engines: "^9.0.0",
      apiVersion: PLUGIN_API_VERSION,
    });
    expect(pkg.exports).toEqual({
      "./common": { import: "./src/common/index.ts" },
      "./backend": { import: "./src/backend/index.ts" },
      "./frontend": { import: "./src/frontend/index.tsx" },
    });
    expect(pkg.files).toEqual([
      "src",
      "dist",
      "drizzle",
      // Tests stay in the repository.
      "!src/**/*.test.ts",
      "!src/**/*.test.tsx",
    ]);
    expect(pkg.version).toBe("0.1.0");
  });

  it("wires the root scripts to the one package, without --bundle", () => {
    const root = readPkg(path.join(single, "package.json"));
    const scripts = root.scripts as Record<string, string>;
    expect(scripts.dev).toBe("bun run --filter '@acme/widget' dev");
    expect(scripts.pack).toBe("bun run --filter '@acme/widget' pack");
    expect(scripts.generate).toBe("bun run --filter '@acme/widget' generate");
    const tsconfig = JSON.parse(
      fs.readFileSync(path.join(single, "tsconfig.json"), "utf8"),
    ) as { references: Array<{ path: string }> };
    expect(tsconfig.references).toEqual([{ path: "./packages/widget" }]);
  });

  it("lints the frontend part with the Checkstack rules", () => {
    const config = fs.readFileSync(path.join(single, "eslint.config.mjs"), "utf8");
    expect(config).toContain('files: ["packages/*/src/frontend/**/*.{ts,tsx}"]');
  });

  it("imports the common part relatively and never by package name", () => {
    const dir = path.join(single, "packages", "widget", "src");
    const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8");
    expect(read("backend/router.ts")).toContain('from "../common"');
    expect(read("frontend/index.tsx")).toContain('from "../common"');
    expect(read("frontend/components/WidgetListPage.tsx")).toContain(
      'from "../../common"',
    );
    for (const file of [
      "backend/index.ts",
      "backend/service.ts",
      "backend/index.test.ts",
      "frontend/components/WidgetListPage.test.tsx",
    ]) {
      expect(read(file)).not.toContain("widget-common");
    }
  });

  it("keeps the plugin id in code (bare base name) and out of package.json", () => {
    const meta = fs.readFileSync(
      path.join(single, "packages", "widget", "src/common/plugin-metadata.ts"),
      "utf8",
    );
    expect(meta).toContain('pluginId: "widget"');
    const pkg = readPkg(path.join(single, "packages", "widget", "package.json"));
    expect((pkg.checkstack as { pluginId?: string }).pluginId).toBeUndefined();
  });

  it("resolves every published @checkstack/* range to a concrete version", () => {
    const pkg = readPkg(path.join(single, "packages", "widget", "package.json"));
    for (const section of ["dependencies", "devDependencies"]) {
      for (const [name, range] of Object.entries(
        pkg[section] as Record<string, string>,
      )) {
        if (name.startsWith("@checkstack/")) {
          expect(range.startsWith("workspace:")).toBe(false);
        }
      }
    }
  });
});

describe("scaffoldStandaloneWorkspace - with a backend-api contract package", () => {
  it("lists the contract among the local siblings", () => {
    expect(
      localSiblingNames({
        baseName: "widget",
        packageScope: "acme",
        layout: "packages",
        withBackendApi: true,
      }),
    ).toEqual(
      new Set([
        "@acme/widget-common",
        "@acme/widget-backend-api",
        "@acme/widget-backend",
        "@acme/widget-frontend",
      ]),
    );
  });

  it("scaffolds the contract, wires the backend to it and the root around it", async () => {
    const root = makeTmpDir();
    await scaffoldStandaloneWorkspace({
      rootDir: root,
      baseName: "widget",
      description: "Widget plugin",
      packageScope: "acme",
      ownership: OWNERSHIP,
      layout: "packages",
      withBackendApi: true,
      resolveVersion: createNpmViewResolver({
        runNpmView: ({ packageName }) =>
          Promise.resolve({ version: `9.9.9-${packageName.length}` }),
        localSiblings: localSiblingNames({
          baseName: "widget",
          packageScope: "acme",
          layout: "packages",
          withBackendApi: true,
        }),
      }),
    });

    const contract = readPkg(
      path.join(root, "packages", "widget-backend-api", "package.json"),
    ) as {
      checkstack: { type: string };
      dependencies: Record<string, string>;
    };
    expect(contract.checkstack.type).toBe("backend-api");
    expect(contract.dependencies["@acme/widget-common"]).toBe("workspace:*");
    expect(Object.values(contract.dependencies).join()).not.toContain("workspace:*,workspace:*,workspace:*");

    const backend = readPkg(
      path.join(root, "packages", "widget-backend", "package.json"),
    ) as {
      checkstack: { bundle: string[] };
      dependencies: Record<string, string>;
    };
    expect(backend.dependencies["@acme/widget-backend-api"]).toBe("workspace:*");
    expect(backend.checkstack.bundle).toContain("@acme/widget-backend-api");

    const tsconfig = fs.readFileSync(path.join(root, "tsconfig.json"), "utf8");
    expect(tsconfig).toContain("./packages/widget-backend-api");
    expect(fs.readFileSync(path.join(root, "README.md"), "utf8")).toContain(
      "widget-backend-api",
    );
  });

  it("refuses the contract package in the single-package layout", async () => {
    await expect(
      scaffoldStandaloneWorkspace({
        rootDir: makeTmpDir(),
        baseName: "widget",
        description: "Widget plugin",
        packageScope: "acme",
        ownership: OWNERSHIP,
        layout: "single",
        withBackendApi: true,
        resolveVersion: () => Promise.resolve("1.0.0"),
      }),
    ).rejects.toThrow("three-package layout");
  });
});

describe("scaffoldStandaloneWorkspace - a plugin family", () => {
  async function scaffold({ family, baseName }: { family: FamilyId; baseName: string }) {
    const root = makeTmpDir();
    await scaffoldStandaloneWorkspace({
      rootDir: root,
      baseName,
      description: "Family plugin",
      packageScope: "acme",
      ownership: OWNERSHIP,
      layout: "single",
      family,
      resolveVersion: createNpmViewResolver({
        runNpmView: ({ packageName }) =>
          Promise.resolve({ version: `9.9.9-${packageName.length}` }),
        localSiblings: localSiblingNames({
          baseName,
          packageScope: "acme",
          layout: "single",
          family,
        }),
      }),
    });
    return root;
  }

  it("emits the root workspace and ONE prefixed backend package for a backend-only family", async () => {
    const root = await scaffold({ family: "notification-channel", baseName: "acme" });
    expect(fs.readdirSync(path.join(root, "packages"))).toEqual([
      "notification-acme-backend",
    ]);
    const pkg = readPkg(
      path.join(root, "packages", "notification-acme-backend", "package.json"),
    );
    expect(pkg.name).toBe("@acme/notification-acme-backend");
    expect(pkg.checkstack).toEqual({
      type: "backend",
      pluginId: "notification-acme",
      engines: "^9.0.0",
      apiVersion: PLUGIN_API_VERSION,
    });
    // Every platform range was resolved; the family is not a manifest field.
    expect(JSON.stringify(pkg)).not.toContain("workspace:");
    expect(JSON.stringify(pkg)).not.toContain("family");
  });

  it("wires the root to the family's backend package, without --bundle", async () => {
    const root = await scaffold({ family: "notification-channel", baseName: "acme" });
    const scripts = readPkg(path.join(root, "package.json")).scripts as Record<
      string,
      string
    >;
    expect(scripts.dev).toBe("bun run --filter '@acme/notification-acme-backend' dev");
    expect(scripts.pack).toBe("bun run --filter '@acme/notification-acme-backend' pack");
    const tsconfig = JSON.parse(
      fs.readFileSync(path.join(root, "tsconfig.json"), "utf8"),
    ) as { references: Array<{ path: string }> };
    expect(tsconfig.references).toEqual([
      { path: "./packages/notification-acme-backend" },
    ]);
    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    expect(readme).toContain("Notification channel");
    expect(readme).not.toContain("listItems");
  });

  it("emits the common, backend and frontend trio for a widget family and bundles it", async () => {
    const root = await scaffold({ family: "status-widget", baseName: "status-widget-acme" });
    expect(fs.readdirSync(path.join(root, "packages")).toSorted()).toEqual([
      "status-widget-acme-backend",
      "status-widget-acme-common",
      "status-widget-acme-frontend",
    ]);
    const backend = readPkg(
      path.join(root, "packages", "status-widget-acme-backend", "package.json"),
    );
    expect((backend.checkstack as { bundle: string[] }).bundle).toEqual([
      "@acme/status-widget-acme-common",
      "@acme/status-widget-acme-frontend",
    ]);
    const scripts = readPkg(path.join(root, "package.json")).scripts as Record<
      string,
      string
    >;
    expect(scripts.pack).toContain("-- --bundle");
  });

  it("knows the local siblings of a family so their ranges stay workspace ranges", () => {
    expect(
      localSiblingNames({
        baseName: "acme",
        packageScope: "acme",
        layout: "single",
        family: "dashboard-widget",
      }),
    ).toEqual(
      new Set([
        "@acme/dashboard-widget-acme-common",
        "@acme/dashboard-widget-acme-backend",
        "@acme/dashboard-widget-acme-frontend",
      ]),
    );
  });
});

describe("scaffoldStandaloneWorkspace - who the plugin belongs to", () => {
  it("is the author, in every manifest and in the README, and never Checkstack", async () => {
    const root = makeTmpDir();
    const siblings = localSiblingNames({
      baseName: "widget",
      packageScope: "acme",
      layout: "packages",
      withBackendApi: true,
    });
    await scaffoldStandaloneWorkspace({
      rootDir: root,
      baseName: "widget",
      description: "Widget plugin",
      packageScope: "acme",
      ownership: OWNERSHIP,
      layout: "packages",
      withBackendApi: true,
      resolveVersion: createNpmViewResolver({
        runNpmView: () => Promise.resolve({ version: "9.9.9" }),
        localSiblings: siblings,
      }),
    });
    for (const dir of fs.readdirSync(path.join(root, "packages"))) {
      const pkg = readPkg(path.join(root, "packages", dir, "package.json"));
      expect(pkg).toMatchObject(OWNERSHIP);
    }
    expect(readPkg(path.join(root, "package.json")).license).toBe("MIT");
    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    expect(readme).toContain("- `license`: MIT");
    expect(readme).not.toContain("Elastic-2.0");
  });
});
