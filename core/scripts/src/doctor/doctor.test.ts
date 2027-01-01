import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { hostEnginesRange } from "@checkstack/common/host";
import { loadDrizzleKit } from "./drizzle-kit";
import { readHostRelease } from "./compat";
import { runDoctor } from "./doctor";
import { formatReport } from "./report";

/**
 * Fixture plugins are written under this package (not the OS temp dir) so the
 * modules doctor imports resolve `@checkstack/*` from this package's
 * node_modules, exactly as a plugin workspace's own would.
 */
const FIXTURE_ROOT = path.join(import.meta.dir, ".fixtures");

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (fs.existsSync(FIXTURE_ROOT) && fs.readdirSync(FIXTURE_ROOT).length === 0) {
    fs.rmdirSync(FIXTURE_ROOT);
  }
});

function writeFiles({
  dir,
  files,
}: {
  dir: string;
  files: Record<string, string>;
}): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(dir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

/** What every frontend declares because the host shares it. */
const SHARED = {
  react: "^19.2.0",
  "react-dom": "^19.2.0",
  "react-router": "^8.5.1",
  "@tanstack/react-query": "^5.100.14",
};

/** The range a plugin built against this checkout declares. */
const HOST_ENGINES = hostEnginesRange({
  hostVersion: readHostRelease({ dir: FIXTURE_ROOT })!,
});

function manifest({
  name,
  type,
  extra = {},
  dependencies,
}: {
  name: string;
  type: "common" | "backend-api" | "backend" | "frontend";
  extra?: Record<string, unknown>;
  dependencies?: Record<string, string>;
}): string {
  return JSON.stringify({
    name,
    ...(dependencies ? { dependencies } : {}),
    version: "0.0.1",
    description: "Fixture plugin",
    author: "Tests",
    license: "MIT",
    main: type === "frontend" ? "src/index.tsx" : "src/index.ts",
    checkstack: { type, engines: HOST_ENGINES, apiVersion: 1, ...extra },
  });
}

function newFixture({ name }: { name: string }): string {
  fs.mkdirSync(FIXTURE_ROOT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(FIXTURE_ROOT, `${name}-`));
  created.push(dir);
  return dir;
}

const GOOD_METADATA = `
import { definePluginMetadata } from "@checkstack/common";
export const pluginMetadata = definePluginMetadata({ pluginId: "fixture", title: "Fixture" });
`;

const GOOD_CONTRACT = `
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

export const fixtureContract = {
  listThings: proc({
    userType: "user",
    access: [],
    docs: { summary: "List the things." },
    ai: { label: "List things", effect: "read", description: "List the things." },
  })
    .input(z.object({ query: z.string().max(100).describe("Search text.") }))
    .output(z.array(z.string())),
};
export const FixtureApi = createClientDefinition({ plugin: pluginMetadata, contract: fixtureContract });
`;

function commonFiles({
  metadata = GOOD_METADATA,
  contract = GOOD_CONTRACT,
}: {
  metadata?: string;
  contract?: string;
} = {}): Record<string, string> {
  return {
    "src/plugin-metadata.ts": metadata,
    "src/rpc-contract.ts": contract,
    "src/index.ts":
      'export * from "./plugin-metadata";\nexport * from "./rpc-contract";\n',
  };
}

describe("doctor: single-package plugin", () => {
  const singleManifest = JSON.stringify({
    name: "fixture-single",
    version: "0.0.1",
    description: "Fixture plugin",
    author: "Tests",
    license: "MIT",
    exports: {
      "./common": { import: "./src/common/index.ts" },
      "./backend": { import: "./src/backend/index.ts" },
      "./frontend": { import: "./src/frontend/index.tsx" },
    },
    files: ["src", "dist"],
    dependencies: SHARED,
    scripts: { build: "checkstack-scripts plugin-build" },
    checkstack: { type: "plugin", engines: HOST_ENGINES, apiVersion: 1 },
  });

  const backendIndex = `
import { createBackendPlugin } from "@checkstack/backend-api";
import { pluginMetadata } from "../common";
export default createBackendPlugin({ metadata: pluginMetadata, register() {} });
`;
  const frontendIndex = `
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { pluginMetadata } from "../common";
export default createFrontendPlugin({ metadata: pluginMetadata });
`;

  function singleFiles(extra: Record<string, string> = {}): Record<string, string> {
    return {
      "package.json": singleManifest,
      "src/common/plugin-metadata.ts": GOOD_METADATA,
      "src/common/rpc-contract.ts": GOOD_CONTRACT,
      "src/common/index.ts":
        'export * from "./plugin-metadata";\nexport * from "./rpc-contract";\n',
      "src/backend/index.ts": backendIndex,
      "src/frontend/index.tsx": frontendIndex,
      ...extra,
    };
  }

  it("audits the three parts of one package and passes a sound plugin", async () => {
    const dir = newFixture({ name: "single-good" });
    writeFiles({ dir, files: singleFiles() });
    const report = await runDoctor({ dir });
    expect(report.findings).toEqual([]);
    expect(report.packages.map((pkg) => [pkg.name, pkg.type, pkg.single])).toEqual([
      ["fixture-single", "common", true],
      ["fixture-single", "backend", true],
      ["fixture-single", "frontend", true],
    ]);
    expect(formatReport({ report })).toContain(
      "Checked 1 package(s): fixture-single (plugin: common, backend, frontend)",
    );
  });

  it("flags a missing or excluding engines and a shared singleton the host cannot satisfy", async () => {
    const dir = newFixture({ name: "single-compat" });
    const manifestJson = JSON.parse(singleManifest) as Record<string, unknown>;
    writeFiles({
      dir,
      files: singleFiles({
        "package.json": JSON.stringify({
          ...manifestJson,
          checkstack: { type: "plugin", engines: "^99.0.0", apiVersion: 1 },
          dependencies: { react: "^18.0.0" },
        }),
        "vite.config.ts": "export default {};\n",
      }),
    });
    const report = await runDoctor({ dir });
    const byCheck = (check: string) =>
      report.findings.filter((finding) => finding.check === check);
    expect(byCheck("compatibility")).toHaveLength(1);
    expect(byCheck("compatibility")[0]?.message).toContain("^99.0.0");
    expect(byCheck("shared-deps").map((finding) => finding.message).join("\n")).toContain(
      "dependencies.react",
    );
    expect(byCheck("shared-deps").map((finding) => finding.message).join("\n")).toContain(
      "defineFederationRemote",
    );
    expect(formatReport({ report })).toContain("[compatibility]");
  });

  it("reports a third-party package that declares no engines", async () => {
    const dir = newFixture({ name: "single-no-engines" });
    const manifestJson = JSON.parse(singleManifest) as Record<string, unknown>;
    writeFiles({
      dir,
      files: singleFiles({
        "package.json": JSON.stringify({
          ...manifestJson,
          checkstack: { type: "plugin", apiVersion: 1 },
        }),
      }),
    });
    const report = await runDoctor({ dir });
    expect(
      report.findings.filter((finding) => finding.check === "compatibility"),
    ).toHaveLength(1);
  });

  it("reports a layering violation across parts", async () => {
    const dir = newFixture({ name: "single-layering" });
    writeFiles({
      dir,
      files: singleFiles({
        "src/frontend/api.ts": 'import { x } from "../backend";\nexport { x };\n',
      }),
    });
    const report = await runDoctor({ dir });
    expect(report.findings.map((f) => f.check)).toContain("layering");
    expect(formatReport({ report })).toContain("[layering]");
  });

  it("reports a missing entry point once, against the package", async () => {
    const dir = newFixture({ name: "single-missing" });
    const files = singleFiles();
    delete files["src/frontend/index.tsx"];
    writeFiles({ dir, files });
    const report = await runDoctor({ dir });
    const manifestFindings = report.findings.filter((f) => f.check === "manifest");
    expect(
      manifestFindings.filter((f) => f.message.includes("frontend entry point")),
    ).toHaveLength(1);
  });
});

describe("doctor", () => {
  it("passes a plugin whose contract, metadata and manifest are sound", async () => {
    const dir = newFixture({ name: "good" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({ name: "fixture-common", type: "common" }),
        ...commonFiles(),
      },
    });
    const report = await runDoctor({ dir });
    expect(report.findings).toEqual([]);
    expect(report.packages.map((pkg) => pkg.name)).toEqual(["fixture-common"]);
  });

  it("reports every contract finding at once, naming the check", async () => {
    const dir = newFixture({ name: "contract" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({ name: "fixture-common", type: "common" }),
        ...commonFiles({
          contract: `
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

export const fixtureContract = {
  // An empty AI description, an empty docs summary and an unbounded string input.
  listThings: proc({
    userType: "user",
    access: [],
    docs: { summary: "" },
    ai: { label: "List things", effect: "read", description: "" },
  } as never)
    .input(z.object({ query: z.string() }))
    .output(z.array(z.string())),
};
export const FixtureApi = createClientDefinition({ plugin: pluginMetadata, contract: fixtureContract });
`,
        }),
      },
    });
    const report = await runDoctor({ dir });
    const checks = new Set(report.findings.map((finding) => finding.check));
    expect(checks).toContain("ai-exposure");
    expect(checks).toContain("api-docs");
    expect(checks).toContain("input-bounds");
    expect(formatReport({ report })).toContain("[ai-exposure]");
  });

  it("flags a package.json plugin id that disagrees with the code", async () => {
    const dir = newFixture({ name: "id-mismatch" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({
          name: "fixture-common",
          type: "common",
          extra: { pluginId: "other-id" },
        }),
        ...commonFiles(),
      },
    });
    const report = await runDoctor({ dir });
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({ check: "plugin-id" });
    expect(report.findings[0]!.message).toContain('"other-id"');
    expect(report.findings[0]!.message).toContain('"fixture"');
  });

  it("accepts a package.json plugin id that matches the code", async () => {
    const dir = newFixture({ name: "id-match" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({
          name: "fixture-common",
          type: "common",
          extra: { pluginId: "fixture" },
        }),
        ...commonFiles(),
      },
    });
    expect((await runDoctor({ dir })).findings).toEqual([]);
  });

  it("requires a display title on the plugin metadata", async () => {
    const dir = newFixture({ name: "no-title" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({ name: "fixture-common", type: "common" }),
        ...commonFiles({
          metadata: `
import { definePluginMetadata } from "@checkstack/common";
export const pluginMetadata = definePluginMetadata({ pluginId: "fixture" });
`,
        }),
      },
    });
    const report = await runDoctor({ dir });
    expect(report.findings.map((finding) => finding.check)).toEqual(["metadata"]);
  });

  it("reports an invalid manifest and a missing entry point", async () => {
    const dir = newFixture({ name: "bad-manifest" });
    writeFiles({
      dir,
      files: {
        "package.json": JSON.stringify({
          name: "fixture-common",
          version: "0.0.1",
          checkstack: { type: "common", engines: HOST_ENGINES, apiVersion: 1 },
        }),
      },
    });
    const report = await runDoctor({ dir });
    const messages = report.findings.map((finding) => finding.message).join("\n");
    expect(messages).toContain("description");
    expect(messages).toContain("author");
    expect(messages).toContain("license");
    expect(report.findings.every((finding) => finding.check === "manifest" || finding.check === "import" || finding.check === "plugin-id" || finding.check === "metadata")).toBe(true);
  });

  it("flags a route label that is not sentence case and a route without a gate target", async () => {
    const dir = newFixture({ name: "frontend" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({ name: "fixture-frontend", type: "frontend", dependencies: SHARED }),
        "src/index.tsx": `
import { createRoutes, definePluginMetadata, IaNodes } from "@checkstack/common";
import { createFrontendPlugin } from "@checkstack/frontend-api";

const pluginMetadata = definePluginMetadata({ pluginId: "fixture", title: "Fixture" });
const routes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: { parent: IaNodes.explore, label: "Bad Label Here", icon: "Boxes" },
    },
  },
});
export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    { route: routes.routes.home, element: null as never, gate: { signedIn: true } },
  ],
});
`,
      },
    });
    const report = await runDoctor({ dir });
    expect(report.findings.map((finding) => finding.check)).toEqual([
      "ia-placement",
    ]);
    expect(report.findings[0]!.message).toContain("not-sentence-case");
  });

  it("flags a backend registration whose config schema is undescribed and unbounded", async () => {
    const dir = newFixture({ name: "backend" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({ name: "fixture-backend", type: "backend" }),
        "src/index.ts": `
import { createBackendPlugin } from "@checkstack/backend-api";
import { definePluginMetadata } from "@checkstack/common";
import { z } from "zod";

export default createBackendPlugin({
  metadata: definePluginMetadata({ pluginId: "fixture", title: "Fixture" }),
  register(env) {
    env.registerInit({
      deps: { strategies: "strategies" as never },
      init: async ({ strategies }) => {
        (strategies as never as { register: (def: unknown) => void }).register({
          id: "fixture-strategy",
          config: { version: 1, schema: z.object({ host: z.string() }) },
        });
      },
    });
  },
});
`,
      },
    });
    const report = await runDoctor({ dir });
    const bounds = report.findings.filter((finding) => finding.check === "config-bounds");
    expect(bounds.map((finding) => finding.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("host: missing .describe()"),
        expect.stringContaining("host: string without .max()"),
      ]),
    );
  });

  it("audits every plugin package of a workspace root", async () => {
    const root = newFixture({ name: "workspace" });
    writeFiles({
      dir: root,
      files: {
        "package.json": JSON.stringify({ name: "ws", private: true, workspaces: ["packages/*"] }),
        "packages/fixture-common/package.json": manifest({ name: "fixture-common", type: "common" }),
        ...Object.fromEntries(
          Object.entries(commonFiles()).map(([file, content]) => [
            `packages/fixture-common/${file}`,
            content,
          ]),
        ),
      },
    });
    const report = await runDoctor({ dir: root });
    expect(report.packages.map((pkg) => pkg.name)).toEqual(["fixture-common"]);
    expect(report.findings).toEqual([]);
  });

  it("fails clearly outside a plugin directory", async () => {
    const dir = newFixture({ name: "not-a-plugin" });
    writeFiles({ dir, files: { "package.json": JSON.stringify({ name: "x" }) } });
    await expect(runDoctor({ dir })).rejects.toThrow(/no `checkstack` block/);
    const empty = newFixture({ name: "empty" });
    await expect(runDoctor({ dir: empty })).rejects.toThrow(/No package.json/);
  });

  it("names the plugin-pack bundle sibling that is missing from the workspace", async () => {
    const root = newFixture({ name: "bundle" });
    writeFiles({
      dir: root,
      files: {
        "package.json": JSON.stringify({ name: "ws", private: true, workspaces: ["packages/*"] }),
        "packages/fixture-backend/package.json": manifest({
          name: "fixture-backend",
          type: "backend",
          extra: { bundle: ["fixture-common"] },
        }),
        "packages/fixture-backend/src/index.ts": `
import { createBackendPlugin } from "@checkstack/backend-api";
import { definePluginMetadata } from "@checkstack/common";
export default createBackendPlugin({
  metadata: definePluginMetadata({ pluginId: "fixture", title: "Fixture" }),
  register() {},
});
`,
      },
    });
    const report = await runDoctor({ dir: path.join(root, "packages", "fixture-backend") });
    expect(
      report.findings.some(
        (finding) =>
          finding.check === "manifest" &&
          finding.message.includes("fixture-common"),
      ),
    ).toBe(true);
  });

  describe("dependency direction", () => {
    const BACKEND_SOURCE = `
import { createBackendPlugin } from "@checkstack/backend-api";
import { definePluginMetadata } from "@checkstack/common";
export default createBackendPlugin({
  metadata: definePluginMetadata({ pluginId: "fixture", title: "Fixture" }),
  register() {},
});
`;
    const CONTRACT_SOURCE = `export const fixtureContractMarker = "contract";\n`;

    function workspace({
      name,
      backendDependencies,
      contractDependencies,
    }: {
      name: string;
      backendDependencies: Record<string, string>;
      contractDependencies: Record<string, string>;
    }): string {
      const root = newFixture({ name });
      writeFiles({
        dir: root,
        files: {
          "package.json": JSON.stringify({ name: "ws", private: true, workspaces: ["packages/*"] }),
          "packages/fixture-backend/package.json": manifest({
            name: "@acme/fixture-backend",
            type: "backend",
            extra: { bundle: ["@acme/fixture-backend-api"] },
            dependencies: backendDependencies,
          }),
          "packages/fixture-backend/src/index.ts": BACKEND_SOURCE,
          "packages/fixture-backend-api/package.json": manifest({
            name: "@acme/fixture-backend-api",
            type: "backend-api",
            dependencies: contractDependencies,
          }),
          "packages/fixture-backend-api/src/index.ts": CONTRACT_SOURCE,
        },
      });
      return root;
    }

    it("passes a plugin whose backend depends on platform backends and contract packages", async () => {
      const root = workspace({
        name: "deps-clean",
        backendDependencies: {
          "@acme/fixture-backend-api": "workspace:*",
          "@checkstack/backend-api": "^1.0.0",
          "@checkstack/auth-backend": "^1.0.0",
          "@checkstack/catalog-backend-api": "^1.0.0",
          "@checkstack/catalog-common": "^1.0.0",
        },
        contractDependencies: { "@checkstack/backend-api": "^1.0.0" },
      });
      const report = await runDoctor({ dir: root });
      expect(report.packages.map((pkg) => pkg.type).toSorted()).toEqual([
        "backend",
        "backend-api",
      ]);
      expect(
        report.findings.filter((finding) => finding.check === "dependency-direction"),
      ).toEqual([]);
    });

    it("fails a backend-api package that depends on a backend", async () => {
      const root = workspace({
        name: "deps-contract",
        backendDependencies: { "@acme/fixture-backend-api": "workspace:*" },
        contractDependencies: { "@acme/fixture-backend": "workspace:*" },
      });
      const report = await runDoctor({ dir: root });
      const findings = report.findings.filter(
        (finding) => finding.check === "dependency-direction",
      );
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ package: "@acme/fixture-backend-api" });
      expect(findings[0]!.message).toContain("implementation-free");
    });

    it("fails a backend that depends on a core domain plugin's backend", async () => {
      const root = workspace({
        name: "deps-domain",
        backendDependencies: {
          "@acme/fixture-backend-api": "workspace:*",
          "@checkstack/healthcheck-backend": "^1.0.0",
        },
        contractDependencies: {},
      });
      const report = await runDoctor({ dir: root });
      const findings = report.findings.filter(
        (finding) => finding.check === "dependency-direction",
      );
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ package: "@acme/fixture-backend" });
      expect(findings[0]!.message).toContain("healthcheck-backend-api");
    });
  });
});

describe("doctor: what only an installed instance would show", () => {
  const SCHEMA = `
import { pgTable, text } from "drizzle-orm/pg-core";
export const items = pgTable("items", { id: text("id").primaryKey() });
`;
  const plugin = ({ registersResource }: { registersResource: boolean }) => `
import { coreServices, createBackendPlugin, implementContract } from "@checkstack/backend-api";
import { definePluginMetadata, defineResource, proc } from "@checkstack/common";
import { z } from "zod";
export const pluginMetadata = definePluginMetadata({ pluginId: "fixture", title: "Fixture" });
const item = defineResource({
  plugin: pluginMetadata,
  id: "item",
  label: "Item",
  labelPlural: "Items",
  levels: { read: { description: "See." }, manage: { description: "Edit." } },
});
const contract = {
  updateItem: proc({
    operationType: "mutation", userType: "user", access: [item.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
    ai: { exclude: "Test." },
  }).input(z.object({ id: z.string().max(36) })).output(z.object({ ok: z.boolean() })),
};
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    ${registersResource ? "env.registerResource({ resource: item });" : ""}
    env.registerInit({
      deps: { rpc: coreServices.rpc },
      init: async ({ rpc }) => {
        const os = implementContract(contract);
        rpc.registerRouter({
          contract,
          router: os.router({ updateItem: os.updateItem.handler(async () => ({ ok: true })) }),
        });
      },
    });
  },
});
`;
  const findingsOf = async ({
    registersResource,
    withMigration,
  }: {
    registersResource: boolean;
    withMigration: boolean;
  }) => {
    const dir = newFixture({ name: "boot" });
    writeFiles({
      dir,
      files: {
        "package.json": manifest({ name: "fixture-backend", type: "backend" }),
        "src/index.ts": plugin({ registersResource }),
        "src/schema.ts": SCHEMA,
      },
    });
    if (withMigration) {
      const kit = await loadDrizzleKit({ dir: import.meta.dir });
      const snapshot = kit.generateDrizzleJson(await import(path.join(dir, "src/schema.ts")));
      writeFiles({
        dir,
        files: {
          "drizzle/0000_init.sql": 'CREATE TABLE "items" ("id" text PRIMARY KEY NOT NULL);',
          "drizzle/meta/0000_snapshot.json": JSON.stringify(snapshot),
          "drizzle/meta/_journal.json": JSON.stringify({
            version: "7",
            dialect: "postgresql",
            entries: [{ idx: 0, version: "7", when: 1, tag: "0000_init", breakpoints: true }],
          }),
        },
      });
    }
    const report = await runDoctor({ dir });
    return report.findings.filter(({ check }) => check === "contract" || check === "migrations");
  };

  it("asks to register a team-scoped resource and to generate the missing migration", async () => {
    const findings = await findingsOf({ registersResource: false, withMigration: false });
    expect(findings.map(({ check }) => check).toSorted()).toEqual(["contract", "migrations"]);
    const text = findings.map(({ message }) => message).join("\n");
    expect(text).toContain("team-scopes 'fixture.item'");
    expect(text).toContain("[CSP410]");
    expect(text).toContain("(table items). Run `bun run generate`");
  });

  it("is silent once both are there", async () => {
    expect(await findingsOf({ registersResource: true, withMigration: true })).toEqual([]);
  });
});
