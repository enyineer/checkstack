import { describe, it, expect, afterEach } from "bun:test";
import { foreignResourceType, type ProcedureMetadata } from "@checkstack/common";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  writeContributeRow,
  scaffoldPlugin,
  scaffoldPluginSet,
  scaffoldSinglePackage,
  refreshMonorepoReferences,
  resolveTargetDir,
  type ScaffoldIo,
} from "./scaffold-plugin";
import type { VersionResolver } from "./rewrite-workspace-versions";
import type { copyTemplate } from "../utils/template";

const OWNERSHIP = { author: "Ada", license: "MIT" };

const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-engine-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A monorepo root whose release is `version` (what a scaffold derives `engines` from). */
function makeMonorepo({ version = "1.4.2" }: { version?: string } = {}): string {
  const root = makeTmpDir();
  fs.mkdirSync(path.join(root, "core", "release"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "core", "release", "package.json"),
    JSON.stringify({ name: "@checkstack/release", version }),
  );
  return root;
}

const constantResolver =
  (version: string): VersionResolver =>
  () =>
    Promise.resolve(version);

/** Records the copyTemplate args and writes nothing real. */
function recordingCopyTemplate(): {
  spy: typeof copyTemplate;
  calls: { templateDir: string; targetDir: string; only?: string }[];
} {
  const calls: { templateDir: string; targetDir: string; only?: string }[] = [];
  const spy: typeof copyTemplate = ({ templateDir, targetDir, only }) => {
    calls.push({ templateDir, targetDir, ...(only ? { only } : {}) });
    return [];
  };
  return { spy, calls };
}

describe("resolveTargetDir", () => {
  it("uses <rootDir>/<location>/<name> in monorepo mode", () => {
    expect(
      resolveTargetDir({
        mode: { kind: "monorepo", rootDir: "/repo", location: "plugins" },
        pluginName: "widget-backend",
      }),
    ).toBe(path.join("/repo", "plugins", "widget-backend"));
  });

  it("uses <targetDir>/<name> in standalone mode", () => {
    expect(
      resolveTargetDir({
        mode: { kind: "standalone", targetDir: "/out", ownership: OWNERSHIP },
        pluginName: "widget-backend",
      }),
    ).toBe(path.join("/out", "widget-backend"));
  });
});

describe("scaffoldPlugin — mode parameterization", () => {
  it("renders the matching template dir into the monorepo target", async () => {
    const { spy, calls } = recordingCopyTemplate();
    const io: Partial<ScaffoldIo> = { copyTemplate: spy };
    const repo = makeMonorepo();

    const result = await scaffoldPlugin({
      mode: { kind: "monorepo", rootDir: repo, location: "core" },
      baseName: "widget",
      description: "Widget plugin",
      pluginType: "backend",
      io,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].templateDir).toEndWith(path.join("templates", "backend"));
    expect(calls[0].targetDir).toBe(
      path.join(repo, "core", "widget-backend"),
    );
    expect(result.templateData.hostEngines).toBe("^1.0.0");
    expect(result.templateData.pluginName).toBe("widget-backend");
    expect(result.templateData.pluginId).toBe("widget-backend");
  });

  it("does not rewrite versions in monorepo mode", async () => {
    const targetRoot = makeMonorepo();
    // Real render so a package.json with workspace:* lands on disk.
    await scaffoldPlugin({
      mode: { kind: "monorepo", rootDir: targetRoot, location: "core" },
      baseName: "widget",
      description: "Widget plugin",
      pluginType: "common",
    });
    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(targetRoot, "core", "widget-common", "package.json"),
        "utf8",
      ),
    ) as { dependencies?: Record<string, string> };
    const ranges = Object.values(pkg.dependencies ?? {});
    expect(ranges.some((r) => r.startsWith("workspace:"))).toBe(true);
  });

  it("throws in standalone mode when no resolveVersion is supplied", async () => {
    const { spy } = recordingCopyTemplate();
    await expect(
      scaffoldPlugin({
        mode: { kind: "standalone", targetDir: makeTmpDir(), ownership: OWNERSHIP },
        baseName: "widget",
        description: "Widget plugin",
        pluginType: "backend",
        io: { copyTemplate: spy },
      }),
    ).rejects.toThrow(/standalone mode requires a `resolveVersion`/);
  });

  it("rewrites every workspace range to a concrete version in standalone mode", async () => {
    const out = makeTmpDir();
    await scaffoldPlugin({
      mode: { kind: "standalone", targetDir: out, ownership: OWNERSHIP },
      baseName: "widget",
      description: "Widget plugin",
      pluginType: "backend",
      resolveVersion: constantResolver("^1.2.3"),
    });

    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(out, "widget-backend", "package.json"),
        "utf8",
      ),
    ) as Record<string, Record<string, string> | undefined>;

    const allRanges = [
      ...Object.values(pkg.dependencies ?? {}),
      ...Object.values(pkg.devDependencies ?? {}),
      ...Object.values(pkg.peerDependencies ?? {}),
    ];
    expect(allRanges.some((r) => r.startsWith("workspace:"))).toBe(false);
    // Every @checkstack/* dep is now the concrete resolved version.
    expect(pkg.dependencies?.["@checkstack/backend-api"]).toBe("^1.2.3");
    expect(pkg.devDependencies?.["@checkstack/scripts"]).toBe("^1.2.3");
  });

  it("reports the rewrite through the io.log seam in standalone mode", async () => {
    const out = makeTmpDir();
    const logs: string[] = [];
    await scaffoldPlugin({
      mode: { kind: "standalone", targetDir: out, ownership: OWNERSHIP },
      baseName: "widget",
      description: "Widget plugin",
      pluginType: "backend",
      resolveVersion: constantResolver("^1.2.3"),
      io: { log: (m) => logs.push(m) },
    });
    expect(logs.some((m) => m.includes("Resolved workspace versions"))).toBe(
      true,
    );
  });

  it("fails loudly if a workspace dep cannot be resolved in standalone mode", async () => {
    const out = makeTmpDir();
    const failing: VersionResolver = ({ packageName }) =>
      Promise.resolve(packageName === "@checkstack/sdk" ? "^1.0.0" : undefined);
    await expect(
      scaffoldPlugin({
        mode: { kind: "standalone", targetDir: out, ownership: OWNERSHIP },
        baseName: "widget",
        description: "Widget plugin",
        pluginType: "backend",
        resolveVersion: failing,
      }),
    ).rejects.toThrow(/must not emit 'workspace:\*'/);
  });
});

describe("refreshMonorepoReferences — gated by mode", () => {
  it("invokes the refresh in monorepo mode", () => {
    let called = 0;
    const status = refreshMonorepoReferences({
      mode: { kind: "monorepo", rootDir: "/repo", location: "core" },
      io: {
        refreshReferences: () => {
          called += 1;
          return 0;
        },
      },
    });
    expect(called).toBe(1);
    expect(status).toBe(0);
  });

  it("is a no-op in standalone mode", () => {
    let called = 0;
    const status = refreshMonorepoReferences({
      mode: { kind: "standalone", targetDir: "/out", ownership: OWNERSHIP },
      io: {
        refreshReferences: () => {
          called += 1;
          return 0;
        },
      },
    });
    expect(called).toBe(0);
    expect(status).toBe(0);
  });
});

describe("scaffoldSinglePackage", () => {
  it("renders the package files plus the three part templates under src/<part>", async () => {
    const { spy, calls } = recordingCopyTemplate();
    const root = makeMonorepo();
    const result = await scaffoldSinglePackage({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: "widget",
      description: "Widget plugin",
      io: { copyTemplate: spy },
    });

    const target = path.join(root, "plugins", "widget");
    expect(result.targetDir).toBe(target);
    expect(
      calls.map((call) => [
        path.relative(path.join(import.meta.dir, "..", "templates"), call.templateDir),
        path.relative(target, call.targetDir),
      ]),
    ).toEqual([
      ["plugin", ""],
      [path.join("common", "src"), path.join("src", "common")],
      [path.join("backend", "src"), path.join("src", "backend")],
      [path.join("backend", "drizzle"), "drizzle"],
      [path.join("frontend", "src"), path.join("src", "frontend")],
      // The frontend part's bunfig (rendered on its own, see `only`).
      ["", path.join("src", "frontend")],
    ]);
    expect(calls.at(-1)?.only).toBe(path.join("frontend", "bunfig.toml.hbs"));
    expect(result.templateData.layout).toBe("single");
    expect(result.templateData.pluginName).toBe("widget");
  });

  it("monorepo mode keeps workspace:* ranges; standalone mode requires a resolver", async () => {
    const root = makeMonorepo();
    const { targetDir } = await scaffoldSinglePackage({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: "widget",
      description: "Widget plugin",
      io: { log: () => {}, warn: () => {} },
    });
    const pkg = JSON.parse(
      fs.readFileSync(path.join(targetDir, "package.json"), "utf8"),
    ) as { name: string; dependencies: Record<string, string> };
    expect(pkg.name).toBe("@checkstack/widget");
    expect(pkg.dependencies["@checkstack/common"]).toBe("workspace:*");

    await expect(
      scaffoldSinglePackage({
        mode: { kind: "standalone", targetDir: makeTmpDir(), ownership: OWNERSHIP },
        baseName: "widget",
        description: "Widget plugin",
        io: { log: () => {}, warn: () => {} },
      }),
    ).rejects.toThrow("resolveVersion");
  });
});

describe("the team-scoping comment of a scaffolded contract", () => {
  it("names a `deletes` that the contract type accepts, and the doctor", () => {
    const template = fs.readFileSync(
      path.resolve(import.meta.dirname, "../templates/common/src/rpc-contract.ts.hbs"),
      "utf8",
    );
    const declared = /plus `deletes: \{ (\w+): \S+, (\w+): "id" \}`/.exec(template);
    // The literal is held to the type, so a renamed field fails to compile here.
    const deletes = {
      resourceType: foreignResourceType({ qualified: "acme.item" }),
      idParam: "id",
    } satisfies NonNullable<ProcedureMetadata["deletes"]>;
    expect(declared?.slice(1)).toEqual(Object.keys(deletes));
    expect(template).toContain("`bun run doctor` reports the procedure");
  });
});

describe("host engines in a scaffolded package.json", () => {
  const engines = (file: string): string | undefined =>
    (JSON.parse(fs.readFileSync(file, "utf8")) as {
      checkstack: { engines?: string };
    }).checkstack.engines;

  it("derives ^<major>.0.0 from the checkout's release for another vendor's package in a monorepo", async () => {
    const root = makeMonorepo({ version: "2.7.1" });
    const { targetDir } = await scaffoldPlugin({
      mode: { kind: "monorepo", rootDir: root, location: "plugins", ownership: OWNERSHIP },
      baseName: "widget",
      description: "Widget plugin",
      pluginType: "backend",
      io: { log: () => {}, warn: () => {} },
    });
    expect(engines(path.join(targetDir, "package.json"))).toBe("^2.0.0");
  });

  it("derives it from the registry's SDK (the stamped release) standalone", async () => {
    const asked: string[] = [];
    const resolveVersion: VersionResolver = ({ packageName }) => {
      asked.push(packageName);
      return Promise.resolve(packageName === "@checkstack/sdk" ? "^3.1.0" : "^0.5.0");
    };
    const { targetDir } = await scaffoldSinglePackage({
      mode: { kind: "standalone", targetDir: makeTmpDir(), ownership: OWNERSHIP },
      baseName: "widget",
      description: "Widget plugin",
      resolveVersion,
      io: { log: () => {}, warn: () => {} },
    });
    expect(asked).toContain("@checkstack/sdk");
    expect(engines(path.join(targetDir, "package.json"))).toBe("^3.0.0");
  });

  it("refuses to scaffold when the host version cannot be determined", async () => {
    await expect(
      scaffoldSinglePackage({
        mode: { kind: "standalone", targetDir: makeTmpDir(), ownership: OWNERSHIP },
        baseName: "widget",
        description: "Widget plugin",
        resolveVersion: () => Promise.resolve(undefined),
        io: { log: () => {}, warn: () => {} },
      }),
    ).rejects.toThrow(/host version/);
  });
});

describe("scaffoldPluginSet - the backend-api contract package", () => {
  const readPkg = (file: string) =>
    JSON.parse(fs.readFileSync(file, "utf8")) as {
      checkstack: { type: string; bundle?: string[] };
      dependencies: Record<string, string>;
    };

  it("renders the contract before the backend and wires the backend to it", async () => {
    const root = makeMonorepo();
    const result = await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: "widget",
      description: "Widget plugin",
      types: ["frontend", "backend", "backend-api", "common"],
      io: { log: () => {}, warn: () => {} },
    });
    expect(result.packageNames).toEqual([
      "@checkstack/widget-common",
      "@checkstack/widget-backend-api",
      "@checkstack/widget-backend",
      "@checkstack/widget-frontend",
    ]);

    const contract = readPkg(
      path.join(root, "plugins", "widget-backend-api", "package.json"),
    );
    expect(contract.checkstack.type).toBe("backend-api");
    expect(Object.keys(contract.dependencies).toSorted()).toEqual([
      "@checkstack/backend-api",
      "@checkstack/common",
      "@checkstack/widget-common",
      "zod",
    ]);
    const contractSource = fs.readFileSync(
      path.join(root, "plugins", "widget-backend-api", "src", "index.ts"),
      "utf8",
    );
    expect(contractSource).toContain("createExtensionPoint");
    expect(contractSource).toContain("defineHook");
    expect(contractSource).toContain("export interface WidgetContributor");

    const backend = readPkg(
      path.join(root, "plugins", "widget-backend", "package.json"),
    );
    expect(backend.dependencies["@checkstack/widget-backend-api"]).toBe("workspace:*");
    expect(backend.checkstack.bundle).toEqual([
      "@checkstack/widget-common",
      "@checkstack/widget-backend-api",
      "@checkstack/widget-frontend",
    ]);
    const backendSource = fs.readFileSync(
      path.join(root, "plugins", "widget-backend", "src", "index.ts"),
      "utf8",
    );
    expect(backendSource).toContain('from "@checkstack/widget-backend-api"');
    expect(backendSource).toContain("ref: widgetExtensionPoint");
  });

  it("leaves the backend without a contract import when no contract package exists", async () => {
    const root = makeMonorepo();
    await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: "widget",
      description: "Widget plugin",
      types: ["common", "backend"],
      io: { log: () => {}, warn: () => {} },
    });
    const backend = readPkg(
      path.join(root, "plugins", "widget-backend", "package.json"),
    );
    expect(backend.dependencies["@checkstack/widget-backend-api"]).toBeUndefined();
    expect(backend.checkstack.bundle).toEqual(["@checkstack/widget-common"]);
    const source = fs.readFileSync(
      path.join(root, "plugins", "widget-backend", "src", "index.ts"),
      "utf8",
    );
    expect(source).not.toContain("widget-backend-api");
  });

  it("picks up an existing contract sibling when only the backend is scaffolded", async () => {
    const root = makeMonorepo();
    await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: "widget",
      description: "Widget plugin",
      types: ["common", "backend-api"],
      io: { log: () => {}, warn: () => {} },
    });
    await scaffoldPluginSet({
      mode: { kind: "monorepo", rootDir: root, location: "plugins" },
      baseName: "widget",
      description: "Widget plugin",
      types: ["backend"],
      io: { log: () => {}, warn: () => {} },
    });
    const backend = readPkg(
      path.join(root, "plugins", "widget-backend", "package.json"),
    );
    expect(backend.dependencies["@checkstack/widget-backend-api"]).toBe("workspace:*");
  });
});

describe("writeContributeRow", () => {
  const PAGE = "docs/src/content/docs/developer-guide/reference/how-to-contribute.md";
  const page = [
    "## Platform services",
    "",
    "| Contribute | Extension point or slot | Side | Import from | Guide |",
    "| --- | --- | --- | --- | --- |",
    "| A cache backend | `cache.backend` | backend | x | y |",
    "",
    "## Your own pages, settings and data",
    "",
  ].join("\n");

  it("adds the new extension point to the end of the table, once", () => {
    const root = makeMonorepo();
    const file = path.join(root, PAGE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, page);
    for (let round = 0; round < 2; round++) {
      expect(writeContributeRow({ rootDir: root, baseName: "my-gadget" })).toBe(file);
    }
    const lines = fs.readFileSync(file, "utf8").split("\n");
    expect(lines).toHaveLength(page.split("\n").length + 1);
    // What `scripts/how-to-contribute.test.ts` compares with the catalog.
    expect(lines[5]).toContain("`my-gadget.contributor` (`myGadgetExtensionPoint`)");
    expect(lines[5]).toContain("`@checkstack/my-gadget-backend-api`");
    expect(lines[5]).toContain("/reference/extension-catalog/my-gadget-backend-api/)");
  });

  it("does nothing in a repository without the page", () => {
    expect(writeContributeRow({ rootDir: makeMonorepo(), baseName: "my-gadget" })).toBeUndefined();
  });
});
