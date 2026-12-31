import { testPluginMetadata } from "@checkstack/common";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hostServices } from "@checkstack/backend-api/host";
import {
  coreServices,
  createBackendPlugin,
  createServiceRef,
  type BackendPlugin,
} from "@checkstack/backend-api";
import {
  createMockEventBus,
  createMockLogger,
  createMockQueueManager,
} from "@checkstack/test-utils-backend";
import type { Hono } from "hono";
import { ServiceRegistry } from "../services/service-registry";
import type { SkippedPlugin } from "./host-compatibility";
import { createTestHostState } from "./testing";

/**
 * The ordering guarantee behind `checkstack.engines`: a runtime plugin whose
 * range excludes this host is dropped from the load set BEFORE the dependency
 * sort and the migration pass. Its migrations never run, and neither do those
 * of a plugin that needs it - migrations are forward-only, so a plugin refused
 * after migrating would leave the database migrated for nothing.
 */

const migrationCalls: string[] = [];
const loadedModules: string[] = [];
const srcDir = path.join(import.meta.dir, "..");

const realDiscovery = await import("../utils/plugin-discovery");
const realBackendModule = await import("./backend-module");
const realRunMigrations = await import("../utils/run-plugin-migrations");
const realStrip = await import("../utils/strip-public-schema");

const plugins = new Map<string, BackendPlugin>();

beforeAll(() => {
  mock.module(path.join(srcDir, "utils", "plugin-discovery"), () => ({
    ...realDiscovery,
    discoverLocalPlugins: () => [],
    syncPluginsToDatabase: async () => {},
  }));
  mock.module(path.join(srcDir, "plugin-manager", "backend-module"), () => ({
    ...realBackendModule,
    importBackendModule: async ({ name }: { name: string }) => {
      loadedModules.push(name);
      return { default: plugins.get(name) };
    },
  }));
  mock.module(path.join(srcDir, "utils", "run-plugin-migrations"), () => ({
    ...realRunMigrations,
    runPluginMigrations: async ({
      migrationsSchema,
    }: {
      migrationsSchema: string;
    }) => {
      migrationCalls.push(migrationsSchema);
      if (migrationsSchema === "plugin_breaks-migration") throw new Error("bad SQL");
      return { edited: [], skipped: [] };
    },
  }));
  mock.module(path.join(srcDir, "utils", "strip-public-schema"), () => ({
    ...realStrip,
    prepareRuntimeMigrationsFolder: ({
      migrationsFolder,
    }: {
      migrationsFolder: string;
    }) => ({ folder: migrationsFolder, cleanup: () => {} }),
  }));
});

afterAll(() => {
  mock.module(path.join(srcDir, "utils", "plugin-discovery"), () => realDiscovery);
  mock.module(
    path.join(srcDir, "plugin-manager", "backend-module"),
    () => realBackendModule,
  );
  mock.module(
    path.join(srcDir, "utils", "run-plugin-migrations"),
    () => realRunMigrations,
  );
  mock.module(path.join(srcDir, "utils", "strip-public-schema"), () => realStrip);
});

const { loadPlugins } = await import("./plugin-loader");

const sharedService = createServiceRef<{ hello: () => string }>({ plugin: { pluginId: "alpha" }, id: "shared" });

function pluginWithMigrations({
  root,
  pluginId,
  deps = {},
  provides,
  initialized,
}: {
  root: string;
  pluginId: string;
  deps?: Record<string, typeof sharedService>;
  provides?: typeof sharedService;
  initialized: string[];
}): { plugin: BackendPlugin; dir: string } {
  const dir = path.join(root, pluginId);
  fs.mkdirSync(path.join(dir, "drizzle"), { recursive: true });
  const plugin = createBackendPlugin({
    metadata: testPluginMetadata({ pluginId }),
    register(env) {
      if (provides) env.registerService({ ref: provides, impl: { hello: () => pluginId } });
      env.registerInit({
        deps,
        init: async () => {
          initialized.push(pluginId);
        },
      });
    },
  });
  return { plugin, dir };
}

interface Row {
  name: string;
  path: string;
  type: string;
  enabled: boolean;
  isUninstallable: boolean;
  bundleId: string | null;
  metadata: unknown;
}

function row({
  name,
  dir,
  pluginId,
  engines,
  bundleId = null,
  installed = true,
}: {
  name: string;
  dir: string;
  pluginId: string;
  engines?: string;
  bundleId?: string | null;
  installed?: boolean;
}): Row {
  return {
    name,
    path: dir,
    type: "backend",
    enabled: true,
    isUninstallable: installed,
    bundleId,
    metadata: { checkstack: { type: "backend", pluginId, engines } },
  };
}

/** A drizzle-shaped db whose every select resolves to the given rows. */
function dbReturning(rows: Row[]) {
  const result = Object.assign(Promise.resolve(rows), {
    limit: async () => rows,
    orderBy: async () => rows,
  });
  return {
    select: () => ({ from: () => ({ where: () => result }) }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  } as never;
}

async function boot({
  rows,
  hostVersion,
  registered,
}: {
  rows: Row[];
  hostVersion: string;
  registered: Array<{ name: string; plugin: BackendPlugin }>;
}): Promise<SkippedPlugin[]> {
  plugins.clear();
  for (const { name, plugin } of registered) plugins.set(name, plugin);
  const registry = new ServiceRegistry();
  registry.register(coreServices.logger, createMockLogger());
  registry.register(coreServices.queueManager, createMockQueueManager());
  registry.register(hostServices.eventBus, createMockEventBus() as never);
  registry.register(coreServices.rpcClient, { forPlugin: () => ({}) } as never);
  const skipped: SkippedPlugin[] = [];
  await loadPlugins({
    rootRouter: { route: () => {}, all: () => {}, newResponse: () => {} } as unknown as Hono,
    deps: createTestHostState({
      registry,
      db: dbReturning(rows),
      hostVersion,
      onPluginsSkipped: async (list) => {
        skipped.push(...list);
      },
    }),
  });
  return skipped;
}

describe("boot: engines is checked before any migration", () => {
  let root: string;
  let initialized: string[];

  beforeEach(() => {
    migrationCalls.length = 0;
    loadedModules.length = 0;
    initialized = [];
    root = fs.mkdtempSync(path.join(os.tmpdir(), "host-compat-"));
  });

  it("never migrates, imports or initializes an incompatible plugin, nor one that needs it", async () => {
    const alpha = pluginWithMigrations({
      root,
      pluginId: "alpha",
      provides: sharedService,
      initialized,
    });
    const beta = pluginWithMigrations({
      root,
      pluginId: "beta",
      deps: { shared: sharedService },
      initialized,
    });
    const gamma = pluginWithMigrations({ root, pluginId: "gamma", initialized });

    const skipped = await boot({
      hostVersion: "1.2.0",
      rows: [
        row({ name: "@acme/alpha", dir: alpha.dir, pluginId: "alpha", engines: "^2.0.0" }),
        row({ name: "@acme/beta", dir: beta.dir, pluginId: "beta", engines: "^1.0.0" }),
        row({ name: "@acme/gamma", dir: gamma.dir, pluginId: "gamma", engines: "^1.0.0" }),
      ],
      registered: [
        { name: "@acme/alpha", plugin: alpha.plugin },
        { name: "@acme/beta", plugin: beta.plugin },
        { name: "@acme/gamma", plugin: gamma.plugin },
      ],
    });

    // The incompatible plugin is never even imported.
    expect(loadedModules).not.toContain("@acme/alpha");
    // Only the compatible, independent plugin migrates and initializes. The
    // dependent (beta) is dropped before the migration pass too.
    expect(migrationCalls).toEqual(["plugin_gamma"]);
    expect(initialized).toEqual(["gamma"]);
    expect(skipped.map((p) => p.name)).toEqual(["@acme/alpha", "@acme/beta"]);
    expect(skipped[0]?.message).toContain("^2.0.0");
    expect(skipped[0]?.message).toContain("1.2.0");
  });

  it("drops the dependent through the same report, with its reason", async () => {
    const alpha = pluginWithMigrations({
      root,
      pluginId: "alpha",
      provides: sharedService,
      initialized,
    });
    const beta = pluginWithMigrations({
      root,
      pluginId: "beta",
      deps: { shared: sharedService },
      initialized,
    });
    const skipped = await boot({
      hostVersion: "1.2.0",
      rows: [
        row({ name: "@acme/alpha", dir: alpha.dir, pluginId: "alpha", engines: "^2.0.0" }),
        row({ name: "@acme/beta", dir: beta.dir, pluginId: "beta", engines: "^1.0.0" }),
      ],
      registered: [
        { name: "@acme/alpha", plugin: alpha.plugin },
        { name: "@acme/beta", plugin: beta.plugin },
      ],
    });
    expect(migrationCalls).toEqual([]);
    expect(skipped.map((p) => p.name)).toEqual(["@acme/alpha", "@acme/beta"]);
    expect(skipped[1]?.message).toContain("alpha");
    expect(skipped[1]?.code).toBe("CSP112");
  });

  it("migrates every plugin when all are compatible (and when none declares a range)", async () => {
    const alpha = pluginWithMigrations({ root, pluginId: "alpha", initialized });
    const gamma = pluginWithMigrations({ root, pluginId: "gamma", initialized });
    const skipped = await boot({
      hostVersion: "1.0.0-rc.2",
      rows: [
        row({ name: "@acme/alpha", dir: alpha.dir, pluginId: "alpha", engines: "^1.0.0" }),
        row({ name: "@acme/gamma", dir: gamma.dir, pluginId: "gamma" }),
      ],
      registered: [
        { name: "@acme/alpha", plugin: alpha.plugin },
        { name: "@acme/gamma", plugin: gamma.plugin },
      ],
    });
    expect(skipped).toEqual([]);
    expect(migrationCalls.toSorted()).toEqual(["plugin_alpha", "plugin_gamma"]);
  });

  it("drops a bundle whose sibling is incompatible", async () => {
    const alpha = pluginWithMigrations({ root, pluginId: "alpha", initialized });
    const gamma = pluginWithMigrations({ root, pluginId: "gamma", initialized });
    const skipped = await boot({
      hostVersion: "1.0.0",
      rows: [
        row({ name: "@acme/alpha", dir: alpha.dir, pluginId: "alpha", engines: "^2.0.0", bundleId: "b1" }),
        row({ name: "@acme/gamma", dir: gamma.dir, pluginId: "gamma", engines: "^1.0.0", bundleId: "b1" }),
      ],
      registered: [
        { name: "@acme/alpha", plugin: alpha.plugin },
        { name: "@acme/gamma", plugin: gamma.plugin },
      ],
    });
    expect(migrationCalls).toEqual([]);
    expect(skipped.map((p) => p.name).toSorted()).toEqual(["@acme/alpha", "@acme/gamma"]);
  });
});

describe("boot: a plugin that fails", () => {
  let root: string;
  let initialized: string[];

  beforeEach(() => {
    initialized = [];
    root = fs.mkdtempSync(path.join(os.tmpdir(), "boot-failure-"));
  });

  const boom = () => {
    throw new Error("it broke");
  };
  /** One plugin per phase, each failing in it. */
  const failing: Array<{ phase: string; code: string; plugin: BackendPlugin | undefined }> = [
    { phase: "export", code: "CSP101", plugin: undefined },
    {
      phase: "register",
      code: "CSP114",
      plugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "breaks-register" }),
        register(env) {
          env.registerInit({ deps: {}, init: async () => {} });
          env.registerInit({ deps: {}, init: async () => {} });
        },
      }),
    },
    {
      phase: "migration",
      code: "CSP108",
      plugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "breaks-migration" }),
        register: (env) => env.registerInit({ deps: {}, init: async () => {} }),
      }),
    },
    {
      phase: "init",
      code: "CSP109",
      plugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "breaks-init" }),
        register: (env) => env.registerInit({ deps: {}, init: async () => boom() }),
      }),
    },
    {
      phase: "afterPluginsReady",
      code: "CSP110",
      plugin: createBackendPlugin({
        metadata: testPluginMetadata({ pluginId: "breaks-ready" }),
        register: (env) =>
          env.registerInit({
            deps: {},
            init: async () => {},
            afterPluginsReady: async () => boom(),
          }),
      }),
    },
  ];

  const bootWith = ({
    phase,
    plugin,
    installed,
  }: {
    phase: string;
    plugin: BackendPlugin | undefined;
    installed: boolean;
  }) => {
    const good = pluginWithMigrations({ root, pluginId: "good", initialized });
    const dir = path.join(root, phase);
    fs.mkdirSync(path.join(dir, "drizzle"), { recursive: true });
    return boot({
      hostVersion: "1.0.0",
      rows: [
        row({ name: "@acme/bad", dir, pluginId: "bad", installed }),
        row({ name: "@acme/good", dir: good.dir, pluginId: "good" }),
      ],
      registered: [
        ...(plugin ? [{ name: "@acme/bad", plugin }] : []),
        { name: "@acme/good", plugin: good.plugin },
      ],
    });
  };

  for (const { phase, code, plugin } of failing) {
    it(`leaves out an installed one that fails in ${phase}, and starts the rest`, async () => {
      const skipped = await bootWith({ phase, plugin, installed: true });
      expect(skipped).toHaveLength(1);
      expect(skipped[0]).toMatchObject({ name: "@acme/bad", code });
      expect(initialized).toEqual(["good"]);
    });
  }

  it("stops for one that ships with the platform", async () => {
    for (const { phase, code, plugin } of failing.slice(1)) {
      await expect(bootWith({ phase, plugin, installed: false })).rejects.toThrow(`[${code}]`);
    }
  });

  it("leaves out both plugins of a circle, by name, and starts the rest", async () => {
    const other = createServiceRef<{ hello: () => string }>({ plugin: { pluginId: "beta" }, id: "shared" });
    const circle = (pluginId: string, provides: typeof other, needs: typeof other) =>
      createBackendPlugin({
        metadata: testPluginMetadata({ pluginId }),
        register(env) {
          env.registerService({ ref: provides, impl: { hello: () => "" } });
          env.registerInit({ deps: { needs }, init: async () => {} });
        },
      });
    const good = pluginWithMigrations({ root, pluginId: "good", initialized });
    const skipped = await boot({
      hostVersion: "1.0.0",
      rows: ["alpha", "beta", "good"].map((id) =>
        row({ name: `@acme/${id}`, dir: id === "good" ? good.dir : "", pluginId: id }),
      ),
      registered: [
        { name: "@acme/alpha", plugin: circle("alpha", sharedService, other) },
        { name: "@acme/beta", plugin: circle("beta", other, sharedService) },
        { name: "@acme/good", plugin: good.plugin },
      ],
    });
    expect(skipped.map(({ name }) => name).toSorted()).toEqual(["@acme/alpha", "@acme/beta"]);
    expect(skipped[0]?.message).toContain("alpha (needs service 'beta.shared') -> beta");
    expect(initialized).toEqual(["good"]);
  });
});
