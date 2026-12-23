import { describe, expect, it } from "bun:test";
import {
  coreServices,
  createBackendPlugin,
  implementContract,
} from "@checkstack/backend-api";
import {
  defineResource,
  defineSettings,
  proc,
  type PluginMetadata, testPluginMetadata } from "@checkstack/common";
import { z } from "zod";
import {
  anonymousPrincipal,
  applicationPrincipal,
  callRouter,
  callRouterError,
  servicePrincipal,
  teamPrincipal,
  userPrincipal,
} from "./call-router";
import { createTestPlugin } from "./create-test-plugin";

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "gadgets" });
const gadgetResource = defineResource({
  plugin: pluginMetadata,
  id: "gadget",
  label: "Gadget",
  labelPlural: "Gadgets",
  levels: {
    read: { description: "View gadgets" },
    manage: { description: "Edit gadgets" },
  },
});
const themeSettings = defineSettings({
  id: "gadgets.theme",
  version: 1,
  schema: z.object({ color: z.string() }),
  default: { color: "blue" },
});

const gadgetContract = {
  listPublic: proc({
    ai: { title: "Test tool", effect: "read", description: "List gadgets visible to anyone." },
    userType: "public",
    access: [gadgetResource.rules.read],
    instanceAccess: { by: "global" },
  }).output(z.object({ who: z.string() })),
  createGadget: proc({
    ai: { title: "Test tool", effect: "mutate", description: "Create a gadget." },
    userType: "authenticated",
    access: [gadgetResource.rules.manage],
    instanceAccess: { by: "create" },
  })
    .input(z.object({ name: z.string().max(100), teamId: z.string().max(36).optional() }))
    .output(z.object({ name: z.string() })),
  userOnly: proc({
    ai: { title: "Test tool", effect: "read", description: "A call for signed-in people only." },
    userType: "user",
    access: [],
  }).output(z.object({ ok: z.boolean() })),
  serviceOnly: proc({
    docs: { summary: "Backend-only call", description: "Used by the test." },
    operationType: "query",
    userType: "service",
    access: [],
  }).output(z.object({ ok: z.boolean() })),
};

function createGadgetRouter() {
  const os = implementContract(gadgetContract);
  return os.router({
    listPublic: os.listPublic.handler(async ({ context }) => ({
      who: context.user?.type ?? "anonymous",
    })),
    createGadget: os.createGadget.handler(async ({ input }) => input),
    userOnly: os.userOnly.handler(async () => ({ ok: true })),
    serviceOnly: os.serviceOnly.handler(async () => ({ ok: true })),
  });
}
type GadgetRouter = ReturnType<typeof createGadgetRouter>;

const gadgetsPlugin = createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const registration = env.registerResource({ resource: gadgetResource });
    env.registerSettings({ definition: themeSettings });
    env.onUserDeleted({
      handler: async ({ userId, tx }) => {
      void tx;
      void userId;
    },
    });
    env.registerInit({
      deps: { rpc: coreServices.rpc, settings: coreServices.settings },
      init: async ({ rpc, settings }) => {
        registration.provide({
          resolver: { resolve: async () => new Map(), search: async () => ({ items: [] }) },
        });
        const worker = env.registerWorker({
          id: "assemble",
          label: "Run assemble",
          staleAfterSeconds: "never", payload: z.object({ gadgetId: z.string() }),
          handler: async ({ data: { gadgetId } }) => {
            const theme = await settings.get(themeSettings);
            void gadgetId;
            void theme;
          },
        });
        await worker.enqueue({ data: { gadgetId: "g1" } });
        rpc.registerRouter({ router: createGadgetRouter(), contract: gadgetContract, version: 1 });
        return undefined;
      },
    });
  },
});

describe("createTestPlugin registrations", () => {
  it("captures settings, resources and the access rules a resource brings", async () => {
    const t = createTestPlugin({ plugin: gadgetsPlugin });
    await t.init();

    expect(t.settings.map((entry) => entry.definition.id)).toEqual([
      "gadgets.theme",
    ]);
    expect(t.resources).toHaveLength(1);
    expect(t.resources[0]?.runtime?.resolver).toBeDefined();
    expect(t.accessRules.map((rule) => rule.id)).toEqual(
      Object.values(gadgetResource.rules).map((rule) => rule.id),
    );
    expect(t.routers[0]?.version).toBe(1);
  });

  it("captures workers with the persisted names and what was enqueued", async () => {
    const t = createTestPlugin({ plugin: gadgetsPlugin });
    await t.init();

    expect(t.workers).toHaveLength(1);
    expect(t.workers[0]?.names).toEqual({
      queue: "gadgets-assemble",
      group: "gadgets-assemble-worker",
      jobId: "gadgets-assemble",
    });
    expect(t.workers[0]?.enqueued).toEqual([{ gadgetId: "g1" }]);
  });

  it("runs a worker handler against the in-memory settings store", async () => {
    const t = createTestPlugin({ plugin: gadgetsPlugin });
    await t.init();
    await expect(
      t.runWorker({ id: "assemble", data: { gadgetId: "g1" } }),
    ).resolves.toBeUndefined();
    await expect(
      t.runWorker({ id: "missing", data: {} }),
    ).rejects.toThrow(/no worker missing/);
    // The payload schema is enforced the way the host enforces it.
    await expect(
      t.runWorker({ id: "assemble", data: { gadgetId: 7 } }),
    ).rejects.toThrow(/does not match its payload schema/);

    const settings = t.services.get(coreServices.settings);
    expect(await settings.get(themeSettings)).toEqual({ color: "blue" });
    await settings.set({ def: themeSettings, value: { color: "red" } });
    expect(await settings.get(themeSettings)).toEqual({ color: "red" });
  });

  it("runs the registered onUserDeleted handler", async () => {
    const t = createTestPlugin({ plugin: gadgetsPlugin });
    await expect(t.deleteUser({ userId: "u1" })).resolves.toBeUndefined();
  });
});

describe("principals", () => {
  async function router() {
    const t = createTestPlugin({ plugin: gadgetsPlugin });
    await t.init();
    return t.routerAt<GadgetRouter>();
  }

  it("anonymous reaches a public procedure only with the anonymous rule", async () => {
    const r = await router();
    const denied = await callRouterError({
      procedure: r.listPublic,
      input: undefined,
      as: anonymousPrincipal(),
    });
    expect(denied).toMatchObject({ code: "FORBIDDEN" });

    const allowed = await callRouter({
      procedure: r.listPublic,
      input: undefined,
      as: anonymousPrincipal({ rules: [gadgetResource.rules.read.qualifiedId] }),
    });
    expect(allowed).toEqual({ who: "anonymous" });
  });

  it("a user-only procedure rejects a service and an application", async () => {
    const r = await router();
    for (const as of [servicePrincipal(), applicationPrincipal()]) {
      expect(
        await callRouterError({
          procedure: r.userOnly,
          input: undefined,
          as,
        }),
      ).toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      callRouter({
        procedure: r.userOnly,
        input: undefined,
        as: userPrincipal(),
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("a service-only procedure admits a service and rejects a user", async () => {
    const r = await router();
    await expect(
      callRouter({
        procedure: r.serviceOnly,
        input: undefined,
        as: servicePrincipal(),
      }),
    ).resolves.toEqual({ ok: true });
    expect(
      await callRouterError({
        procedure: r.serviceOnly,
        input: undefined,
        as: userPrincipal({ rules: ["*"] }),
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });

  it("an application holding the rule can create, one without cannot", async () => {
    const r = await router();
    const input = { name: "g" };
    await expect(
      callRouter({
        procedure: r.createGadget,
        input,
        as: applicationPrincipal({
          rules: [gadgetResource.rules.manage.qualifiedId],
        }),
      }),
    ).resolves.toEqual(input);
    expect(
      await callRouterError({
        procedure: r.createGadget,
        input,
        as: applicationPrincipal(),
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });

  it("a team with a type-level creator grant can create without a global rule", async () => {
    const r = await router();
    const input = { name: "g" };
    expect(
      await callRouterError({
        procedure: r.createGadget,
        input,
        as: teamPrincipal(),
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    await expect(
      callRouter({
        procedure: r.createGadget,
        input,
        as: teamPrincipal({ creates: [gadgetResource.type] }),
      }),
    ).resolves.toEqual(input);
  });
});
