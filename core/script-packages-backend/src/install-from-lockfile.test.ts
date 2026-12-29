import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PackageSpec } from "@checkstack/script-packages-common";
import { createAuditScanner } from "./audit-scanner";
import { packageCommandEnv } from "./bun-command";
import { storePaths } from "./data-dir";
import { performInstall, type InstallResult } from "./install-service";
import { computeLockfileHash } from "./lockfile";
import type { NpmrcInput } from "./npmrc";
import { createReconcileFsDeps } from "./reconcile-fs";
import { reconcileToHash, type MaterializeInput } from "./reconciler";
import { createCentralResolver } from "./resolver";
import {
  startStubRegistry,
  type StubPackage,
  type StubRegistry,
} from "./testing/stub-registry";

/**
 * Install, publish and rebuild on another host, with the real Bun against a
 * registry on localhost.
 */
describe("installing from the stored lockfile", () => {
  let work: string;
  let registries: StubRegistry[];
  /** Archives by package integrity: stands in for the storage platform. */
  let archives: Map<string, Uint8Array>;

  beforeEach(async () => {
    work = await mkdtemp(path.join(tmpdir(), "cs-lock-install-"));
    registries = [];
    archives = new Map();
  });
  afterEach(async () => {
    for (const registry of registries) await registry.stop();
    await rm(work, { recursive: true, force: true });
  });

  async function serve(packages: StubPackage[]): Promise<StubRegistry> {
    const registry = await startStubRegistry({ packages });
    registries.push(registry);
    return registry;
  }

  function install({
    packages,
    registry,
  }: {
    packages: PackageSpec[];
    registry: NpmrcInput;
  }): Promise<InstallResult> {
    const bytesBySha = new Map<string, Uint8Array>();
    return performInstall({
      packages,
      ignoreScripts: true,
      resolver: createCentralResolver({
        scratchDir: path.join(work, "scratch"),
        cacheDir: path.join(work, "installer-cache"),
        registry,
      }),
      blobStore: {
        find: async () => undefined,
        put: async ({ sha256, bytes }) => {
          bytesBySha.set(sha256, bytes);
        },
      },
      blobIndex: {
        record: async ({ integrity, sha256 }) => {
          const bytes = bytesBySha.get(sha256);
          if (bytes) archives.set(integrity, bytes);
        },
      },
    });
  }

  function host(name: string) {
    const storeRoot = path.join(work, name);
    const deps = createReconcileFsDeps({
      storeRoot,
      fetchBlob: async ({ integrity }) => {
        const bytes = archives.get(integrity);
        if (!bytes) throw new Error(`no archive for ${integrity}`);
        return bytes;
      },
    });
    const paths = storePaths(storeRoot);
    return {
      paths,
      reconcile: (input: MaterializeInput) => reconcileToHash({ ...input, deps }),
      /** What `require(name)` gives, seen from the tree or a package in it. */
      load: (id: string, from = "") =>
        createRequire(
          path.join(paths.current, "node_modules", from, "index.js"),
        )(id) as unknown,
    };
  }

  const pin = (name: string, version: string): PackageSpec => ({
    name,
    version,
    enabled: true,
  });

  test("every package gets the version the installer resolved for it", async () => {
    const { url } = await serve([
      { name: "dup", version: "1.0.0" },
      { name: "dup", version: "2.0.0" },
      { name: "user", version: "1.0.0", dependencies: { dup: "1.0.0" } },
    ]);
    const registry = { registryUrl: url, scopedRegistries: [] };
    for (const [index, own] of ["1.0.0", "2.0.0"].entries()) {
      const { lockfileHash, manifest, bunLock } = await install({
        packages: [pin("dup", own), pin("user", "1.0.0")],
        registry,
      });
      const { load, reconcile } = host(`host-${index}`);
      await reconcile({ lockfileHash, manifest, bunLock });
      expect(load("dup")).toBe(`dup@${own}`);
      expect(load("dup", "user")).toBe("dup@1.0.0");
    }
  }, 60_000);

  test("the hash changes with the top-level version, not only with the package set", async () => {
    const { url } = await serve([
      { name: "dup", version: "1.0.0" },
      { name: "dup", version: "2.0.0" },
      { name: "one", version: "1.0.0", dependencies: { dup: "1.0.0" } },
      { name: "two", version: "1.0.0", dependencies: { dup: "2.0.0" } },
    ]);
    const registry = { registryUrl: url, scopedRegistries: [] };
    const hashes = [];
    const sets = [];
    for (const own of ["1.0.0", "2.0.0"]) {
      const result = await install({
        packages: [pin("dup", own), pin("one", "1.0.0"), pin("two", "1.0.0")],
        registry,
      });
      hashes.push(result.lockfileHash);
      sets.push(computeLockfileHash(result.manifest));
    }
    expect(sets[0]).toBe(sets[1]);
    expect(hashes[0]).not.toBe(hashes[1]);
  }, 60_000);

  test("skips a build for another system, with what only it needs", async () => {
    const { url } = await serve([
      {
        name: "watch",
        version: "1.0.0",
        optionalDependencies: { native: "1.0.0" },
      },
      {
        name: "native",
        version: "1.0.0",
        os: [process.platform === "win32" ? "linux" : "win32"],
        dependencies: { bindings: "1.0.0" },
      },
      { name: "bindings", version: "1.0.0" },
    ]);
    const result = await install({
      packages: [pin("watch", "1.0.0")],
      registry: { registryUrl: url, scopedRegistries: [] },
    });
    expect(result.manifest.map(({ name }) => name)).toEqual(["watch"]);
    const { load, reconcile } = host("host");
    await reconcile(result);
    expect(load("watch")).toBe("watch@1.0.0");
  }, 60_000);

  test("installs prereleases and scoped packages of private registries without contacting them", async () => {
    const main = await serve([
      { name: "beta", version: "5.5.0-beta.1" },
      { name: "beta", version: "5.5.0-beta.2" },
      { name: "rc", version: "1.0.0-rc.1+build.5" },
      { name: "plain", version: "1.0.0" },
    ]);
    const acme = await serve([{ name: "@acme/tool", version: "3.0.0" }]);
    const result = await install({
      packages: [
        pin("beta", "5.5.0-beta.1"),
        pin("rc", "1.0.0-rc.1+build.5"),
        pin("plain", "1.0.0"),
        pin("@acme/tool", "3.0.0"),
      ],
      registry: {
        registryUrl: main.url,
        authToken: "MAIN",
        scopedRegistries: [{ scope: "@acme", registryUrl: acme.url }],
      },
    });
    expect(new Set(main.requests.map((r) => r.authorization))).toEqual(
      new Set(["Bearer MAIN"]),
    );
    expect(acme.requests.every((r) => r.authorization === null)).toBe(true);
    expect(result.bunLock).not.toContain("localhost");

    await main.stop();
    await acme.stop();
    const { load, reconcile } = host("host");
    await reconcile(result);
    expect(load("beta")).toBe("beta@5.5.0-beta.1");
    expect(load("rc")).toBe("rc@1.0.0-rc.1+build.5");
    expect(load("plain")).toBe("plain@1.0.0");
    expect(load("@acme/tool")).toBe("@acme/tool@3.0.0");
  }, 60_000);

  test("a build that failed or was cut short is never used, and is repaired", async () => {
    const { url } = await serve([{ name: "plain", version: "1.0.0" }]);
    const result = await install({
      packages: [pin("plain", "1.0.0")],
      registry: { registryUrl: url, scopedRegistries: [] },
    });
    const { paths, load, reconcile } = host("host");

    // What a killed install leaves behind, with `current` already on it.
    const tree = path.join(paths.trees, result.lockfileHash);
    await mkdir(path.join(tree, "node_modules", "plain"), { recursive: true });
    await symlink(path.join("trees", result.lockfileHash), paths.current);
    const repaired = await reconcile(result);
    expect(repaired.alreadyConverged).toBe(false);
    expect(load("plain")).toBe("plain@1.0.0");
    expect((await reconcile(result)).alreadyConverged).toBe(true);

    // An install that fails leaves no tree behind and keeps `current`.
    const broken = { ...result, lockfileHash: "lock-broken" };
    broken.bunLock = result.bunLock?.replaceAll("1.0.0", "9.0.0") ?? null;
    await expect(reconcile(broken)).rejects.toThrow(/--offline failed/);
    expect(await readdir(paths.trees)).toEqual([result.lockfileHash]);
    expect(load("plain")).toBe("plain@1.0.0");
  }, 60_000);

  test("audits the lockfile that is installed", async () => {
    const seen: string[] = [];
    const scratchDir = path.join(work, "audit");
    const scanner = createAuditScanner({
      scratchDir,
      cacheDir: path.join(work, "cache"),
      registry: {
        registryUrl: "https://registry.npmjs.org/",
        scopedRegistries: [],
      },
      spawnFn: ({ cmd }) => {
        seen.push(cmd.slice(1).join(" "));
        const lock = readFile(path.join(scratchDir, "bun.lock"), "utf8");
        const stdout = new ReadableStream<Uint8Array>({
          async start(controller) {
            seen.push(await lock);
            controller.enqueue(new TextEncoder().encode("{}"));
            controller.close();
          },
        });
        return {
          stdout,
          stderr: new Blob([]).stream(),
          exited: Promise.resolve(0),
        };
      },
    });
    const bunLock = JSON.stringify({
      workspaces: { "": { dependencies: { plain: "1.0.0" } } },
      packages: { plain: ["plain@1.0.0", "", {}, "sha512-A"] },
    });
    const entry = { name: "plain", version: "1.0.0", integrity: "sha512-A" };
    expect(await scanner.scan({ manifest: [entry], bunLock })).toEqual({
      advisories: [],
    });
    expect(seen).toEqual(["audit --json", bunLock]);
  });
});

describe("packageCommandEnv", () => {
  test("keeps the server's own settings from Bun and install scripts", async () => {
    process.env.CHECKSTACK_TEST_SECRET = "do-not-forward";
    try {
      const env = packageCommandEnv({ cacheDir: "/cache" });
      expect(env.CHECKSTACK_TEST_SECRET).toBeUndefined();
      expect(env.PATH).toBe(process.env.PATH ?? "");
      expect(env.BUN_INSTALL_CACHE_DIR).toBe("/cache");
    } finally {
      delete process.env.CHECKSTACK_TEST_SECRET;
    }
  });
});
