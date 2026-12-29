import { describe, expect, it } from "bun:test";
import { defineResource, testPluginMetadata } from "@checkstack/common";
import { createExtensionPoint } from "./extension-point";
import {
  cacheBackendExtensionPoint,
  queueBackendExtensionPoint,
} from "./infrastructure-extension-points";
import { createPluginEnv, type PluginEnvSink } from "./plugin-env";
import type { BackendPluginRegistry } from "./plugin-system";
import { createServiceRef } from "./service-ref";

const unused = () => {
  throw new Error("not used by this test");
};

function sink(): PluginEnvSink {
  return {
    init: () => {},
    registerJob: unused,
    registerWorker: unused,
    onUserDeleted: unused,
    service: () => {},
    serviceFactory: () => {},
    getService: unused,
    extensionPoint: () => {},
    contributionHandle: () => ({}),
    accessRules: () => {},
    resource: () => ({ provide: () => {}, linksChanged: async () => {}, beforeLinksChange: async () => {}, beforeLeave: async () => {}, regrouped: async () => {} }),
    capabilities: () => {},
    settings: () => {},
    cleanup: () => {},
    readinessCheck: () => {},
    shutdownHook: () => {},
  };
}

/** Run `register` and hand back the env for what comes after it. */
async function envAfter({
  register,
  pluginId = "acme",
  firstParty,
}: {
  register?: (env: BackendPluginRegistry) => void;
  pluginId?: string;
  firstParty?: boolean;
}): Promise<BackendPluginRegistry> {
  const plugin = createPluginEnv({
    metadata: testPluginMetadata({ pluginId, firstParty }),
    sink: sink(),
  });
  await plugin.register({ register: (env) => register?.(env) });
  return plugin.env;
}

const declareInit = (env: BackendPluginRegistry) =>
  env.registerInit({ deps: {}, init: async () => {} });

describe("createPluginEnv", () => {
  it("refuses a second registerInit, naming the plugin", async () => {
    await expect(
      envAfter({
        register: (env) => {
          declareInit(env);
          declareInit(env);
        },
      }),
    ).rejects.toThrow("Plugin 'acme' called registerInit twice");
  });

  it("refuses to contribute from register()", async () => {
    const point = createExtensionPoint<object>({ plugin: { pluginId: "host" }, id: "things" });
    await expect(
      envAfter({ register: (env) => env.getExtensionPoint(point) }),
    ).rejects.toThrow(/register\(\) only declares.*\[CSP201\]/);
  });

  it("refuses to offer an extension point after register()", async () => {
    const env = await envAfter({});
    expect(() =>
      env.registerExtensionPoint({
        ref: createExtensionPoint<object>({ plugin: { pluginId: "acme" }, id: "things" }),
        create: () => ({}),
      }),
    ).toThrow("[CSP208]");
  });

  it("refuses a resource of another plugin", async () => {
    const theirs = defineResource({ plugin: testPluginMetadata({ pluginId: "theirs" }), id: "thing",
      label: "Thing",
      labelPlural: "Things",
      levels: { read: { description: "See." }, manage: { description: "Edit." } },
    } as never);
    await expect(
      envAfter({ register: (env) => void env.registerResource({ resource: theirs }) }),
    ).rejects.toThrow("owned by 'theirs'");
  });

  describe("service and extension point ids of a third-party plugin", () => {
    const register = (fullId: string) => (env: BackendPluginRegistry) => {
      const [pluginId, id] = fullId.split(".");
      env.registerService({
        ref: createServiceRef<object>({ plugin: { pluginId }, id }),
        impl: {},
      });
    };

    it("must start with its plugin id", async () => {
      await expect(
        envAfter({ firstParty: false, register: register("core.auth") }),
      ).rejects.toThrow("Plugin 'acme' cannot provide the service 'core.auth'");
      await envAfter({ firstParty: false, register: register("acme.store") });
      await expect(
        envAfter({
          firstParty: false,
          register: (env) =>
            env.registerExtensionPoint({
              ref: createExtensionPoint<object>({ plugin: { pluginId: "healthcheck" }, id: "extra" }),
              create: () => ({}),
            }),
        }),
      ).rejects.toThrow("cannot offer the extension point 'healthcheck.extra'");
    });

    it("are free for a built-in plugin, whose ids predate the rule", async () => {
      await envAfter({ firstParty: true, register: register("legacy.store") });
    });
  });

  describe("points whose contributors initialize first", () => {
    it("refuses a contribution that was not declared, and names the fix", async () => {
      const env = await envAfter({ register: declareInit });
      expect(() => env.getExtensionPoint(queueBackendExtensionPoint)).toThrow(
        /acme.*queue\.backend.*contributes.*core\.queueManager/,
      );
    });

    it("refuses one whose declaration names another point", async () => {
      const env = await envAfter({
        register: (registry) =>
          registry.registerInit({
            deps: {},
            contributes: [queueBackendExtensionPoint],
            init: async () => {},
          }),
      });
      expect(() => env.getExtensionPoint(cacheBackendExtensionPoint)).toThrow(
        "cache.backend",
      );
      expect(() => env.getExtensionPoint(queueBackendExtensionPoint)).not.toThrow();
    });
  });
});
