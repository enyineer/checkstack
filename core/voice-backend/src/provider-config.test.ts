import { afterEach, describe, expect, it } from "bun:test";
import { type ConfigService } from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  SECRET_CLEAR_SENTINEL,
  migrationChain,
  secret,
  Versioned,
  type VersionedRecord,
} from "@checkstack/common";
import type { VoiceProvider } from "@checkstack/voice-backend-api";
import { z } from "zod";
import {
  createProviderConfigService,
  mergeProviderInput,
} from "./provider-config";
import { createProviderRegistry } from "./provider-registry";

/** A config service that stores the versioned envelope like production and migrates on read. */
function versionedMemoryConfig() {
  const rows = new Map<string, VersionedRecord<unknown>>();
  const service = {
    set: async ({
      id,
      config,
      data,
    }: {
      id: string;
      config: Versioned<unknown>;
      data: unknown;
    }) => {
      rows.set(id, { version: config.version, data });
    },
    get: async ({ id, config }: { id: string; config: Versioned<unknown> }) => {
      const record = rows.get(id);
      return record === undefined ? undefined : await config.parse(record);
    },
    getRedacted: async ({
      id,
      config,
    }: {
      id: string;
      config: Versioned<unknown>;
    }) => {
      const record = rows.get(id);
      return record === undefined ? undefined : await config.parse(record);
    },
    delete: async ({ id }: { id: string }) => void rows.delete(id),
    list: async () => [...rows.keys()],
  };
  return { rows, config: service as unknown as ConfigService };
}

const SipV1 = z.object({ host: z.string() });
const SipV2 = z.object({
  host: z.string(),
  port: z.number().int().default(5060),
});

/** A provider whose config went from v1 (host) to v2 (host and port). */
const sipProvider: VoiceProvider = {
  id: "sip",
  label: "SIP trunk",
  config: new Versioned({
    version: 2,
    schema: SipV2,
    migrations: migrationChain<z.infer<typeof SipV1>>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "Add the port",
      migrate: (v1) => ({ ...v1, port: 5060 }),
    }),
  }),
  placeCall: async () => {},
};

describe("mergeProviderInput", () => {
  const schema = z.object({
    host: z.string(),
    password: secret().optional(),
    port: z.number().optional(),
    auth: z.object({ user: z.string(), token: secret() }).optional(),
  });

  it("keeps a NESTED secret that comes back blank, and removes a cleared one", () => {
    const stored = { host: "h", password: "p", auth: { user: "u", token: "t" } };
    expect(
      mergeProviderInput({
        schema,
        stored,
        input: {
          host: "h",
          password: SECRET_CLEAR_SENTINEL,
          auth: { user: "new", token: "" },
        },
      }),
    ).toEqual({ host: "h", auth: { user: "new", token: "t" } });
  });

  it("keeps the stored secret for a blank one (a secret is never re-sent)", () => {
    expect(
      mergeProviderInput({
        schema,
        stored: { host: "old", password: "s3cret", port: 5060 },
        input: { host: "new", password: "", port: 5061 },
      }),
    ).toEqual({ host: "new", password: "s3cret", port: 5061 });
  });

  it("empties a field that is not a secret when it is submitted blank or left out", () => {
    const stored = { host: "h", port: 5060, auth: { user: "u", token: "t" } };
    for (const port of ["", null, undefined]) {
      expect(
        mergeProviderInput({ schema, stored, input: { host: "h", port } }),
      ).not.toHaveProperty("port");
    }
  });

  it("works without a stored config", () => {
    expect(mergeProviderInput({ schema, stored: undefined, input: { port: 1 } })).toEqual({
      port: 1,
    });
  });
});

describe("provider config service", () => {
  afterEach(() => unregisterAllRegistriesByOwner({ pluginId: "voice-sip" }));

  function setup() {
    const registry = createProviderRegistry();
    registry.register({
      provider: sipProvider,
      owner: { pluginId: "voice-sip" },
    });
    const stored = versionedMemoryConfig();
    return {
      ...stored,
      service: createProviderConfigService({ config: stored.config, registry }),
    };
  }

  it("stores and reads a provider's config under its QUALIFIED id", async () => {
    const { service, rows } = setup();
    await service.save({
      providerId: "voice-sip.sip",
      input: { host: "sip.example.com" },
    });
    expect([...rows.keys()]).toEqual(["provider.voice-sip.sip"]);
    expect(await service.load({ providerId: "voice-sip.sip" })).toEqual({
      host: "sip.example.com",
      port: 5060,
    });
    // The local id is not a provider: nothing is read or written under it.
    await expect(service.load({ providerId: "sip" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      service.save({ providerId: "sip", input: { host: "x" } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("uses the provider's own Versioned config: a stored v1 config is migrated to v2 on read", async () => {
    const { service, rows } = setup();
    rows.set("provider.voice-sip.sip", {
      version: 1,
      data: { host: "old.example.com" },
    });
    expect(await service.load({ providerId: "voice-sip.sip" })).toEqual({
      host: "old.example.com",
      port: 5060,
    });
    expect(await service.resolve({ providerId: "voice-sip.sip" })).toEqual({
      host: "old.example.com",
      port: 5060,
    });
    expect(await service.isConfigured({ providerId: "voice-sip.sip" })).toBe(
      true,
    );
    // Saving stamps the current version.
    await service.save({ providerId: "voice-sip.sip", input: { host: "old.example.com", port: 5070 } });
    expect(rows.get("provider.voice-sip.sip")).toEqual({
      version: 2,
      data: { host: "old.example.com", port: 5070 },
    });
  });

  it("is not configured until it has a config the schema accepts, and says which provider needs one", async () => {
    const { service } = setup();
    expect(await service.isConfigured({ providerId: "voice-sip.sip" })).toBe(
      false,
    );
    await expect(
      service.resolve({ providerId: "voice-sip.sip" }),
    ).rejects.toThrow("SIP trunk provider is not configured yet");
    await expect(
      service.save({ providerId: "voice-sip.sip", input: { port: 1 } }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("the view names the provider by its resolved display name and offers the schema of its own config", async () => {
    const { service } = setup();
    await service.save({ providerId: "voice-sip.sip", input: { host: "h" } });
    const view = await service.view({ providerId: "voice-sip.sip" });
    expect(view).toMatchObject({
      providerId: "voice-sip.sip",
      displayName: "SIP trunk",
      config: { host: "h", port: 5060 },
    });
    expect(JSON.stringify(view.schema)).toContain("port");
  });

  it("the active provider is stored and read by its qualified id, and an unknown one is refused", async () => {
    const { service } = setup();
    expect(await service.getActiveId()).toBeUndefined();
    await service.setActive({ providerId: "voice-sip.sip" });
    expect(await service.getActiveId()).toBe("voice-sip.sip");
    await expect(
      service.setActive({ providerId: "sip" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("renames settings saved under the bare provider id to the qualified id (idempotent, qualified row wins)", async () => {
    const { service, rows } = setup();
    rows.set("provider.sip", {
      version: 1,
      data: { host: "legacy.example.com" },
    });
    rows.set("active-provider", { version: 1, data: { providerId: "sip" } });
    const first = await service.migrateLegacyIds();
    expect(first.renamed).toEqual([
      { from: "provider.sip", to: "provider.voice-sip.sip" },
    ]);
    expect(first.activeRewrittenTo).toBe("voice-sip.sip");
    expect([...rows.keys()].toSorted()).toEqual([
      "active-provider",
      "provider.voice-sip.sip",
    ]);
    expect(await service.load({ providerId: "voice-sip.sip" })).toEqual({
      host: "legacy.example.com",
      port: 5060,
    });
    expect(await service.getActiveId()).toBe("voice-sip.sip");
    // A second run changes nothing.
    expect(await service.migrateLegacyIds()).toEqual({ renamed: [] });
    // Both rows present: the qualified one wins and the old one is left alone.
    rows.set("provider.sip", {
      version: 1,
      data: { host: "stale.example.com" },
    });
    expect((await service.migrateLegacyIds()).renamed).toEqual([]);
    expect(rows.has("provider.sip")).toBe(true);
    expect(await service.load({ providerId: "voice-sip.sip" })).toMatchObject({
      host: "legacy.example.com",
    });
  });
});
