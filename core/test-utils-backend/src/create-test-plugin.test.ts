import { describe, expect, it } from "bun:test";
import {
  coreServices,
  createBackendPlugin,
  createExtensionPoint,
  createServiceRef,
  implementContract,
  optional,
} from "@checkstack/backend-api";
import {
  createClientDefinition,
  defineResource,
  proc,
  type PluginMetadata,
  testPluginMetadata,
  defineHook,
} from "@checkstack/common";
import { z } from "zod";
import { callRouter, callRouterError, teamPrincipal, userPrincipal } from "./call-router";
import { createTestPlugin, provideService, stubExtensionPoint } from "./create-test-plugin";
import { createMockRpcClient, mockApi } from "./mock-rpc-client";

// ---- a small plugin under test -------------------------------------------

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "widgets" });
const widgetResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});

const widgetContract = {
  getWidget: proc({
    ai: { label: "Test tool", effect: "read", description: "Get one widget by id." },
    userType: "user",
    access: [widgetResource.rules.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: z.string().max(36) }))
    .output(z.object({ id: z.string(), name: z.string() })),
  deleteWidget: proc({
    ai: { label: "Test tool", effect: "destructive", description: "Delete a widget by id." },
    userType: "user",
    access: [widgetResource.rules.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: z.string().max(36) }))
    .output(z.object({ deleted: z.boolean() })),
};

function createWidgetRouter() {
  const os = implementContract(widgetContract);
  return os.router({
    getWidget: os.getWidget.handler(async ({ input }) => ({
      id: input.id,
      name: `widget-${input.id}`,
    })),
    deleteWidget: os.deleteWidget.handler(async () => ({ deleted: true })),
  });
}
type WidgetRouter = ReturnType<typeof createWidgetRouter>;

const OtherApi = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "other" }), contract: {
    ping: proc({
      docs: { summary: "Backend-only call", description: "Used by the test." },
      operationType: "query",
      userType: "service",
      access: [],
    }).output(z.object({ pong: z.string() })),
  } });

interface WidgetsExtensionPoint {
  addKind(kind: { id: string }): void;
}
const widgetKindExtensionPoint =
  createExtensionPoint<WidgetsExtensionPoint>({ plugin: { pluginId: "widgets" }, id: "kinds" });
const someOtherPoint = createExtensionPoint<{ announce(id: string): void }>({ plugin: { pluginId: "elsewhere" }, id: "announce" }
);
const userCreated = defineHook({
  plugin: { pluginId: "widgets" },
  id: "test.userCreated",
  payload: z.object({ userId: z.string() }),
});

const widgetsPlugin = createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const kinds: Array<{ id: string }> = [];
    env.registerExtensionPoint({
      ref: widgetKindExtensionPoint,
      create: () => ({
      addKind: (kind) => kinds.push(kind),
    }),
    });
    env.registerResource({ resource: widgetResource });
    env.registerJob({
      id: "sweep",
      label: "Run sweep",
      intervalSeconds: 60,
      run: async ({ logger }) => {
        logger.info("sweeping");
      },
    });
    env.registerCleanup({ name: "noop", run: async () => {} });

    env.registerInit({
      deps: { logger: coreServices.logger, rpc: coreServices.rpc },
      clients: { other: OtherApi, optionalOther: optional(OtherApi) },
      init: async ({ logger, rpc, clients }) => {
        env.getExtensionPoint(someOtherPoint).announce("widgets");
        rpc.registerRouter({ router: createWidgetRouter(), contract: widgetContract });
        const pong = await clients.other.ping();
        logger.info(`other said ${pong.pong}`);
        return { startedWith: clients.optionalOther === undefined ? "alone" : "together" };
      },
      afterPluginsReady: async ({ initResult, onHook, emitHook }) => {
        onHook({
          hook: userCreated,
          listener: async ({ userId }) => {
            await emitHook({
              hook: userCreated,
              payload: { userId: `${userId}:seen` },
            });
          },
          options: { mode: "broadcast" },
        });
        await emitHook({
          hook: userCreated,
          payload: { userId: initResult.startedWith },
        });
      },
    });
  },
});

// ---- tests ---------------------------------------------------------------

describe("createTestPlugin", () => {
  it("captures what register() declared before init runs", () => {
    const t = createTestPlugin({ plugin: widgetsPlugin });

    expect(t.metadata.pluginId).toBe("widgets");
    expect(t.accessRules.map((rule) => rule.id)).toEqual(
      Object.values(widgetResource.rules).map((rule) => rule.id),
    );
    expect(t.jobs.map((job) => job.id)).toEqual(["sweep"]);
    expect(t.ownedExtensionPoints).toEqual(["widgets.kinds"]);
    expect(t.cleanups).toHaveLength(1);
    expect(t.initDeclaration).toEqual({
      deps: ["logger", "rpc"],
      clients: ["other", "optionalOther"],
      hasSchema: false,
      contributes: [],
      hasAfterPluginsReady: true,
    });
    expect(t.routers).toHaveLength(0); // the router registers in init
  });

  it("runs init against fakes, capturing the router and contributions", async () => {
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
    });

    const result = await t.init();

    expect(result).toEqual({ startedWith: "together" });
    expect(t.routers).toHaveLength(1);
    expect(t.routers[0]?.contract).toBe(widgetContract);
    expect(t.contributionsTo(someOtherPoint)).toEqual([
      { extensionPoint: "elsewhere.announce", method: "announce", args: ["widgets"] },
    ]);
  });

  it("an optional client of an absent plugin is undefined", async () => {
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
      absentPlugins: ["other"],
    });
    // Only the `optional(...)` entry of an absent plugin goes missing.
    expect(await t.init()).toEqual({ startedWith: "alone" });
  });

  it("names the procedure a test forgot to mock", async () => {
    const t = createTestPlugin({ plugin: widgetsPlugin });
    await expect(t.init()).rejects.toThrow(/did not mock other\.ping/);
  });

  it("runs afterPluginsReady with initResult and routes hooks", async () => {
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
    });

    await t.boot();
    await t.fireHook({ hook: userCreated, payload: { userId: "u1" } });

    expect(t.emittedHooks).toEqual([
      { hook: userCreated.id, payload: { userId: "together" } },
      { hook: userCreated.id, payload: { userId: "u1:seen" } },
    ]);
  });

  it("runs a registered job with the plugin logger", async () => {
    const t = createTestPlugin({ plugin: widgetsPlugin });
    await t.runJob({ id: "sweep" });
    const logger = t.services.get(coreServices.logger);
    expect(logger.info).toHaveBeenCalledWith("sweeping");
    await expect(t.runJob({ id: "missing" })).rejects.toThrow(/no job missing/);
  });

  it("lets a test contribute to an extension point the plugin owns", () => {
    const t = createTestPlugin({ plugin: widgetsPlugin });
    const handle = t.extensionPointHandle({
      ref: widgetKindExtensionPoint,
      contributor: testPluginMetadata({ pluginId: "gadgets" }),
    });
    expect(() => handle.addKind({ id: "gizmo" })).not.toThrow();
    expect(() =>
      t.extensionPointHandle({ ref: someOtherPoint }),
    ).toThrow(/did not register the extension point/);
  });

  it("uses a stubbed extension point handle and records the call", async () => {
    const calls: string[] = [];
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
      extensionPoints: [
        stubExtensionPoint(someOtherPoint, { announce: (id) => calls.push(id) }),
      ],
    });
    await t.init();
    expect(calls).toEqual(["widgets"]);
  });

  it("fails clearly when a service the plugin uses was not provided", async () => {
    const plugin = createBackendPlugin({
      metadata: testPluginMetadata({ pluginId: "needs-secrets" }),
      register(env) {
        env.registerInit({
          deps: { locks: coreServices.advisoryLock },
          init: async ({ locks }) => {
            await locks.tryAcquire("k");
          },
        });
      },
    });
    const strict = createTestPlugin({ plugin });
    await expect(strict.init()).rejects.toThrow(/did not provide core\.advisoryLock/);

    const lenient = createTestPlugin({ plugin, unprovidedServices: "record" });
    await expect(lenient.init()).resolves.toBeUndefined();
  });

  it("gives the plugin a working cache", async () => {
    let read: unknown;
    const plugin = createBackendPlugin({
      metadata: testPluginMetadata({ pluginId: "uses-cache" }),
      register(env) {
        env.registerInit({
          deps: { cache: coreServices.cacheManager },
          init: async ({ cache }) => {
            await cache.getProvider().set({ key: "a", value: 1 });
            read = await cache.getProvider().get({ key: "a" });
          },
        });
      },
    });
    await createTestPlugin({ plugin }).init();
    expect(read).toBe(1);
  });

  it("hands a plugin that declares a schema its database, like the host", async () => {
    const database = { marker: "the test db" };
    const plugin = createBackendPlugin({
      metadata: testPluginMetadata({ pluginId: "with-schema" }),
      register(env) {
        env.registerInit({
          schema: { items: {} },
          deps: { logger: coreServices.logger },
          init: async ({ database: db }) => db,
        });
      },
    });
    const t = createTestPlugin({ plugin, database });
    expect(await t.init()).toBe(database);
  });

  it("lets a test replace a default service", async () => {
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
      services: [
        provideService(coreServices.rpcClient, createMockRpcClient([
          mockApi(OtherApi, { ping: async () => ({ pong: "custom" }) }),
        ])),
      ],
    });
    await t.init();
    expect(t.services.get(coreServices.logger).info).toHaveBeenCalledWith(
      "other said hi",
    );
  });

  it("fails when registerInit was called twice", () => {
    const plugin = createBackendPlugin({
      metadata: testPluginMetadata({ pluginId: "twice" }),
      register(env) {
        env.registerInit({ deps: {}, init: async () => {} });
        env.registerInit({ deps: {}, init: async () => {} });
      },
    });
    expect(() => createTestPlugin({ plugin })).toThrow(/called registerInit twice/);
  });
});

describe("callRouter through a registered router", () => {
  async function widgets() {
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
    });
    await t.init();
    return t.routerAt<WidgetRouter>();
  }

  it("rejects a user without the rule", async () => {
    const router = await widgets();
    const error = await callRouterError({
      procedure: router.getWidget,
      input: { id: "w1" },
      as: userPrincipal({ rules: [] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });

  it("admits a user holding the global rule", async () => {
    const router = await widgets();
    const output = await callRouter({
      procedure: router.getWidget,
      input: { id: "w1" },
      as: userPrincipal({ rules: [widgetResource.rules.read.qualifiedId] }),
    });
    expect(output).toEqual({ id: "w1", name: "widget-w1" });
  });

  it("admits a team grant on the object and no other", async () => {
    const router = await widgets();
    const as = teamPrincipal({
      grants: [{ objectType: widgetResource.type, objectId: "w1", role: "viewer" }],
    });
    await expect(
      callRouter({ procedure: router.getWidget, input: { id: "w1" }, as }),
    ).resolves.toEqual({ id: "w1", name: "widget-w1" });
    const error = await callRouterError({
      procedure: router.getWidget,
      input: { id: "w2" },
      as,
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });

  it("a viewer grant does not allow manage, an editor grant does", async () => {
    const t = createTestPlugin({
      plugin: widgetsPlugin,
      apis: [mockApi(OtherApi, { ping: async () => ({ pong: "hi" }) })],
    });
    await t.init();
    const router = t.routerAt<WidgetRouter>();
    const grant = (role: "viewer" | "editor") =>
      teamPrincipal({
        grants: [{ objectType: widgetResource.type, objectId: "w1", role }],
      });

    expect(
      await callRouterError({
        procedure: router.deleteWidget,
        input: { id: "w1" },
        as: grant("viewer"),
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    await expect(
      callRouter({
        procedure: router.deleteWidget,
        input: { id: "w1" },
        as: grant("editor"),
      }),
    ).resolves.toEqual({ deleted: true });
  });

  it("fails the test when a call that must fail succeeds", async () => {
    const router = await widgets();
    await expect(
      callRouterError({
        procedure: router.getWidget,
        input: { id: "w1" },
        as: userPrincipal({ rules: ["*"] }),
      }),
    ).rejects.toThrow(/Expected the call to fail/);
  });
});

describe("createTestPlugin: bound service factories", () => {
  it("records a service the plugin binds per consumer, built for the plugin under test", async () => {
    const boundRef = createServiceRef<{ owner: string }>({ plugin: { pluginId: "widgets" }, id: "bound" });
    const plugin = createBackendPlugin({
      metadata: pluginMetadata,
      register(env) {
        env.registerServiceFactory({
          ref: boundRef,
          factory: ({ consumer }) => ({ owner: consumer.pluginId }),
        });
      },
    });
    const t = createTestPlugin({ plugin });
    await t.registered;
    expect(t.providedServices.map((service) => service.ref.id)).toEqual(["widgets.bound"]);
    expect(t.providedServices[0]?.impl).toEqual({ owner: "widgets" });
  });
});
