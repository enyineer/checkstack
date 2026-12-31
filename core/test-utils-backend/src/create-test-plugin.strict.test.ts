import { describe, expect, it } from "bun:test";
import {
  createBackendPlugin,
  createExtensionPoint,
  type AfterPluginsReadyContext,
  type BackendPluginRegistry,
} from "@checkstack/backend-api";
import { defineHook, testPluginMetadata } from "@checkstack/common";
import { z } from "zod";
import { createTestPlugin } from "./create-test-plugin";

/**
 * What a real instance refuses, a unit test refuses: a plugin whose tests are
 * green must start.
 */
interface Handle {
  register(definition: { id: string; config?: { schema: z.ZodType } }): void;
}

const point = createExtensionPoint<Handle>({
  plugin: { pluginId: "host" },
  id: "thing",
  contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
});

const metadata = testPluginMetadata({ pluginId: "acme" });

function pluginWith({
  register = () => {},
  init = () => {},
}: {
  register?: (env: BackendPluginRegistry) => void;
  init?: (handle: Handle) => void;
}) {
  return createBackendPlugin({
    metadata,
    register(env) {
      register(env);
      env.registerInit({
        deps: {},
        init: async () => init(env.getExtensionPoint(point)),
      });
    },
  });
}

const contributing = (init: (handle: Handle) => void) =>
  createTestPlugin({ plugin: pluginWith({ init }), firstParty: false });

describe("createTestPlugin refuses what the host refuses", () => {
  it("a contribution without an id, and the same id twice", async () => {
    await expect(contributing((h) => h.register({ id: "" })).init()).rejects.toThrow("is empty");
    await expect(
      contributing((h) => {
        h.register({ id: "a" });
        h.register({ id: "a" });
      }).init(),
    ).rejects.toThrow("registered it twice");
  });

  it("an unbounded config and a misspelled method", async () => {
    await expect(
      contributing((h) =>
        h.register({ id: "a", config: { schema: z.object({ url: z.string() }) } }),
      ).init(),
    ).rejects.toThrow("string without .max()");
    await expect(
      contributing((h) => (h as unknown as { registr: (d: unknown) => void }).registr({ id: "a" })).init(),
    ).rejects.toThrow("which has no such method. Available: register");
  });

  it("two jobs with one id and a cron pattern that does not parse", () => {
    const jobs = (...crons: string[]) =>
      createTestPlugin({
        plugin: pluginWith({
          register: (env) => {
            for (const cron of crons) env.registerJob({ id: "tick", label: "Tick", cron, run: async () => {} });
          },
        }),
      });
    expect(() => jobs("0 * * * *", "5 * * * *")).toThrow("'tick' twice");
    expect(() => jobs("not a cron")).toThrow('invalid cron pattern "not a cron"');
    expect(jobs("0 * * * *").jobs).toHaveLength(1);
  });

  it("a hook payload its schema refuses, on both ends", async () => {
    const hook = defineHook({
      plugin: { pluginId: "acme" },
      id: "thing.changed",
      payload: z.object({ id: z.string().max(5) }),
    });
    const received: unknown[] = [];
    const plugin = createBackendPlugin({
      metadata,
      register(env) {
        env.registerInit({
          deps: {},
          init: async () => {},
          afterPluginsReady: async ({ onHook, emitHook }) => {
            onHook({
              hook,
              listener: async (payload) => void received.push(payload),
              options: { mode: "work-queue", workerGroup: "things", staleAfterSeconds: "never" },
            });
            await emitHook({ hook, payload: { id: "far too long" } });
          },
        });
      },
    });
    const t = createTestPlugin({ plugin });
    await expect(t.boot()).rejects.toThrow('Payload of hook "acme.thing.changed"');
    await expect(
      t.fireHook({ hook, payload: { id: 5 } as unknown as { id: string } }),
    ).rejects.toThrow("does not match its schema");
    await t.fireHook({ hook, payload: { id: "ok" } });
    expect(received).toEqual([{ id: "ok" }]);
  });

  it("two subscriptions of one worker group, and a hook of another plugin", async () => {
    const own = defineHook({ plugin: { pluginId: "acme" }, id: "thing.changed", payload: z.object({}) });
    const foreign = defineHook({ plugin: { pluginId: "catalog" }, id: "system.created", payload: z.object({}) });
    const boot = (
      afterPluginsReady: (context: AfterPluginsReadyContext) => Promise<void>,
    ) =>
      createTestPlugin({
        firstParty: false,
        plugin: createBackendPlugin({
          metadata,
          register(env) {
            env.registerInit({ deps: {}, init: async () => {}, afterPluginsReady });
          },
        }),
      }).boot();
    const subscription = {
      hook: own,
      listener: async () => {},
      options: { mode: "work-queue", workerGroup: "sync", staleAfterSeconds: "never" },
    } as const;

    await expect(
      boot(async ({ onHook }) => {
        onHook(subscription);
        onHook(subscription);
      }),
    ).rejects.toThrow("Duplicate workerGroup 'sync'");
    await expect(
      boot(async ({ emitHook }) => emitHook({ hook: foreign, payload: {} })),
    ).rejects.toThrow("cannot emit the hook 'catalog.system.created'");
  });
});
