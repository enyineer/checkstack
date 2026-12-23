/**
 * Integration test for `installBundleFromArtifacts`: a bundle whose primary
 * depends on a sibling must install WITHOUT reaching a registry — the sibling
 * ships inside the bundle and is (deliberately) not published anywhere.
 *
 * The packages use a `@cstest/*` scope that exists on no registry, and the
 * registry env is pointed at an unroutable address, so a successful install
 * can only mean bun resolved the intra-bundle dependency from the co-provided
 * tarball. Before the bundle-aware co-install fix, each sibling was installed
 * via its own `bun install <one.tgz>`, which 404s on the sibling dep.
 *
 * Shells out to a real `bun install`, so it's gated behind `CHECKSTACK_IT=1`
 * (the same gate as the other integration tests) to keep the default unit
 * lane fast and network-free.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import { installBundleFromArtifacts, installFromArtifact } from "./install-from-tarball";
import { isSecretSchema } from "@checkstack/common";
import { z } from "zod";
import { assertHostPackagesShared } from "./host-packages";
import { needsRuntimeInstall } from "./runtime-package-dir";
import { importBackendModule } from "../../plugin-manager/backend-module";

async function shellTar(args: {
  cwd: string;
  tarPath: string;
  entries: string[];
}): Promise<void> {
  const proc = Bun.spawn(["tar", "-czf", args.tarPath, ...args.entries], {
    cwd: args.cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`tar exited with status ${exitCode}: ${stderr}`);
  }
}

async function buildTarball(
  pkgJson: Record<string, unknown>,
  indexSource = "module.exports = {};",
): Promise<Uint8Array> {
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), "bundle-install-test-"));
  try {
    const pkgDir = path.join(stage, "package");
    await fs.mkdir(pkgDir, { recursive: true });
    await fs.writeFile(
      path.join(pkgDir, "package.json"),
      JSON.stringify(pkgJson, undefined, 2),
    );
    await fs.writeFile(path.join(pkgDir, "index.js"), indexSource);
    const tarPath = path.join(stage, "out.tgz");
    await shellTar({ cwd: stage, tarPath, entries: ["package"] });
    return new Uint8Array(await fs.readFile(tarPath));
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "installBundleFromArtifacts (real bun install)",
  () => {
    let runtimeDir: string;
    let savedRegistry: string | undefined;

    beforeAll(async () => {
      runtimeDir = await fs.mkdtemp(path.join(os.tmpdir(), "bundle-runtime-"));
      // Force any registry round-trip to fail fast, so a passing install
      // proves the sibling dep resolved from the co-provided tarball.
      savedRegistry = process.env.BUN_CONFIG_REGISTRY;
      process.env.BUN_CONFIG_REGISTRY = "http://127.0.0.1:1/";
    });

    afterAll(async () => {
      if (savedRegistry === undefined) delete process.env.BUN_CONFIG_REGISTRY;
      else process.env.BUN_CONFIG_REGISTRY = savedRegistry;
      await fs.rm(runtimeDir, { recursive: true, force: true });
    });

    it("resolves an intra-bundle sibling dependency without a registry", async () => {
      const common = await buildTarball({
        name: "@cstest/widget-common",
        version: "0.0.1",
        description: "test common",
        author: "test",
        license: "Elastic-2.0",
        checkstack: { type: "common", pluginId: "widget" },
      });
      // The primary DEPENDS on the (unpublished) sibling — the exact shape
      // that 404s when installed one-tarball-at-a-time.
      const backend = await buildTarball({
        name: "@cstest/widget-backend",
        version: "0.0.1",
        description: "test backend",
        author: "test",
        license: "Elastic-2.0",
        dependencies: { "@cstest/widget-common": "^0.0.1" },
        checkstack: { type: "backend", pluginId: "widget" },
      });

      const installed = await installBundleFromArtifacts({
        packages: [
          { tarball: common, pluginName: "@cstest/widget-common" },
          { tarball: backend, pluginName: "@cstest/widget-backend" },
        ],
        runtimeDir,
      });

      expect(installed.map((i) => i.name).sort()).toEqual([
        "@cstest/widget-backend",
        "@cstest/widget-common",
      ]);
      // Both packages physically landed under the runtime dir's node_modules.
      for (const name of ["@cstest/widget-common", "@cstest/widget-backend"]) {
        const pkgJsonPath = path.join(
          runtimeDir,
          "node_modules",
          name,
          "package.json",
        );
        expect(await fs.exists(pkgJsonPath)).toBe(true);
      }
    }, 60_000);
  

    it("installs a single package into a runtime dir that sits under another package.json", async () => {
      // The Docker image keeps runtime plugins in /app/runtime_plugins below
      // /app/package.json, and the monorepo keeps them in
      // core/backend/runtime_plugins. An in-place `bun install --cwd` there
      // installs into the PARENT project instead, so the plugin never shows
      // up under the runtime dir.
      const parent = await fs.mkdtemp(path.join(os.tmpdir(), "nested-runtime-"));
      try {
        await fs.writeFile(
          path.join(parent, "package.json"),
          JSON.stringify({ name: "host-app", version: "1.0.0", private: true }),
        );
        const nestedRuntime = path.join(parent, "runtime_plugins");
        const single = await buildTarball({
          name: "@cstest/solo",
          version: "0.0.1",
          description: "single-package test plugin",
          author: "test",
          license: "Elastic-2.0",
          exports: {
            "./common": "./index.js",
            "./backend": "./index.js",
            "./frontend": "./index.js",
          },
          checkstack: { type: "plugin" },
        });

        const installed = await installFromArtifact({
          tarball: single,
          pluginName: "@cstest/solo",
          runtimeDir: nestedRuntime,
        });

        expect(installed.path).toBe(path.join(nestedRuntime, "node_modules", "@cstest/solo"));
        expect(await fs.exists(path.join(installed.path, "package.json"))).toBe(true);
        expect(await fs.exists(path.join(parent, "node_modules", "@cstest/solo"))).toBe(false);
      } finally {
        await fs.rm(parent, { recursive: true, force: true });
      }
    }, 60_000);

    it("gives a plugin the platform's own packages, without downloading copies", async () => {
      // The registry is unroutable in this suite, so the declared packages can
      // only come from the platform. Ranges written by an older and by a newer
      // 1.x release both get the running copy.
      const tarball = await buildTarball(
        {
          name: "@cstest/shares",
          version: "0.0.1",
          description: "shares the platform's packages",
          author: "test",
          license: "Elastic-2.0",
          type: "module",
          main: "./index.js",
          dependencies: {
            "@checkstack/common": "^1.99.0",
            "@checkstack/backend-api": "^0.0.1",
            zod: "^4.0.0",
          },
          checkstack: { type: "backend", pluginId: "shares" },
        },
        `import { secret } from "@checkstack/common";
import { z } from "zod";
export default { schema: z.object({ token: secret({ id: "token" }) }), z };`,
      );
      const { path: pkgDir } = await installFromArtifact({
        tarball,
        pluginName: "@cstest/shares",
        runtimeDir,
      });
      const imported = await importBackendModule({
        name: "@cstest/shares",
        path: pkgDir,
        type: "backend",
        runtimeInstalled: true,
      });
      const plugin = imported.default as unknown as {
        schema: z.ZodObject<{ token: z.ZodString }>;
        z: unknown;
      };
      expect(plugin.z).toBe(z);
      expect(isSecretSchema(plugin.schema.shape.token)).toBe(true);
      expect(needsRuntimeInstall({ pkgDir, version: "0.0.1" })).toBe(false);

      // An install from a release that still made copies is installed again.
      const own = path.join(await fs.realpath(pkgDir), "node_modules", "zod");
      await fs.rm(own);
      await fs.mkdir(own, { recursive: true });
      await fs.writeFile(
        path.join(own, "package.json"),
        JSON.stringify({ name: "zod", version: "4.0.0" }),
      );
      expect(needsRuntimeInstall({ pkgDir, version: "0.0.1" })).toBe(true);
      expect(() =>
        assertHostPackagesShared({ packageName: "@cstest/shares", pkgDir }),
      ).toThrow("its own copy of zod");
    }, 60_000);

    it("loads the new code of a reinstalled version in the same process", async () => {
      // Bun caches an imported module for the life of the process. Each
      // install gets its own real path, so importing the reinstalled package
      // returns the NEW code and the new copy of its dependency.
      const buildVersion = async (version: string) => ({
        common: await buildTarball(
          {
            name: "@cstest/reload-common",
            version,
            description: "reload common",
            author: "test",
            license: "Elastic-2.0",
            type: "module",
            main: "./index.js",
            checkstack: { type: "common", pluginId: "reload" },
          },
          `export const commonVersion = "${version}";`,
        ),
        backend: await buildTarball(
          {
            name: "@cstest/reload-backend",
            version,
            description: "reload backend",
            author: "test",
            license: "Elastic-2.0",
            dependencies: { "@cstest/reload-common": version },
            type: "module",
            main: "./index.js",
            checkstack: { type: "backend", pluginId: "reload" },
          },
          `import { commonVersion } from "@cstest/reload-common";
export default { version: "${version}", commonVersion };`,
        ),
      });
      const install = async (version: string) => {
        const { common, backend } = await buildVersion(version);
        await installBundleFromArtifacts({
          packages: [
            { tarball: common, pluginName: "@cstest/reload-common" },
            { tarball: backend, pluginName: "@cstest/reload-backend" },
          ],
          runtimeDir,
        });
        const imported = await importBackendModule({
          name: "@cstest/reload-backend",
          path: path.join(runtimeDir, "node_modules", "@cstest/reload-backend"),
          type: "backend",
          runtimeInstalled: true,
        });
        return imported.default as unknown as {
          version: string;
          commonVersion: string;
        };
      };

      expect(await install("1.0.0")).toEqual({
        version: "1.0.0",
        commonVersion: "1.0.0",
      });
      expect(await install("2.0.0")).toEqual({
        version: "2.0.0",
        commonVersion: "2.0.0",
      });
      // Only the current install's files are kept.
      const storeRoots = await fs.readdir(path.join(runtimeDir, ".store"));
      expect(storeRoots.filter((name) => name.includes("reload"))).toHaveLength(1);
    }, 120_000);
  },
);
