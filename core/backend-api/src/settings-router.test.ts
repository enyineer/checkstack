import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import { SECRET_CLEAR_SENTINEL, defineAccessRule, defineSettings, secret, testPluginMetadata } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import { createSettingsRouter } from "./settings-router";
import { createSettingsService } from "./settings-service";
import type { ConfigService } from "./config-service";
import { createMockRpcContext } from "./internal-test-context";

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "demo" });
const manageRule = defineAccessRule({
  plugin: pluginMetadata, label: "Demo", labelPlural: "Demos",
  resource: "demo",
  level: "manage",
  description: "Manage demo",
});

const demoSettings = defineSettings({
  id: "demo.settings",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false),
    days: z.number().int().min(1).max(30).default(7),
    token: secret().optional(),
  }),
  default: { enabled: false, days: 7 },
  access: manageRule,
  names: { get: "getDemo", update: "setDemo" },
  ai: { get: { title: "Get settings", description: "Get the demo settings." }, update: { title: "Update settings", description: "Change the demo settings." } },
});

const nestedSettings = defineSettings({
  id: "demo.nested",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(true),
    days: z.number().int().min(1).max(30).default(7),
    home: z
      .object({
        enabled: z.boolean().default(true),
        hidden: z.array(z.string()).default([]),
      })
      .default({ enabled: true, hidden: [] }),
  }),
  default: { enabled: true, days: 7, home: { enabled: true, hidden: [] } },
  access: manageRule,
  names: { get: "getNested", update: "setNested" },
  ai: { get: { title: "Get settings", description: "Get it." }, update: { title: "Update settings", description: "Change it." } },
});

function memoryConfig() {
  const store = new Map<string, unknown>();
  const config: ConfigService = {
    async get({ id }) {
      return store.get(id) as never;
    },
    async getRedacted({ id }) {
      const value = store.get(id) as Record<string, unknown> | undefined;
      if (!value) return undefined;
      const { token: _token, ...rest } = value;
      return rest as never;
    },
    async getMany({ entries }) {
      return new Map(
        entries.flatMap(({ id }) => (store.has(id) ? [[id, store.get(id)] as const] : [])),
      ) as never;
    },
    async set({ id, data }) {
      store.set(id, data);
    },
    async delete({ id }) {
      store.delete(id);
    },
    async list() {
      return [];
    },
  } as ConfigService;
  return { config, store };
}

const context = createMockRpcContext({
  user: { type: "user", id: "u1", accessRules: ["*"], roles: ["admin"] } as never,
});

describe("createSettingsRouter", () => {
  it("serves the default for a never-saved row and hides secrets", async () => {
    const { config, store } = memoryConfig();
    const router = createSettingsRouter({
      definition: demoSettings,
      getSettings: async () => createSettingsService({ config }),
    }) as Record<string, never>;
    expect(await call(router.getDemo, {}, { context })).toEqual({
      enabled: false,
      days: 7,
      storedSecretFields: [],
    });
    store.set("demo.settings", { enabled: true, days: 3, token: "sk" });
    expect(await call(router.getDemo, {}, { context })).toEqual({
      enabled: true,
      days: 3,
      storedSecretFields: ["token"],
    });
  });

  it("keeps, replaces and clears a secret and says which are stored", async () => {
    const { config, store } = memoryConfig();
    const router = createSettingsRouter({
      definition: demoSettings,
      getSettings: async () => createSettingsService({ config }),
    }) as Record<string, never>;
    const update = async (patch: Record<string, unknown>) => {
      const result = (await call(router.setDemo, patch, { context })) as {
        storedSecretFields: string[];
      };
      expect(result).not.toHaveProperty("token");
      return result.storedSecretFields;
    };
    expect(await update({ token: "sk" })).toEqual(["token"]);
    expect(await update({ token: "" })).toEqual(["token"]);
    expect(store.get("demo.settings")).toMatchObject({ token: "sk" });
    expect(await update({ token: SECRET_CLEAR_SENTINEL })).toEqual([]);
    expect(store.get("demo.settings")).not.toHaveProperty("token");
    // Settings without a secret do not mention any.
    const nested = createSettingsRouter({
      definition: nestedSettings,
      getSettings: async () => createSettingsService({ config }),
    }) as Record<string, never>;
    expect(await call(nested.getNested, {}, { context })).not.toHaveProperty(
      "storedSecretFields",
    );
  });

  it("merges a partial patch, validates the whole value and fires onChange once", async () => {
    const { config, store } = memoryConfig();
    const changes: unknown[] = [];
    const router = createSettingsRouter({
      definition: demoSettings,
      getSettings: async () => createSettingsService({ config }),
      onChange: ({ value }) => {
        changes.push(value);
      },
    }) as Record<string, never>;
    const result = await call(router.setDemo, { enabled: true }, { context });
    expect(result).toEqual({
      enabled: true,
      days: 7,
      storedSecretFields: [],
    });
    expect(store.get("demo.settings")).toMatchObject({ enabled: true, days: 7 });
    expect(changes).toHaveLength(1);

    await expect(
      call(router.setDemo, { days: 99 }, { context }),
    ).rejects.toThrow();
    expect(changes).toHaveLength(1);
  });

  it("runs the platform follow-up with the redacted value", async () => {
    const { config } = memoryConfig();
    const seen: unknown[] = [];
    const router = createSettingsRouter({
      definition: demoSettings,
      getSettings: async () => createSettingsService({ config }),
      afterChange: async ({ redacted }) => {
        seen.push(redacted);
      },
    }) as Record<string, never>;
    await call(router.setDemo, { enabled: true, token: "sk" }, { context });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toHaveProperty("token");
  });

  it("an update never resets a field it omits, at the top level or nested", async () => {
    const { config, store } = memoryConfig();
    const saved = { enabled: false, days: 20, home: { enabled: false, hidden: ["a"] } };
    store.set("demo.nested", saved);
    const router = createSettingsRouter({
      definition: nestedSettings,
      getSettings: async () => createSettingsService({ config }),
    }) as Record<string, never>;
    await call(router.setNested, {}, { context });
    expect(store.get("demo.nested")).toEqual(saved);
    await call(router.setNested, { home: { enabled: true } }, { context });
    expect(store.get("demo.nested")).toEqual({
      ...saved,
      home: { enabled: true, hidden: ["a"] },
    });
  });

  it("an internal store (no access) serves no procedures", () => {
    const internal = defineSettings({
      id: "demo.internal",
      version: 1,
      schema: z.object({ on: z.boolean().default(false) }),
      default: { on: false },
    });
    expect(
      createSettingsRouter({
        definition: internal,
        getSettings: async () => {
          throw new Error("unused");
        },
      }),
    ).toEqual({});
  });
});
