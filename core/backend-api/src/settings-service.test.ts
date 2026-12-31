import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  defineAccessRule,
  defineSettings,
  definePluginMetadata,
  secret, testPluginMetadata } from "@checkstack/common";
import type { ConfigService } from "./config-service";
import { createSettingsService } from "./settings-service";

const schema = z.object({
  enabled: z.boolean().default(false),
  retentionDays: z.number().int().min(1).max(365).default(30),
  apiKey: secret().optional(),
});

const demoAccess = defineAccessRule({
  plugin: definePluginMetadata(testPluginMetadata({ pluginId: "demo" })), label: "Settings", labelPlural: "Settingses",
  resource: "settings",
  level: "manage",
  description: "Change demo settings",
});

const settings = defineSettings({
  id: "demo-settings",
  version: 1,
  schema,
  default: { enabled: false, retentionDays: 30 },
});

/** A ConfigService over a plain map; secrets stay plaintext here. */
function memoryConfig(): {
  service: ConfigService;
  rows: Map<string, unknown>;
} {
  const rows = new Map<string, unknown>();
  const service = {
    async get({ id }: { id: string }) {
      return rows.get(id);
    },
    async getRedacted({ id }: { id: string }) {
      const row = rows.get(id) as Record<string, unknown> | undefined;
      if (!row) return undefined;
      const { apiKey: _apiKey, ...rest } = row;
      return rest;
    },
    async set({ id, data }: { id: string; data: unknown }) {
      rows.set(id, data);
    },
    async delete({ id }: { id: string }) {
      rows.delete(id);
    },
    async list() {
      return [...rows.keys()];
    },
  } as unknown as ConfigService;
  return { service, rows };
}

describe("settings service", () => {
  it("reads the default for a row that was never saved", async () => {
    const { service } = memoryConfig();
    const svc = createSettingsService({ config: service });
    expect(await svc.get(settings)).toEqual({
      enabled: false,
      retentionDays: 30,
    });
  });

  it("find is undefined for a row that was never saved and the stored value otherwise", async () => {
    const { service, rows } = memoryConfig();
    const svc = createSettingsService({ config: service });
    expect(await svc.find(settings)).toBeUndefined();
    rows.set("demo-settings", { enabled: true });
    // find returns exactly what was stored: no default is filled in.
    expect(await svc.find(settings)).toEqual({ enabled: true } as never);
    await svc.reset(settings);
    expect(await svc.find(settings)).toBeUndefined();
  });

  it("findRedacted is undefined for a row that was never saved and never carries a secret", async () => {
    const { service } = memoryConfig();
    const svc = createSettingsService({ config: service });
    expect(await svc.findRedacted(settings)).toBeUndefined();
    await svc.set({
      def: settings,
      value: { enabled: true, retentionDays: 5, apiKey: "sk" },
    });
    const redacted = await svc.findRedacted(settings);
    expect(redacted).toMatchObject({ enabled: true, retentionDays: 5 });
    expect(redacted).not.toHaveProperty("apiKey");
  });

  it("fills fields an older row lacks from the default", async () => {
    const { service, rows } = memoryConfig();
    rows.set("demo-settings", { enabled: true });
    const svc = createSettingsService({ config: service });
    expect(await svc.get(settings)).toMatchObject({
      enabled: true,
      retentionDays: 30,
    });
  });

  it("update merges a partial patch and validates bounds", async () => {
    const { service } = memoryConfig();
    const svc = createSettingsService({ config: service });
    const next = await svc.update({
      def: settings,
      patch: { retentionDays: 90 },
    });
    expect(next.retentionDays).toBe(90);
    expect(next.enabled).toBe(false);
    await expect(
      svc.update({ def: settings, patch: { retentionDays: 9999 } }),
    ).rejects.toThrow();
  });

  it("an update through the generated procedure's input keeps the fields it leaves out", async () => {
    const exposed = defineSettings({
      id: "exposed-partial",
      version: 1,
      schema,
      default: { enabled: false, retentionDays: 30 },
      access: demoAccess,
      ai: {
        get: { title: "Get", description: "Get the demo settings." },
        update: { title: "Update", description: "Change the demo settings." },
      },
    });
    const procs = exposed.procedures as unknown as Record<
      string,
      { "~orpc": { inputSchema: z.ZodType } }
    >;
    const patch = procs[exposed.names!.update]["~orpc"].inputSchema.parse({
      retentionDays: 90,
    }) as Record<string, unknown>;
    const { service } = memoryConfig();
    const svc = createSettingsService({ config: service });
    await svc.set({ def: exposed, value: { enabled: true, retentionDays: 10 } });
    const next = await svc.update({ def: exposed, patch: patch as never });
    expect(next).toEqual({ enabled: true, retentionDays: 90 });
  });

  it("getRedacted never returns a secret", async () => {
    const { service } = memoryConfig();
    const svc = createSettingsService({ config: service });
    await svc.set({
      def: settings,
      value: { enabled: true, retentionDays: 5, apiKey: "sk" },
    });
    const redacted = await svc.getRedacted(settings);
    expect(redacted).not.toHaveProperty("apiKey");
    expect(redacted).toMatchObject({ enabled: true, retentionDays: 5 });
  });

  it("reset returns to the default", async () => {
    const { service } = memoryConfig();
    const svc = createSettingsService({ config: service });
    await svc.set({
      def: settings,
      value: { enabled: true, retentionDays: 5 },
    });
    await svc.reset(settings);
    expect(await svc.get(settings)).toEqual({
      enabled: false,
      retentionDays: 30,
    });
  });
});

describe("defineSettings", () => {
  it("an internal store (no access) emits no procedures", () => {
    expect(settings.names).toBeUndefined();
    expect(Object.keys(settings.procedures)).toHaveLength(0);
    expect(settings.id).toBe("demo-settings");
    expect(settings.config.version).toBe(1);
  });

  it("a store with access emits get/update procedures tagged as settings", () => {
    const exposed = defineSettings({
      id: "exposed-settings",
      version: 1,
      schema,
      default: { enabled: false, retentionDays: 30 },
      access: demoAccess,
      ai: { get: { title: "Get settings", description: "Get the demo settings." }, update: { title: "Update settings", description: "Change the demo settings." } },
    });
    expect(exposed.names).toEqual({
      get: "getExposedSettingsSettings",
      update: "updateExposedSettingsSettings",
    });
    const procs = exposed.procedures as unknown as Record<
      string,
      { "~orpc": { meta: { settings?: { id: string; kind: string }; ai?: { effect: string } } } }
    >;
    const get = procs[exposed.names!.get]["~orpc"].meta;
    const update = procs[exposed.names!.update]["~orpc"].meta;
    expect(get.settings).toEqual({ id: "exposed-settings", kind: "get" });
    expect(update.settings).toEqual({ id: "exposed-settings", kind: "update" });
    expect(get.ai?.effect).toBe("read");
    expect(update.ai?.effect).toBe("mutate");
  });
});
