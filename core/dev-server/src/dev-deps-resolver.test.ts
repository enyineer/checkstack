import { describe, expect, it } from "bun:test";
import path from "node:path";
import { contractOwner, resolveDevBackendPlugins } from "./dev-deps-resolver";

/**
 * A virtual isolated `node_modules` layout: `<dir>/package.json` files plus,
 * per directory, the packages it can resolve (its own dependencies).
 */
const PLUGIN = "/repo/packages/widget-backend";
const DEV_SERVER = "/store/dev-server";

type Pkg = Record<string, unknown> & { name: string };

function world({
  plugin,
  packages,
  reachable = {},
}: {
  plugin: Pkg;
  /** Every installed package except the two roots. */
  packages: Pkg[];
  /** Extra names a directory can resolve besides its own dependencies. */
  reachable?: Record<string, string[]>;
}) {
  const dirs = new Map<string, Pkg>([[PLUGIN, plugin]]);
  for (const pkg of packages) dirs.set(`/store/${pkg.name.split("/").at(-1)}`, pkg);
  const dirOf = (name: string) =>
    [...dirs].find(([, pkg]) => pkg.name === name)?.[0];
  return {
    readFile: (file: string) => {
      const pkg = dirs.get(path.dirname(file));
      if (!pkg) throw new Error(`ENOENT: ${file}`);
      return JSON.stringify(pkg);
    },
    resolveFrom: (from: string, request: string) => {
      const dir = path.dirname(from);
      const name = request.replace(/\/package\.json$/, "");
      const pkg = dirs.get(dir);
      const visible = [
        ...Object.keys((pkg?.dependencies as object | undefined) ?? {}),
        ...Object.keys((pkg?.peerDependencies as object | undefined) ?? {}),
        ...(reachable[dir] ?? []),
      ];
      const target = visible.includes(name) ? dirOf(name) : undefined;
      return target ? `${target}/package.json` : undefined;
    },
  };
}

const backend = (name: string, dependencies: Record<string, string> = {}): Pkg => ({
  name,
  main: "src/index.ts",
  checkstack: { type: "backend" },
  dependencies,
});
const contract = (name: string, type: "common" | "backend-api"): Pkg => ({
  name,
  checkstack: { type },
});
const devServer = (dependencies: Record<string, string>): Pkg => ({
  name: "@checkstack/dev-server",
  checkstack: { type: "tooling" },
  dependencies,
});
const resolve = (w: ReturnType<typeof world>) =>
  resolveDevBackendPlugins({ pluginDir: PLUGIN, devServerDir: DEV_SERVER, ...w });

describe("resolveDevBackendPlugins: the platform", () => {
  it("loads every backend this package depends on, though the plugin declares none of them", () => {
    const { plugins, missingPlatform } = resolve(
      world({
        plugin: backend("@acme/widget-backend", { "@checkstack/backend-api": "*" }),
        packages: [
          devServer({
            "@checkstack/backend": "*",
            "@checkstack/healthcheck-backend": "*",
            "@checkstack/healthcheck-frontend": "*",
            "@checkstack/queue-memory-backend": "*",
            vite: "*",
          }),
          { name: "@checkstack/backend-api", checkstack: { type: "tooling" } },
          backend("@checkstack/backend"),
          backend("@checkstack/healthcheck-backend"),
          { name: "@checkstack/healthcheck-frontend", checkstack: { type: "frontend" } },
          backend("@checkstack/queue-memory-backend"),
        ],
      }),
    );
    // Neither the host app itself nor a frontend is a backend plugin.
    expect(plugins.map((plugin) => plugin.name)).toEqual([
      "@checkstack/healthcheck-backend",
      "@checkstack/queue-memory-backend",
    ]);
    expect(plugins[0]?.modulePath).toBe("/store/healthcheck-backend/src/index.ts");
    expect(missingPlatform).toEqual([]);
  });

  it("reports a platform package that is not installed instead of skipping it", () => {
    const w = world({
      plugin: backend("@acme/widget-backend"),
      packages: [devServer({ "@checkstack/auth-backend": "*" })],
    });
    expect(resolve(w).missingPlatform).toEqual(["@checkstack/auth-backend"]);
  });

  it("follows a platform plugin's own dependencies from its own directory", () => {
    const { plugins } = resolve(
      world({
        plugin: backend("@acme/widget-backend"),
        packages: [
          devServer({ "@checkstack/auth-backend": "*" }),
          backend("@checkstack/auth-backend", { "@checkstack/extra-backend": "*" }),
          backend("@checkstack/extra-backend"),
        ],
      }),
    );
    expect(plugins.map((plugin) => plugin.name)).toEqual([
      "@checkstack/auth-backend",
      "@checkstack/extra-backend",
    ]);
  });

  it("never loads the plugin under development twice (a platform plugin developed in the monorepo)", () => {
    const { plugins, missingPlatform } = resolve(
      world({
        plugin: backend("@checkstack/healthcheck-backend"),
        packages: [
          devServer({
            "@checkstack/healthcheck-backend": "*",
            "@checkstack/catalog-backend": "*",
          }),
          backend("@checkstack/catalog-backend"),
        ],
      }),
    );
    expect(plugins.map((plugin) => plugin.name)).toEqual(["@checkstack/catalog-backend"]);
    expect(missingPlatform).toEqual([]);
  });
});

describe("resolveDevBackendPlugins: what the plugin needs", () => {
  it("loads the owner behind a contract package", () => {
    const { plugins, missingHosts } = resolve(
      world({
        plugin: backend("@acme/widget-backend", {
          "@checkstack/jira-common": "*",
          "@other/paging-backend-api": "*",
        }),
        packages: [
          devServer({}),
          contract("@checkstack/jira-common", "common"),
          contract("@other/paging-backend-api", "backend-api"),
          backend("@checkstack/jira-backend"),
          backend("@other/paging-backend"),
        ],
        reachable: { [PLUGIN]: ["@checkstack/jira-backend", "@other/paging-backend"] },
      }),
    );
    expect(plugins.map((plugin) => plugin.name).toSorted()).toEqual([
      "@checkstack/jira-backend",
      "@other/paging-backend",
    ]);
    expect(missingHosts).toEqual([]);
  });

  it("brings the frontend of a plugin it builds on, but not one the platform list loads", () => {
    const { plugins } = resolve(
      world({
        plugin: backend("@acme/widget-backend", {
          "@other/paging-backend-api": "*",
          "@checkstack/healthcheck-backend": "*",
        }),
        packages: [
          devServer({}),
          contract("@other/paging-backend-api", "backend-api"),
          backend("@other/paging-backend"),
          { name: "@other/paging-frontend", main: "src/index.tsx", checkstack: { type: "frontend" } },
          backend("@checkstack/healthcheck-backend"),
          { name: "@checkstack/healthcheck-frontend", checkstack: { type: "frontend" } },
        ],
        reachable: {
          [PLUGIN]: [
            "@other/paging-backend",
            "@other/paging-frontend",
            "@checkstack/healthcheck-frontend",
          ],
        },
      }),
    );
    expect(plugins.map(({ name, frontend }) => [name, frontend?.entry])).toEqual([
      ["@checkstack/healthcheck-backend", undefined],
      ["@other/paging-backend", "/store/paging-frontend/src/index.tsx"],
    ]);
  });

  it("reports a contribution contract whose owner is not installed, but not a common package", () => {
    const { missingHosts } = resolve(
      world({
        plugin: backend("@acme/widget-backend", {
          "@checkstack/signal-common": "*",
          "@other/paging-backend-api": "*",
        }),
        packages: [
          devServer({}),
          contract("@checkstack/signal-common", "common"),
          contract("@other/paging-backend-api", "backend-api"),
        ],
      }),
    );
    expect(missingHosts).toEqual([
      { contract: "@other/paging-backend-api", owner: "@other/paging-backend" },
    ]);
  });

  it("prefers the copy the plugin installs over the platform's", () => {
    const { plugins } = resolve(
      world({
        plugin: backend("@acme/widget-backend", { "@checkstack/queue-memory-backend": "*" }),
        packages: [
          devServer({ "@checkstack/queue-memory-backend": "*" }),
          backend("@checkstack/queue-memory-backend"),
        ],
      }),
    );
    expect(plugins).toHaveLength(1);
  });

  it("loads a single-package plugin dependency from its ./backend entry", () => {
    const { plugins } = resolve(
      world({
        plugin: backend("@acme/widget-backend", { "@other/thing": "*" }),
        packages: [
          devServer({}),
          {
            name: "@other/thing",
            checkstack: { type: "plugin" },
            exports: { "./backend": { import: "./src/backend/index.ts" } },
          },
        ],
      }),
    );
    expect(plugins[0]?.modulePath).toBe("/store/thing/src/backend/index.ts");
  });

  it("ignores packages that are not part of Checkstack and survives a cycle", () => {
    const { plugins } = resolve(
      world({
        plugin: backend("@acme/widget-backend", { lodash: "*", "@other/a-backend": "*" }),
        packages: [
          devServer({}),
          { name: "lodash" },
          backend("@other/a-backend", { "@other/b-backend": "*" }),
          backend("@other/b-backend", { "@other/a-backend": "*" }),
        ],
      }),
    );
    expect(plugins.map((plugin) => plugin.name)).toEqual([
      "@other/a-backend",
      "@other/b-backend",
    ]);
  });

  it("walks what a bundled sibling needs", () => {
    const { plugins } = resolve(
      world({
        plugin: {
          ...backend("@acme/widget-backend"),
          checkstack: { type: "backend", bundle: ["@acme/widget-common"] },
        },
        packages: [
          devServer({}),
          { ...contract("@acme/widget-common", "common"), dependencies: { "@other/a-common": "*" } },
          contract("@other/a-common", "common"),
          backend("@other/a-backend"),
        ],
        reachable: { [PLUGIN]: ["@acme/widget-common", "@other/a-backend"] },
      }),
    );
    expect(plugins.map((plugin) => plugin.name)).toEqual(["@other/a-backend"]);
  });
});

describe("contractOwner", () => {
  it("maps contract packages to their owner, and nothing else", () => {
    expect(contractOwner({ name: "@checkstack/healthcheck-backend-api" })).toEqual({
      owner: "@checkstack/healthcheck-backend",
      isBackendContract: true,
    });
    expect(contractOwner({ name: "widget-common" })).toEqual({
      owner: "widget-backend",
      isBackendContract: false,
    });
    for (const name of [
      "@checkstack/backend-api",
      "@checkstack/common",
      "@checkstack/healthcheck-backend",
      "@checkstack/ui",
    ]) {
      expect(contractOwner({ name })).toBeUndefined();
    }
  });
});
