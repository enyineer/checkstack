import { describe, expect, it } from "bun:test";
import {
  AdapterConfigError,
  createAdapterConfigStore,
  mergeAdapterInput,
} from "./adapter-config";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { secret } from "@checkstack/common";
import { z } from "zod";
import { createAdapterRegistry } from "./adapter-registry";
import {
  MEMORY_ADAPTER_PLUGIN_ID,
  createMemoryAdapter,
  createMemoryConfig,
  memoryAdapterId,
} from "./test-support/memory";

const owner = { pluginId: MEMORY_ADAPTER_PLUGIN_ID };

describe("adapter settings", () => {
  it("empties a cleared field, for the save and for the connection test", async () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({
        id: "s3",
        settings: z.object({
          endpoint: z.url().optional(),
          prefix: z.string().optional(),
          region: z.string().default("us-east-1"),
          bucket: z.string(),
          key: secret(),
        }),
      }).adapter,
      owner,
    });
    const configs = createAdapterConfigStore({
      config: createMemoryConfig(),
      registry,
    });
    const adapterId = memoryAdapterId({ id: "s3" });
    await configs.save({
      adapterId,
      input: {
        endpoint: "https://minio:9000",
        prefix: "old/",
        region: "eu",
        bucket: "a",
        key: "k",
      },
    });
    const input = { endpoint: "", prefix: null, bucket: "b", key: "" };
    const expected = { region: "us-east-1", bucket: "b", key: "k" };
    expect(await configs.candidate({ adapterId, input })).toEqual(expected);
    await configs.save({ adapterId, input });
    expect(await configs.load({ adapterId })).toEqual(expected);
    // Without input the test uses what is saved.
    expect(await configs.candidate({ adapterId })).toEqual(expected);
    await expect(
      configs.save({ adapterId, input: { ...input, bucket: "" } }),
    ).rejects.toThrow(/bucket/);
  });

  it("keeps a stored secret when the input leaves it blank", () => {
    expect(
      mergeAdapterInput({
        schema: z.object({ secret: secret(), bucket: z.string() }),
        stored: { secret: "kept", bucket: "a" },
        input: { secret: "", bucket: "b" },
      }),
    ).toEqual({
      secret: "kept",
      bucket: "b",
    });
  });

  it("uses the adapter that DECLARES it as the default of a class, not an id", async () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({
        id: "anything",
        sizeClasses: ["small"],
        defaultFor: ["small"],
      }).adapter,
      owner,
    });
    const configs = createAdapterConfigStore({
      config: createMemoryConfig(),
      registry,
    });
    const small = await configs.classSelection({ sizeClass: "small" });
    expect(small).toMatchObject({
      adapterId: memoryAdapterId({ id: "anything" }),
      isDefault: true,
      state: "ready",
    });
    const large = await configs.classSelection({ sizeClass: "large" });
    expect(large).toMatchObject({ adapterId: null, state: "unconfigured" });
  });

  it("does not treat an adapter named postgres as the default unless it declares it", async () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({ id: "postgres", sizeClasses: ["small"] })
        .adapter,
      owner,
    });
    const configs = createAdapterConfigStore({
      config: createMemoryConfig(),
      registry,
    });
    expect(await configs.classSelection({ sizeClass: "small" })).toMatchObject({
      adapterId: null,
      state: "unconfigured",
    });
  });

  it("reports an adapter that is chosen but no longer installed", async () => {
    const registry = createAdapterRegistry();
    const configs = createAdapterConfigStore({
      config: createMemoryConfig(),
      registry,
    });
    await configs.select({
      sizeClass: "large",
      adapterId: memoryAdapterId({ id: "s3" }),
    });
    expect((await configs.classSelection({ sizeClass: "large" })).state).toBe(
      "missing-adapter",
    );
  });

  it("rejects settings that do not match the adapter's schema", async () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({ id: "s3" }).adapter,
      owner,
    });
    const configs = createAdapterConfigStore({
      config: createMemoryConfig(),
      registry,
    });
    await expect(
      configs.save({
        adapterId: memoryAdapterId({ id: "s3" }),
        input: { label: 42 },
      }),
    ).rejects.toBeInstanceOf(AdapterConfigError);
  });
});

describe("storage adapter registry", () => {
  it("refuses a second adapter with the same id", () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({ id: "s3" }).adapter,
      owner,
    });
    expect(() =>
      registry.register({
        adapter: createMemoryAdapter({ id: "s3" }).adapter,
        owner,
      }),
    ).toThrow(/registered it twice/);
  });

  it("rejects an adapter id in another plugin's namespace (no spoofing)", () => {
    const registry = createAdapterRegistry();
    expect(() =>
      registry.register({
        adapter: createMemoryAdapter({ id: "s3" }).adapter,
        owner: { pluginId: "evil-plugin" },
      }),
    ).toThrow(/evil-plugin.*test-adapters/s);
  });

  it("rejects an unqualified adapter id", () => {
    const registry = createAdapterRegistry();
    const adapter = { ...createMemoryAdapter({ id: "s3" }).adapter, id: "s3" };
    expect(() => registry.register({ adapter, owner })).toThrow(
      /must be qualified/,
    );
  });

  it("rejects a second default for the same size class, naming both plugins", () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({ id: "first", defaultFor: ["small"] })
        .adapter,
      owner,
    });
    expect(() =>
      registry.register({
        adapter: createMemoryAdapter({ id: "second", defaultFor: ["small"] })
          .adapter,
        owner,
      }),
    ).toThrow(/default for small files/);
  });

  it("rejects a default for a class the adapter cannot hold", () => {
    const registry = createAdapterRegistry();
    expect(() =>
      registry.register({
        adapter: createMemoryAdapter({
          id: "x",
          sizeClasses: ["small"],
          defaultFor: ["large"],
        }).adapter,
        owner,
      }),
    ).toThrow(/cannot hold them/);
  });

  it("drops an uninstalled plugin's adapter and tells the caller to release its connection", () => {
    const released: string[] = [];
    const registry = createAdapterRegistry({
      onRemoved: ({ adapterId }) => released.push(adapterId),
    });
    registry.register({
      adapter: createMemoryAdapter({ id: "s3" }).adapter,
      owner,
    });
    unregisterAllRegistriesByOwner({ pluginId: MEMORY_ADAPTER_PLUGIN_ID });
    expect(registry.list()).toEqual([]);
    expect(released).toEqual([memoryAdapterId({ id: "s3" })]);
  });
});

describe("qualifying adapter ids in saved settings (data written before ids were qualified)", () => {
  const S3 = memoryAdapterId({ id: "s3" });
  const LOCAL = memoryAdapterId({ id: "local" });
  const setup = () => {
    const registry = createAdapterRegistry();
    registry.register({
      adapter: createMemoryAdapter({ id: "s3" }).adapter,
      owner,
    });
    registry.register({
      adapter: createMemoryAdapter({ id: "local" }).adapter,
      owner,
    });
    const config = createMemoryConfig();
    const configs = createAdapterConfigStore({ config, registry });
    return { registry, config, configs };
  };

  it("renames the adapter.<id> settings rows and rewrites the class selection", async () => {
    const { config, configs } = setup();
    // What the old code wrote: the bare id in the row id and in the selection.
    config.data.set("adapter.s3", { label: "files" });
    config.data.set("adapter.local", { label: "disk" });
    config.data.set("selection", { small: "local", large: "s3" });

    const migrated = await configs.migrateLegacyIds();

    expect(
      migrated.renamedSettings.toSorted((a, b) => a.from.localeCompare(b.from)),
    ).toEqual([
      { from: "adapter.local", to: `adapter.${LOCAL}` },
      { from: "adapter.s3", to: `adapter.${S3}` },
    ]);
    expect(config.data.has("adapter.s3")).toBe(false);
    expect(config.data.get(`adapter.${S3}`)).toEqual({ label: "files" });
    expect(config.data.get(`adapter.${LOCAL}`)).toEqual({ label: "disk" });
    expect(config.data.get("selection")).toEqual({ small: LOCAL, large: S3 });
    // The migrated choice resolves to the installed adapter.
    expect(await configs.classSelection({ sizeClass: "large" })).toMatchObject({
      adapterId: S3,
      state: "ready",
    });
  });

  it("reads legacy ids without writing when asked to (a read-only process that runs before the rename)", async () => {
    const { registry, config } = setup();
    const configs = createAdapterConfigStore({
      config,
      registry,
      readLegacyIds: true,
    });
    config.data.set("adapter.local", { label: "disk" });
    config.data.set("selection", { small: null, large: "local" });
    expect(await configs.classSelection({ sizeClass: "large" })).toMatchObject({
      adapterId: LOCAL,
      state: "ready",
    });
    expect(await configs.load({ adapterId: LOCAL })).toEqual({ label: "disk" });
    // Nothing was renamed or rewritten.
    expect(config.data.get("selection")).toEqual({ small: null, large: "local" });
    expect(config.data.has("adapter.local")).toBe(true);
    // The default reader (the running app) does not guess.
    const strict = createAdapterConfigStore({ config, registry });
    expect(await strict.classSelection({ sizeClass: "large" })).toMatchObject({
      state: "missing-adapter",
    });
  });

  it("is idempotent and changes nothing on a fresh install", async () => {
    const { config, configs } = setup();
    expect(await configs.migrateLegacyIds()).toEqual({
      renamedSettings: [],
      rewrittenSelections: [],
    });
    config.data.set("adapter.s3", { label: "files" });
    config.data.set("selection", { small: null, large: "s3" });
    await configs.migrateLegacyIds();
    const afterFirst = JSON.stringify([...config.data.entries()]);
    expect(await configs.migrateLegacyIds()).toEqual({
      renamedSettings: [],
      rewrittenSelections: [],
    });
    expect(JSON.stringify([...config.data.entries()])).toBe(afterFirst);
  });

  it("keeps the qualified row when both exist and never touches an id nobody installs", async () => {
    const { config, configs } = setup();
    config.data.set("adapter.s3", { label: "old" });
    config.data.set(`adapter.${S3}`, { label: "new" });
    config.data.set("selection", { small: "gone", large: null });
    await configs.migrateLegacyIds();
    expect(config.data.get(`adapter.${S3}`)).toEqual({ label: "new" });
    expect(config.data.get("adapter.s3")).toEqual({ label: "old" });
    expect(config.data.get("selection")).toEqual({
      small: "gone",
      large: null,
    });
    expect((await configs.classSelection({ sizeClass: "small" })).state).toBe(
      "missing-adapter",
    );
  });
});

describe("storedSecretFields", () => {
  const adapterWithSecrets = () => {
    const registry = createAdapterRegistry();
    const { adapter } = createMemoryAdapter({
      id: "secrets",
      settings: z.object({
        bucket: z.string().default("b"),
        accessKey: secret().optional(),
      }),
    });
    registry.register({ adapter, owner });
    return { registry, adapterId: memoryAdapterId({ id: "secrets" }) };
  };

  it("lists a secret only once it is saved with a value", async () => {
    const { registry, adapterId } = adapterWithSecrets();
    const configs = createAdapterConfigStore({ config: createMemoryConfig(), registry });
    expect(await configs.storedSecretFields({ adapterId })).toEqual([]);
    await configs.save({ adapterId, input: { bucket: "x" } });
    expect(await configs.storedSecretFields({ adapterId })).toEqual([]);
    await configs.save({ adapterId, input: { bucket: "x", accessKey: "k" } });
    expect(await configs.storedSecretFields({ adapterId })).toEqual(["accessKey"]);
  });
});
