import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import { defineAccessRule, defineSettings, secret, testPluginMetadata } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import { createSettingsRouter } from "./settings-router";
import { createSettingsService } from "./settings-service";
import type { ConfigService } from "./config-service";
import { createMockRpcContext } from "./internal-test-context";

const pluginMetadata: PluginMetadata = testPluginMetadata({ pluginId: "demo" });
const manageRule = defineAccessRule(pluginMetadata, { label: "Demo",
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

const replacingSettings = defineSettings({
  id: "demo.replace",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(false),
    days: z.number().int().min(1).max(30).default(7),
  }),
  default: { enabled: false, days: 7 },
  update: "replace",
  access: manageRule,
  names: { get: "getReplace", update: "setReplace" },
  ai: { get: { title: "Get settings", description: "Get it." }, update: { title: "Update settings", description: "Replace it." } },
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
    });
    store.set("demo.settings", { enabled: true, days: 3, token: "sk" });
    expect(await call(router.getDemo, {}, { context })).toEqual({
      enabled: true,
      days: 3,
    });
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
    expect(result).toEqual({ enabled: true, days: 7 });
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

  it("replace mode stores exactly the input, defaults filling the gaps", async () => {
    const { config, store } = memoryConfig();
    const router = createSettingsRouter({
      definition: replacingSettings,
      getSettings: async () => createSettingsService({ config }),
    }) as Record<string, never>;
    await call(router.setReplace, { enabled: true, days: 20 }, { context });
    const result = await call(router.setReplace, { enabled: true }, { context });
    expect(result).toEqual({ enabled: true, days: 7 });
    expect(store.get("demo.replace")).toEqual({ enabled: true, days: 7 });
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
