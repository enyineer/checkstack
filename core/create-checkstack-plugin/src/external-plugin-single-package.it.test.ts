/**
 * Integration test for the SINGLE-PACKAGE external plugin
 * (`checkstack.type: "plugin"`, the `create-checkstack-plugin` default).
 *
 * Sibling of `external-plugin-lifecycle.it.test.ts` (three-package form): it
 * publishes the working tree's `@checkstack/*` packages to a throwaway
 * Verdaccio, scaffolds a standalone workspace with ONE plugin package, installs
 * it from that registry, then runs the real `pack` pipeline (doctor on all
 * three parts, typecheck, lint, frontend remote build) and asserts ONE tarball
 * comes out that carries the three entry points, the migration and the built
 * remote. Finally it boots the published dev server and asserts the plugin
 * serves `POST /api/<pluginId>/*`.
 *
 * Gated behind `CHECKSTACK_IT=1` (needs Postgres and network access to
 * Verdaccio), like the other `*.it.test.ts` files. Not run by `bun run test`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scaffoldStandaloneWorkspace, localSiblingNames } from "./scaffold-standalone";
import { createNpmViewResolver } from "./npm-view-resolver";
import {
  createThrowawayDatabase,
  type ThrowawayDatabase,
} from "./throwaway-database";
import {
  DEFAULT_REGISTRY_URL,
  buildVerdaccioConfig,
  buildNpmrc,
  ciRegistryToken,
  createRegistryUser,
  discoverWorkspacePackages,
  publishWorkspacePackages,
  findMonorepoRoot,
  startVerdaccio,
  type RegistryHandle,
} from "./local-registry";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";

const BASE_NAME = "widget";
const PLUGIN_ID = "widget";
const PACKAGE_SCOPE = "checkstackit";
const BACKEND_PORT = 3000;
const FRONTEND_PORT = 5918;

function run({
  command,
  args,
  cwd,
  env,
  timeoutMs = 600_000,
}: {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: `${result.stderr ?? ""}${result.error ? result.error.message : ""}`,
  };
}

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "single-package external plugin (published tarballs)",
  () => {
    let tmpRoot: string;
    let workspaceDir: string;
    let pluginDir: string;
    let npmrcPath: string;
    let registryUrl: string;
    let cacheDir: string;
    let ownedRegistry: RegistryHandle | undefined;
    let devChild: ChildProcess | undefined;
    // The booted backend migrates the core schema into the database it gets:
    // give it one of its own (see throwaway-database.ts).
    let database: ThrowawayDatabase | undefined;
    const databaseUrl = (): string => {
      if (!database) throw new Error("the throwaway database was not created");
      return database.url;
    };

    const env = () => ({
      NPM_CONFIG_USERCONFIG: npmrcPath,
      BUN_CONFIG_REGISTRY: registryUrl,
      BUN_INSTALL_CACHE_DIR: cacheDir,
    });

    beforeAll(async () => {
      database = await createThrowawayDatabase({
        baseUrl: PG_URL,
        prefix: "it_extplugin_single",
      });
      const monorepoRoot = findMonorepoRoot({ from: HERE });
      tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ccp-single-"));
      cacheDir = path.join(tmpRoot, "bun-cache");
      fs.mkdirSync(cacheDir, { recursive: true });
      registryUrl = process.env.CHECKSTACK_SCAFFOLD_REGISTRY ?? DEFAULT_REGISTRY_URL;
      npmrcPath = path.join(tmpRoot, ".npmrc");

      if (process.env.CHECKSTACK_SCAFFOLD_REGISTRY) {
        // CI provides and publishes to the registry itself.
        fs.writeFileSync(npmrcPath, buildNpmrc({ registryUrl, token: ciRegistryToken() }));
      } else {
        const storageDir = path.join(tmpRoot, "verdaccio-storage");
        const configPath = path.join(tmpRoot, "verdaccio.yaml");
        fs.mkdirSync(storageDir, { recursive: true });
        fs.writeFileSync(configPath, buildVerdaccioConfig({ storageDir }));
        ownedRegistry = await startVerdaccio({ configPath, url: registryUrl });
        const token = await createRegistryUser({ url: registryUrl });
        fs.writeFileSync(npmrcPath, buildNpmrc({ registryUrl, token }));
        const outcomes = publishWorkspacePackages({
          packages: discoverWorkspacePackages({ monorepoRoot }),
          registryUrl,
          npmrcPath,
          env: { ...process.env, BUN_INSTALL_CACHE_DIR: cacheDir },
        });
        const failed = outcomes.filter((o) => o.status !== 0);
        expect(
          failed,
          `publish failures:\n${failed.map((f) => `${f.name}: ${f.stderr}`).join("\n")}`,
        ).toEqual([]);
      }
    }, 600_000);

    afterAll(async () => {
      if (devChild && devChild.exitCode === null) {
        devChild.kill("SIGTERM");
        await new Promise((r) => setTimeout(r, 500));
        if (devChild.exitCode === null) devChild.kill("SIGKILL");
      }
      await ownedRegistry?.stop();
      await database?.drop();
      if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    it("scaffolds ONE plugin package with concrete @checkstack versions", async () => {
      workspaceDir = path.join(tmpRoot, BASE_NAME);
      await scaffoldStandaloneWorkspace({
        rootDir: workspaceDir,
        baseName: BASE_NAME,
        description: "Widget single-package e2e plugin",
        packageScope: PACKAGE_SCOPE,
        ownership: { author: "Ada", license: "MIT" },
        layout: "single",
        resolveVersion: createNpmViewResolver({
          registry: registryUrl,
          localSiblings: localSiblingNames({
            baseName: BASE_NAME,
            packageScope: PACKAGE_SCOPE,
            layout: "single",
          }),
        }),
      });
      pluginDir = path.join(workspaceDir, "packages", BASE_NAME);
      expect(fs.readdirSync(path.join(workspaceDir, "packages"))).toEqual([BASE_NAME]);
      const pkg = JSON.parse(
        fs.readFileSync(path.join(pluginDir, "package.json"), "utf8"),
      ) as { name: string; checkstack: { type: string }; dependencies: Record<string, string> };
      expect(pkg.name).toBe(`@${PACKAGE_SCOPE}/${BASE_NAME}`);
      expect(pkg.checkstack.type).toBe("plugin");
      expect(pkg.dependencies["@checkstack/common"]).toMatch(/^\^?\d/);
    });

    it("installs from the local registry", () => {
      const install = run({ command: "bun", args: ["install", "--ignore-scripts"], cwd: workspaceDir, env: env() });
      expect(install.status, `${install.stdout}\n${install.stderr}`).toBe(0);
    }, 600_000);

    it("compat finds every @checkstack import in the installed host's export snapshots", () => {
      // --strict: a published package without its exports-snapshot.json fails,
      // so this also proves the snapshots ship in the tarballs.
      const compat = run({
        command: "bun",
        args: ["run", "compat", "--strict"],
        cwd: workspaceDir,
        env: env(),
      });
      expect(compat.status, `${compat.stdout}\n${compat.stderr}`).toBe(0);
    });

    it("packs ONE tarball (doctor, typecheck, lint, remote build) holding all three parts", () => {
      const pack = run({ command: "bun", args: ["run", "pack"], cwd: pluginDir, env: env() });
      expect(pack.status, `${pack.stdout}\n${pack.stderr}`).toBe(0);

      const packDir = path.join(pluginDir, ".checkstack", "pack");
      const tarballs = fs.readdirSync(packDir).filter((f) => f.endsWith(".tgz"));
      expect(tarballs).toHaveLength(1);

      const listing = run({
        command: "tar",
        args: ["-tzf", path.join(packDir, tarballs[0])],
        cwd: packDir,
      });
      expect(listing.status, `${listing.stdout}\n${listing.stderr}`).toBe(0);
      for (const entry of [
        "package/package.json",
        "package/src/common/index.ts",
        "package/src/backend/index.ts",
        "package/src/frontend/index.tsx",
        "package/drizzle/0000_init.sql",
      ]) {
        expect(listing.stdout, entry).toContain(entry);
      }
      // The built Module Federation remote ships in dist/.
      expect(listing.stdout).toContain("package/dist/");
    }, 600_000);

    it("boots the dev server and serves POST /api/<pluginId>/*", async () => {
      devChild = spawn("bun", ["run", "dev"], {
        cwd: pluginDir,
        env: {
          ...process.env,
          ...env(),
          DATABASE_URL: databaseUrl(),
          FRONTEND_PORT: String(FRONTEND_PORT),
          NODE_ENV: "development",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let bootLog = "";
      devChild.stdout?.on("data", (c: Buffer) => (bootLog += c.toString()));
      devChild.stderr?.on("data", (c: Buffer) => (bootLog += c.toString()));

      const deadline = Date.now() + 180_000;
      let status = 0;
      while (Date.now() < deadline && status !== 200) {
        if (devChild.exitCode !== null) {
          throw new Error(`dev server exited early (${devChild.exitCode}):\n${bootLog}`);
        }
        try {
          const res = await fetch(`http://localhost:${BACKEND_PORT}/api/${PLUGIN_ID}/listItems`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ json: {} }),
          });
          status = res.status;
        } catch {
          // not up yet
        }
        if (status !== 200) await new Promise((r) => setTimeout(r, 1000));
      }
      expect(status, bootLog).toBe(200);
    }, 300_000);
  },
);
