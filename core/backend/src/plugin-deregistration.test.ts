import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";
import { coreHooks } from "@checkstack/backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import type { HookUnsubscribe } from "@checkstack/backend-api";
import { PluginManager } from "./plugin-manager";
import { db } from "./db";

/**
 * Integration test for the originator/in-process split introduced in the
 * runtime plugin system, and for the package-name vs plugin-id contract.
 *
 * A runtime plugin registers EVERYTHING in-process under its METADATA plugin id
 * (`widget`), while uninstall starts from the npm PACKAGE name
 * (`@acme/widget-backend`). These tests deliberately use a package name that
 * differs from the id, so a teardown that looks things up by package name
 * leaves state behind and fails here.
 *
 * Key contract: `deregisterPluginInProcess` must NOT touch any persistent
 * state. It runs on every instance via the broadcast hook; the destructive
 * cleanup (drop schema, delete plugin_configs, delete plugin_artifacts,
 * delete plugins rows) only runs on the originator via `deletePluginData`.
 */

const PACKAGE = "@acme/widget-backend";
const PLUGIN_ID = "widget";

interface Emitted {
  hook: string;
  payload: unknown;
  local: boolean;
}

/** The private registries the tests seed and inspect. */
interface PluginManagerInternals {
  registry: {
    registerFactory: (ref: { id: string }, factory: () => unknown) => void;
  };
  cleanupHandlers: Map<string, Array<{ name: string; run: () => Promise<void> }>>;
  shutdownHooks: Map<string, unknown[]>;
  hookSubscriptions: Map<string, HookUnsubscribe[]>;
  pluginRpcRouters: Map<string, unknown>;
  pluginContractRegistry: Map<string, unknown>;
  pluginMetadataRegistry: Map<string, unknown>;
  pluginHttpHandlers: Map<string, unknown>;
  pluginJobs: Map<string, { deactivate: () => Promise<void> }>;
  loadedMetadataIds: Map<string, string>;
  registeredAccessRules: Array<{ id: string; pluginId: string }>;
  registeredCapabilities: Array<{ id: string; pluginId: string }>;
}

function internalsOf({
  pluginManager,
}: {
  pluginManager: PluginManager;
}): PluginManagerInternals {
  return pluginManager as unknown as PluginManagerInternals;
}

function rule({ pluginId, name }: { pluginId: string; name: string }) {
  return { id: `${pluginId}.${name}`, pluginId };
}

describe("deregisterPluginInProcess", () => {
  let pluginManager: PluginManager;
  let pm: PluginManagerInternals;
  let emitted: Emitted[];
  const originalSelect = db.select;

  /** Make the shared `plugins` row lookup return `row` (or nothing). */
  function setPluginRow({
    row,
  }: {
    row: { type: string; isUninstallable: boolean; metadataPluginId: string | null } | undefined;
  }) {
    const rows = row ? [row] : [];
    const where = Object.assign(Promise.resolve(rows), {
      limit: mock(() => Promise.resolve(rows)),
    });
    Object.assign(db, {
      select: mock(() => ({ from: mock(() => ({ where: mock(() => where) })) })),
    });
  }

  beforeEach(() => {
    pluginManager = new PluginManager();
    pm = internalsOf({ pluginManager });
    emitted = [];
    const bus = {
      emit: async ({
        hook,
        payload,
      }: {
        hook: { id: string };
        payload: unknown;
      }) => {
        emitted.push({ hook: hook.id, payload, local: false });
      },
      emitLocal: async ({
        hook,
        payload,
      }: {
        hook: { id: string };
        payload: unknown;
      }) => {
        emitted.push({ hook: hook.id, payload, local: true });
      },
      subscribe: async () => async () => {},
      shutdown: async () => {},
    };
    pm.registry.registerFactory(hostServices.eventBus, () => bus);
  });

  afterEach(() => {
    Object.assign(db, { select: originalSelect });
  });

  /** Seed every in-process registry for `pluginId`. */
  function seedPlugin({ pluginId }: { pluginId: string }) {
    const calls: string[] = [];
    pm.cleanupHandlers.set(pluginId, [
      {
        name: "cleanup-a",
        run: async () => {
          calls.push(`${pluginId}:cleanup-a`);
        },
      },
      {
        name: "cleanup-b",
        run: async () => {
          calls.push(`${pluginId}:cleanup-b`);
        },
      },
    ]);
    pm.shutdownHooks.set(pluginId, [{ name: "hook" }]);
    pm.hookSubscriptions.set(pluginId, [
      async () => {
        calls.push(`${pluginId}:unsubscribe`);
      },
    ]);
    pm.pluginRpcRouters.set(pluginId, { router: true });
    pm.pluginContractRegistry.set(pluginId, { contract: true });
    pm.pluginMetadataRegistry.set(pluginId, { pluginId });
    pm.pluginHttpHandlers.set(pluginId, () => {});
    pm.pluginJobs.set(pluginId, {
      deactivate: async () => {
        calls.push(`${pluginId}:jobs-stopped`);
      },
    });
    pm.registeredAccessRules.push(rule({ pluginId, name: "thing.read" }));
    pm.registeredCapabilities.push({ id: `${pluginId}.thingManage`, pluginId });
    return calls;
  }

  function hasState({ pluginId }: { pluginId: string }): boolean {
    return (
      pm.cleanupHandlers.has(pluginId) ||
      pm.shutdownHooks.has(pluginId) ||
      pm.hookSubscriptions.has(pluginId) ||
      pm.pluginRpcRouters.has(pluginId) ||
      pm.pluginContractRegistry.has(pluginId) ||
      pm.pluginMetadataRegistry.has(pluginId) ||
      pm.pluginHttpHandlers.has(pluginId) ||
      pm.pluginJobs.has(pluginId) ||
      pm.registeredAccessRules.some((r) => r.pluginId === pluginId) ||
      pm.registeredCapabilities.some((c) => c.pluginId === pluginId)
    );
  }

  it("tears down everything registered under the metadata id when given the package name (pod-local record)", async () => {
    const widgetCalls = seedPlugin({ pluginId: PLUGIN_ID });
    const otherCalls = seedPlugin({ pluginId: "catalog" });
    pm.loadedMetadataIds.set(PACKAGE, PLUGIN_ID);

    await pluginManager.deregisterPluginInProcess(PACKAGE);

    expect(hasState({ pluginId: PLUGIN_ID })).toBe(false);
    // LIFO cleanup, then the hook subscription and the jobs were stopped.
    expect(widgetCalls).toEqual([
      "widget:cleanup-b",
      "widget:cleanup-a",
      "widget:unsubscribe",
      "widget:jobs-stopped",
    ]);
    // Another plugin is untouched.
    expect(hasState({ pluginId: "catalog" })).toBe(true);
    expect(otherCalls).toEqual([]);
  });

  it("resolves the metadata id from the shared plugins row, with no pod-local record", async () => {
    seedPlugin({ pluginId: PLUGIN_ID });
    setPluginRow({
      row: { type: "plugin", isUninstallable: true, metadataPluginId: PLUGIN_ID },
    });

    await pluginManager.deregisterPluginInProcess("@acme/widget");

    expect(hasState({ pluginId: PLUGIN_ID })).toBe(false);
  });

  it("emits the package name and the metadata id on the lifecycle hooks", async () => {
    seedPlugin({ pluginId: PLUGIN_ID });
    pm.loadedMetadataIds.set(PACKAGE, PLUGIN_ID);
    setPluginRow({
      row: {
        type: "backend",
        isUninstallable: true,
        metadataPluginId: PLUGIN_ID,
      },
    });

    await pluginManager.deregisterPluginInProcess(PACKAGE);

    expect(emitted).toEqual([
      {
        hook: coreHooks.pluginDeregistering.id,
        local: true,
        payload: {
          packageName: PACKAGE,
          metadataPluginId: PLUGIN_ID,
          reason: "uninstall",
        },
      },
      {
        hook: coreHooks.pluginDeregistered.id,
        local: false,
        payload: {
          packageName: PACKAGE,
          metadataPluginId: PLUGIN_ID,
          hasFrontendRemote: false,
        },
      },
    ]);
  });

  it("tears nothing down for a package without a backend part and reports no metadata id", async () => {
    seedPlugin({ pluginId: PLUGIN_ID });
    setPluginRow({
      row: { type: "frontend", isUninstallable: true, metadataPluginId: null },
    });

    await pluginManager.deregisterPluginInProcess("@acme/widget-frontend");

    expect(hasState({ pluginId: PLUGIN_ID })).toBe(true);
    const deregistered = emitted.find(
      (e) => e.hook === coreHooks.pluginDeregistered.id,
    );
    expect(deregistered?.payload).toEqual({
      packageName: "@acme/widget-frontend",
      metadataPluginId: undefined,
      hasFrontendRemote: true,
    });
  });

  it("does not match registrations by the package name", async () => {
    // State keyed by the package name (the old, wrong key) is not the plugin's.
    pm.pluginRpcRouters.set(PACKAGE, { router: true });
    pm.loadedMetadataIds.set(PACKAGE, PLUGIN_ID);

    await pluginManager.deregisterPluginInProcess(PACKAGE);

    expect(pm.pluginRpcRouters.has(PACKAGE)).toBe(true);
  });

  it("does not invoke any artifact-store or destructive ops", async () => {
    const artifactStoreCalls: string[] = [];
    const fakeArtifactStore = {
      maxArtifactSize: 1,
      store: () => {
        artifactStoreCalls.push("store");
        return Promise.resolve({ artifactId: "x", contentHash: "x" });
      },
      fetch: () => {
        artifactStoreCalls.push("fetch");
        return Promise.resolve(undefined);
      },
      fetchById: () => {
        artifactStoreCalls.push("fetchById");
        return Promise.resolve(undefined);
      },
      delete: () => {
        artifactStoreCalls.push("delete");
        return Promise.resolve();
      },
      deleteByBundle: () => {
        artifactStoreCalls.push("deleteByBundle");
        return Promise.resolve();
      },
    };
    pm.registry.registerFactory(
      { id: "core.pluginArtifactStore" },
      () => fakeArtifactStore,
    );

    seedPlugin({ pluginId: PLUGIN_ID });
    pm.loadedMetadataIds.set(PACKAGE, PLUGIN_ID);
    await pluginManager.deregisterPluginInProcess(PACKAGE);

    expect(artifactStoreCalls).toEqual([]);
    expect(db.execute).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("handler errors do not block subsequent cleanup or remove-from-registry", async () => {
    const goodHandler = mock(async () => {});
    const badHandler = mock(async () => {
      throw new Error("intentional");
    });

    pm.cleanupHandlers.set(PLUGIN_ID, [
      { name: "good", run: goodHandler },
      { name: "bad", run: badHandler },
    ]);
    pm.pluginRpcRouters.set(PLUGIN_ID, {});
    pm.loadedMetadataIds.set(PACKAGE, PLUGIN_ID);

    await pluginManager.deregisterPluginInProcess(PACKAGE);

    expect(badHandler).toHaveBeenCalled();
    expect(goodHandler).toHaveBeenCalled();
    // Even though one handler threw, the in-memory state was cleared:
    expect(pm.pluginRpcRouters.has(PLUGIN_ID)).toBe(false);
    expect(pm.cleanupHandlers.has(PLUGIN_ID)).toBe(false);
  });
});

describe("deletePluginData", () => {
  const originalSelect = db.select;

  afterEach(() => {
    Object.assign(db, { select: originalSelect });
  });

  function setPackageRows({
    rows,
  }: {
    rows: Array<{
      name: string;
      type: string;
      metadataPluginId: string | null;
    }>;
  }) {
    const where = Object.assign(Promise.resolve(rows), {
      limit: mock(() => Promise.resolve(rows)),
    });
    Object.assign(db, {
      select: mock(() => ({ from: mock(() => ({ where: mock(() => where) })) })),
    });
  }

  function dropSchemaStatements(): string[] {
    const execute = db.execute as unknown as {
      mock: { calls: Array<[{ queryChunks: unknown[] }]> };
    };
    return execute.mock.calls.map(([query]) =>
      JSON.stringify(query.queryChunks),
    );
  }

  it("drops plugin_<metadata id>, not a schema named after the package", async () => {
    const pluginManager = new PluginManager();
    const artifactDeletes: string[] = [];
    internalsOf({ pluginManager }).registry.registerFactory(
      { id: "core.pluginArtifactStore" },
      () => ({
        delete: async ({ pluginName }: { pluginName: string }) => {
          artifactDeletes.push(pluginName);
        },
        deleteByBundle: async () => {},
      }),
    );
    setPackageRows({
      rows: [
        { name: "@acme/widget", type: "plugin", metadataPluginId: "widget" },
      ],
    });
    (db.execute as unknown as { mockClear: () => void }).mockClear();

    await pluginManager.deletePluginData({
      packageNames: ["@acme/widget"],
      deleteSchema: true,
      deleteConfigs: true,
    });

    const statements = dropSchemaStatements();
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain("plugin_widget");
    expect(statements[0]).not.toContain("acme");
    // Package-level artifacts are still removed by package name.
    expect(artifactDeletes).toEqual(["@acme/widget"]);
  });

  it("drops one schema for a three-package bundle (only the backend package has an id)", async () => {
    const pluginManager = new PluginManager();
    internalsOf({ pluginManager }).registry.registerFactory(
      { id: "core.pluginArtifactStore" },
      () => ({ delete: async () => {}, deleteByBundle: async () => {} }),
    );
    setPackageRows({
      rows: [
        { name: "@acme/widget-common", type: "common", metadataPluginId: null },
        {
          name: "@acme/widget-backend",
          type: "backend",
          metadataPluginId: "widget",
        },
        {
          name: "@acme/widget-frontend",
          type: "frontend",
          metadataPluginId: null,
        },
      ],
    });
    (db.execute as unknown as { mockClear: () => void }).mockClear();

    await pluginManager.deletePluginData({
      packageNames: [
        "@acme/widget-common",
        "@acme/widget-backend",
        "@acme/widget-frontend",
      ],
      bundleId: "bundle-1",
      deleteSchema: true,
      deleteConfigs: false,
    });

    const statements = dropSchemaStatements();
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain("plugin_widget");
  });

  it("keeps the schema when the user chose not to delete data", async () => {
    const pluginManager = new PluginManager();
    internalsOf({ pluginManager }).registry.registerFactory(
      { id: "core.pluginArtifactStore" },
      () => ({ delete: async () => {}, deleteByBundle: async () => {} }),
    );
    setPackageRows({
      rows: [
        { name: "@acme/widget", type: "plugin", metadataPluginId: "widget" },
      ],
    });
    (db.execute as unknown as { mockClear: () => void }).mockClear();

    await pluginManager.deletePluginData({
      packageNames: ["@acme/widget"],
      deleteSchema: false,
      deleteConfigs: false,
    });

    expect(dropSchemaStatements()).toEqual([]);
  });
});
