import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import semver from "semver";
import { installPackageMetadataSchema } from "@checkstack/common";
import { HOST_SHARED_DEPENDENCIES, PLUGIN_API_VERSION } from "@checkstack/common/host";
import { getFamily, PLUGIN_FAMILIES } from "./families";
import { buildFamilyPackageJson, scaffoldFamily } from "./scaffold-family";
import { prepareTemplateData } from "../utils/template";
import type { VersionResolver } from "./rewrite-workspace-versions";

const OWNERSHIP = { author: "Ada", license: "MIT" };

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scaffold-family-"));
  tmpDirs.push(dir);
  return dir;
}

function makeMonorepo(): string {
  const root = makeTmpDir();
  fs.mkdirSync(path.join(root, "core", "release"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "core", "release", "package.json"),
    JSON.stringify({ name: "@checkstack/release", version: "1.4.2" }),
  );
  return root;
}

const NO_IO = { log: () => {}, warn: () => {} };

/** Resolves `@checkstack/sdk` (the host version) and every other package to `^1.4.2`, except local siblings. */
const resolver: VersionResolver = ({ packageName, workspaceRange }) =>
  Promise.resolve(packageName.startsWith("@acme/") ? workspaceRange : "^1.4.2");

function readPackage(file: string) {
  return JSON.parse(fs.readFileSync(file, "utf8")) as {
    name: string;
    checkstack: Record<string, unknown>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    scripts: Record<string, string>;
  };
}

describe("buildFamilyPackageJson", () => {
  const data = (baseName: string, type: string) =>
    prepareTemplateData({
      ownership: OWNERSHIP,
      baseName,
      pluginType: type,
      description: "Acme",
      packageScope: "acme",
      hostEngines: "^1.0.0",
      family: getFamily({ id: "status-widget" }),
    });

  it("declares the host's zod, the API generation, the plugin id and no family marker", () => {
    const family = getFamily({ id: "notification-channel" });
    const pkg = buildFamilyPackageJson({
      data: prepareTemplateData({
        ownership: OWNERSHIP,
        baseName: "notification-acme",
        pluginType: "backend",
        description: "Acme",
        packageScope: "acme",
        hostEngines: "^1.0.0",
        family,
      }),
      family,
      type: "backend",
    });
    expect(pkg.name).toBe("@acme/notification-acme-backend");
    expect(
      semver.intersects(pkg.dependencies.zod!, HOST_SHARED_DEPENDENCIES.zod!),
    ).toBe(true);
    expect(pkg.dependencies["@checkstack/notification-backend-api"]).toBe("workspace:*");
    expect(pkg.checkstack).toEqual({
      type: "backend",
      pluginId: "notification-acme",
      engines: "^1.0.0",
      apiVersion: PLUGIN_API_VERSION,
    });
    expect(JSON.stringify(pkg)).not.toContain("family");
  });

  it("bundles the siblings of a multi-package family and wires the common package into backend and frontend", () => {
    const family = getFamily({ id: "status-widget" });
    const backend = buildFamilyPackageJson({
      data: data("status-widget-acme", "backend"),
      family,
      type: "backend",
    });
    const frontend = buildFamilyPackageJson({
      data: data("status-widget-acme", "frontend"),
      family,
      type: "frontend",
    });
    expect(backend.checkstack.bundle).toEqual([
      "@acme/status-widget-acme-common",
      "@acme/status-widget-acme-frontend",
    ]);
    expect(backend.dependencies["@acme/status-widget-acme-common"]).toBe("workspace:*");
    expect(frontend.dependencies["@acme/status-widget-acme-common"]).toBe("workspace:*");
    expect(frontend.dependencies["@checkstack/status-page-common"]).toBe("workspace:*");
    expect(frontend.dependencies.react).toBeDefined();
    expect(frontend.scripts.build).toBe("checkstack-scripts plugin-build");
  });

  it("gives every package of every family the same runnable scripts", () => {
    for (const family of PLUGIN_FAMILIES) {
      for (const type of family.packageTypes) {
        const pkg = buildFamilyPackageJson({
          data: prepareTemplateData({
            ownership: OWNERSHIP,
            baseName: `${family.namePrefix}acme`,
            pluginType: type,
            description: "Acme",
            packageScope: "acme",
            hostEngines: "^1.0.0",
            family,
          }),
          family,
          type,
        });
        expect(pkg.scripts.test).toBe("bun test");
        expect(pkg.scripts.typecheck).toBe("tsgo -b");
        expect(pkg.scripts.pack).toBe("checkstack-scripts plugin-pack");
      }
    }
  });
});

describe("scaffoldFamily", () => {
  it("renders a backend-only family into the monorepo with workspace ranges", async () => {
    const rootDir = makeMonorepo();
    const result = await scaffoldFamily({
      mode: { kind: "monorepo", rootDir, location: "plugins" },
      family: getFamily({ id: "healthcheck-strategy" }),
      name: "ping",
      description: "Ping check",
      io: NO_IO,
    });
    expect(result.baseName).toBe("healthcheck-ping");
    expect(result.packageNames).toEqual(["@checkstack/healthcheck-ping-backend"]);
    const dir = path.join(rootDir, "plugins", "healthcheck-ping-backend");
    const pkg = readPackage(path.join(dir, "package.json"));
    expect(pkg.dependencies["@checkstack/backend-api"]).toBe("workspace:*");
    // It ships with the host, so it states no range.
    expect(pkg.checkstack.engines).toBeUndefined();
    for (const file of ["README.md", "tsconfig.json", "src/plugin-metadata.ts", "src/index.ts", "src/strategy.ts", "src/strategy.test.ts"]) {
      expect(fs.existsSync(path.join(dir, file))).toBe(true);
    }
    // The contributed id is the local name, under the plugin id.
    const strategy = fs.readFileSync(path.join(dir, "src/strategy.ts"), "utf8");
    expect(strategy).toContain('id = "ping";');
    expect(fs.readFileSync(path.join(dir, "src/plugin-metadata.ts"), "utf8")).toContain(
      'pluginId: "healthcheck-ping"',
    );
  });

  it("accepts the install-time validator for every family", async () => {
    const rootDir = makeMonorepo();
    for (const family of PLUGIN_FAMILIES) {
      const result = await scaffoldFamily({
        mode: { kind: "monorepo", rootDir, location: "plugins" },
        family,
        name: "acme",
        description: "Acme",
        packageScope: "acme",
        io: NO_IO,
      });
      for (const entry of result.results) {
        const parsed = installPackageMetadataSchema.safeParse(
          readPackage(path.join(entry.targetDir, "package.json")),
        );
        expect(parsed.success).toBe(true);
      }
    }
  });

  it("leaves no Handlebars syntax or escaped brace behind in any rendered file", async () => {
    const rootDir = makeMonorepo();
    for (const family of PLUGIN_FAMILIES) {
      const result = await scaffoldFamily({
        mode: { kind: "monorepo", rootDir, location: "plugins" },
        family,
        name: "acme",
        description: "Acme",
        io: NO_IO,
      });
      for (const file of result.createdFiles) {
        const text = fs.readFileSync(file, "utf8");
        // A rendered file never keeps a Handlebars helper or a stray `\{{`.
        expect(text).not.toMatch(/\{\{#|\{\{\/|\{\{> /);
        expect(text).not.toContain("\\{{");
        expect(text).not.toContain("[object Object]");
      }
    }
  });

  it("rewrites every workspace range in standalone mode but keeps the local siblings", async () => {
    const out = makeTmpDir();
    const result = await scaffoldFamily({
      mode: { kind: "standalone", targetDir: out, ownership: OWNERSHIP },
      family: getFamily({ id: "dashboard-widget" }),
      name: "acme",
      description: "Acme",
      packageScope: "acme",
      resolveVersion: resolver,
      io: NO_IO,
    });
    expect(result.packageNames).toEqual([
      "@acme/dashboard-widget-acme-common",
      "@acme/dashboard-widget-acme-backend",
      "@acme/dashboard-widget-acme-frontend",
    ]);
    const backend = readPackage(
      path.join(out, "dashboard-widget-acme-backend", "package.json"),
    );
    expect(backend.dependencies["@checkstack/backend-api"]).toBe("^1.4.2");
    expect(backend.dependencies["@acme/dashboard-widget-acme-common"]).toBe("workspace:*");
    expect(backend.checkstack.engines).toBe("^1.0.0");
  });

  it("fails loudly in standalone mode without a resolver or with an unresolvable range", async () => {
    await expect(
      scaffoldFamily({
        mode: { kind: "standalone", targetDir: makeTmpDir(), ownership: OWNERSHIP },
        family: getFamily({ id: "storage-backend" }),
        name: "acme",
        description: "Acme",
        io: NO_IO,
      }),
    ).rejects.toThrow("requires a `resolveVersion`");
    await expect(
      scaffoldFamily({
        mode: { kind: "standalone", targetDir: makeTmpDir(), ownership: OWNERSHIP },
        family: getFamily({ id: "storage-backend" }),
        name: "acme",
        description: "Acme",
        resolveVersion: ({ packageName }) =>
          Promise.resolve(packageName === "@checkstack/sdk" ? "^1.4.2" : undefined),
        io: NO_IO,
      }),
    ).rejects.toThrow("must not emit 'workspace:*'");
  });
});
