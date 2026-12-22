import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { HOST_FRONTENDS } from "./dev-host-frontends";
import { resolveDevBackendPlugins } from "./dev-deps-resolver";

/**
 * The dev server claims to run the platform a real instance has. These guards
 * keep that true: a new `core/*` plugin that is missing here would work on a
 * real instance and be absent in every author's dev server, without an error.
 */
const ROOT = path.resolve(import.meta.dirname, "../../..");

interface Pkg {
  name: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  checkstack?: { type?: string };
}
const readPkg = (dir: string): Pkg =>
  JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as Pkg;

const devServer = readPkg(path.join(ROOT, "core/dev-server"));
const declared = new Set(Object.keys(devServer.dependencies ?? {}));

const core = fs
  .readdirSync(path.join(ROOT, "core"))
  .map((name) => path.join(ROOT, "core", name))
  .filter((dir) => fs.existsSync(path.join(dir, "package.json")))
  .map((dir) => ({ dir, pkg: readPkg(dir) }))
  .filter(({ pkg }) => !pkg.private);

describe("the dev server ships the platform", () => {
  it("depends on every built-in backend", () => {
    const backends = core
      .filter(({ pkg }) => pkg.checkstack?.type === "backend")
      .map(({ pkg }) => pkg.name);
    expect(backends.length).toBeGreaterThan(30);
    expect(backends.filter((name) => !declared.has(name))).toEqual([]);
  });

  it("depends on, and loads, every built-in frontend plugin", () => {
    // What `core/frontend/src/local-plugins.ts` globs on a real instance.
    const frontends = core
      .filter(
        ({ dir, pkg }) =>
          pkg.name.endsWith("-frontend") &&
          fs.existsSync(path.join(dir, "src/index.tsx")),
      )
      .map(({ pkg }) => pkg.name);
    expect(frontends.length).toBeGreaterThan(30);
    expect(frontends.filter((name) => !declared.has(name))).toEqual([]);
    expect(Object.keys(HOST_FRONTENDS).toSorted()).toEqual(
      [...declared].filter((name) => name.endsWith("-frontend")).toSorted(),
    );
  });

  it("brings the providers a boot cannot do without", () => {
    for (const name of [
      "auth-credential-backend",
      "cache-memory-backend",
      "queue-memory-backend",
      "secrets-backend-local",
      "storage-local-backend",
    ]) {
      expect(declared).toContain(`@checkstack/${name}`);
    }
  });

  it("needs nothing from the plugin: no platform package is a peer", () => {
    expect(devServer.peerDependencies).toBeUndefined();
  });

  it("resolves all of it in this repository, with an owner for every contract", () => {
    const result = resolveDevBackendPlugins({
      pluginDir: path.join(ROOT, "plugins/healthcheck-tcp-backend"),
    });
    expect(result.missingPlatform).toEqual([]);
    expect(result.missingHosts).toEqual([]);
    expect(result.plugins.map((plugin) => plugin.name)).toContain(
      "@checkstack/healthcheck-backend",
    );
  });
});
