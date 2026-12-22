import { describe, expect, it } from "bun:test";
import {
  auditManifest,
  auditPluginId,
  declaredEntryPoint,
  pluginIdsInModule,
  pluginTitlesInModule,
} from "./manifest";

const valid = {
  name: "@acme/widget-backend",
  version: "1.0.0",
  description: "Widgets",
  author: "ACME",
  license: "MIT",
  main: "src/index.ts",
  checkstack: { type: "backend" },
};

describe("auditManifest", () => {
  it("accepts a valid manifest whose entry points exist", () => {
    expect(auditManifest({ pkg: valid, fileExists: () => true })).toEqual([]);
  });

  it("reports every missing manifest field with its path", () => {
    const findings = auditManifest({
      pkg: { name: "x", version: "1.0.0", checkstack: { type: "backend" } },
      fileExists: () => true,
    });
    const messages = findings.map((finding) => finding.message).join("\n");
    expect(messages).toContain("description");
    expect(messages).toContain("author");
    expect(messages).toContain("license");
    expect(findings.every((finding) => finding.check === "manifest")).toBe(true);
  });

  it("rejects an unknown package type", () => {
    const findings = auditManifest({
      pkg: { ...valid, checkstack: { type: "widget" } },
      fileExists: () => true,
    });
    expect(findings.map((finding) => finding.message).join()).toContain(
      "checkstack.type",
    );
  });

  it("flags a missing entry point and a missing module the host loads", () => {
    const messages = auditManifest({
      pkg: valid,
      fileExists: () => false,
    }).map((finding) => finding.message);
    expect(messages.some((m) => m.includes("`src/index.ts` does not exist"))).toBe(true);
    expect(messages.some((m) => m.includes("needs `src/index.ts`"))).toBe(true);
  });

  it("expects src/index.tsx for a frontend plugin", () => {
    const messages = auditManifest({
      pkg: { ...valid, main: "src/index.tsx", checkstack: { type: "frontend" } },
      fileExists: (file) => file === "src/index.tsx",
    });
    expect(messages).toEqual([]);
  });

  it("flags a bundle sibling that is not in the workspace", () => {
    const findings = auditManifest({
      pkg: { ...valid, checkstack: { type: "backend", bundle: ["@acme/widget-common"] } },
      fileExists: () => true,
      knownPackages: new Set(["@acme/widget-backend"]),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]!.message).toContain("@acme/widget-common");
  });
});

describe("declaredEntryPoint", () => {
  it.each([
    [{ exports: { ".": { import: "./src/index.ts" } } }, "./src/index.ts"],
    [{ exports: { ".": "./src/a.ts" } }, "./src/a.ts"],
    [{ main: "src/main.ts" }, "src/main.ts"],
    [{}, undefined],
  ])("%j", (pkg, expected) => {
    expect(declaredEntryPoint({ pkg })).toBe(expected);
  });
});

describe("auditPluginId", () => {
  it("accepts an absent manifest id and a matching one", () => {
    expect(auditPluginId({ packageName: "@acme/widget", declaredId: undefined, codeIds: ["widget"] })).toEqual([]);
    expect(auditPluginId({ packageName: "@acme/widget", declaredId: "widget", codeIds: ["widget"] })).toEqual([]);
  });

  it("fails a mismatch and says which side is the source of truth", () => {
    const [taken] = auditPluginId({
      packageName: "@acme/healthcheck",
      declaredId: undefined,
      codeIds: ["healthcheck"],
    });
    expect(taken?.message).toContain("belongs to a built-in plugin");
    const [finding] = auditPluginId({ packageName: "@acme/widget", declaredId: "old", codeIds: ["widget"] });
    expect(finding!.check).toBe("plugin-id");
    expect(finding!.message).toContain('"old"');
    expect(finding!.message).toContain('"widget"');
    expect(finding!.message).toContain("source of truth");
  });

  it("fails when the code declares no id, or two", () => {
    expect(auditPluginId({ packageName: "@acme/widget", declaredId: undefined, codeIds: [] })[0]!.message).toContain(
      "No plugin metadata",
    );
    expect(
      auditPluginId({ packageName: "@acme/widget", declaredId: undefined, codeIds: ["a", "b"] })[0]!.message,
    ).toContain("more than one");
  });
});

describe("plugin id discovery in a module", () => {
  it("finds metadata exports and plugin objects", () => {
    expect(
      pluginIdsInModule({
        module: {
          pluginMetadata: { pluginId: "widget", title: "Widget" },
          default: { metadata: { pluginId: "widget" }, register() {} },
          unrelated: { name: "x" },
          text: "str",
        },
      }),
    ).toEqual(["widget"]);
  });

  it("reads the display title of the metadata export", () => {
    expect(
      pluginTitlesInModule({
        module: { a: { pluginId: "a", title: "A" }, b: { pluginId: "b" } },
      }),
    ).toEqual(["A", undefined]);
  });
});

describe("auditManifest: single-package plugin", () => {
  const single = {
    name: "@acme/widget",
    version: "1.0.0",
    description: "Widgets",
    author: "ACME",
    license: "MIT",
    exports: {
      "./common": { import: "./src/common/index.ts" },
      "./backend": { import: "./src/backend/index.ts" },
      "./frontend": { import: "./src/frontend/index.tsx" },
    },
    files: ["src", "dist", "drizzle"],
    scripts: { build: "vite build" },
    checkstack: { type: "plugin" },
  };

  it("accepts a plugin with the three entry points, files and a build script", () => {
    expect(auditManifest({ pkg: single, fileExists: () => true })).toEqual([]);
  });

  it("flags every missing entry point file", () => {
    const messages = auditManifest({
      pkg: single,
      fileExists: (file) => file === "src/common/index.ts",
    }).map((finding) => finding.message);
    expect(messages.some((m) => m.includes("backend entry point"))).toBe(true);
    expect(messages.some((m) => m.includes("frontend entry point"))).toBe(true);
    expect(messages.some((m) => m.includes("common entry point"))).toBe(false);
  });

  it("requires files to ship src and dist, plus drizzle when migrations exist", () => {
    const withoutFiles = auditManifest({
      pkg: { ...single, files: ["src"] },
      fileExists: () => true,
    });
    expect(withoutFiles.map((f) => f.message).join()).toContain("dist, drizzle");
    const noMigrations = auditManifest({
      pkg: { ...single, files: ["src", "dist"] },
      fileExists: (file) => file !== "drizzle",
    });
    expect(noMigrations).toEqual([]);
  });

  it("requires a build script for the frontend remote", () => {
    const findings = auditManifest({
      pkg: { ...single, scripts: {} },
      fileExists: () => true,
    });
    expect(findings.map((f) => f.message).join()).toContain("`build` script");
  });

  it("rejects a plugin without the ./backend export or with a bundle", () => {
    const messages = auditManifest({
      pkg: {
        ...single,
        exports: { "./common": "./src/common/index.ts" },
        checkstack: { type: "plugin", bundle: ["@acme/other"] },
      },
      fileExists: () => true,
    })
      .map((finding) => finding.message)
      .join("\n");
    expect(messages).toContain("./backend");
    expect(messages).toContain("bundle");
  });
});
