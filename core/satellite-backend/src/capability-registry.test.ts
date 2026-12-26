import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  migrationChain,
  Versioned,
  type PluginMetadata,
} from "@checkstack/common";
import {
  satelliteCapabilityExtensionPoint,
  type SatelliteCapabilityHandler,
} from "@checkstack/satellite-backend-api";
import {
  SatelliteCapabilityRegistryImpl,
  readCapabilityPayload,
} from "./capability-registry";

const plugin = (pluginId: string) =>
  ({ pluginId }) as unknown as PluginMetadata;
const anyPayload = new Versioned({ version: 1, schema: z.unknown() });
const handler = (
  kind: string,
  extra: Partial<SatelliteCapabilityHandler> = {},
): SatelliteCapabilityHandler => ({ id: kind, payload: anyPayload, ...extra });

describe("SatelliteCapabilityRegistryImpl", () => {
  it("throws on a duplicate kind, naming both plugins", () => {
    const registry = new SatelliteCapabilityRegistryImpl();
    registry.register({
      handler: handler("logstream.forward"),
      plugin: plugin("logstream"),
    });
    expect(() =>
      registry.register({
        handler: handler("logstream.forward"),
        plugin: plugin("logstream"),
      }),
    ).toThrow(/Duplicate satellite\.capability/);
    expect(registry.listHandlers()).toHaveLength(1);
  });

  it("rejects a kind outside the registering plugin's namespace (no squatting)", () => {
    const registry = new SatelliteCapabilityRegistryImpl();
    registry.register({
      handler: handler("logstream.forward"),
      plugin: plugin("logstream"),
    });
    expect(() =>
      registry.register({
        handler: handler("logstream.forward"),
        plugin: plugin("rogue"),
      }),
    ).toThrow(/rogue/);
    expect(() =>
      registry.register({
        handler: handler("logstream"),
        plugin: plugin("logstream"),
      }),
    ).toThrow(/logstream/);
    expect(registry.listHandlers()).toHaveLength(1);
  });

  it("drops an uninstalled plugin's handlers and keeps the others", () => {
    const registry = new SatelliteCapabilityRegistryImpl();
    registry.register({
      handler: handler("cap-gone.a"),
      plugin: plugin("cap-gone"),
    });
    registry.register({
      handler: handler("cap-keep.b"),
      plugin: plugin("cap-keep"),
    });
    unregisterAllRegistriesByOwner({ pluginId: "cap-gone" });
    expect(registry.getHandler("cap-gone.a")).toBeUndefined();
    expect(registry.getHandler("cap-keep.b")).toBeDefined();
  });

  it("gives a contributor a handle bound to its plugin, not the registry itself", () => {
    const registry = new SatelliteCapabilityRegistryImpl();
    const handle = registry.forOwner({ plugin: plugin("acme") });
    expect(Object.keys(handle).toSorted()).toEqual([
      "notifyCapabilityConfigChanged",
      "register",
    ]);
    handle.register(handler("acme.feed"));
    expect(registry.getHandler("acme.feed")).toBeDefined();
    // Another plugin's namespace is not reachable through acme's handle.
    expect(() => handle.register(handler("other.feed"))).toThrow(/acme/);
  });

  it("describes its extension point for listings", () => {
    expect(satelliteCapabilityExtensionPoint.id).toBe("satellite.capability");
    expect(satelliteCapabilityExtensionPoint.description).toBeDefined();
  });
});

describe("readCapabilityPayload", () => {
  const versioned = {
    id: "acme.feed",
    payload: new Versioned({
      version: 2,
      schema: z.object({ count: z.number() }),
      migrations: migrationChain<{ n: number }>().step({
        fromVersion: 1,
        toVersion: 2,
        description: "rename n to count",
        migrate: ({ n }) => ({ count: n }),
      }),
    }),
  };
  const read = ({ version, payload }: { version?: number; payload: unknown }) =>
    readCapabilityPayload({ handler: versioned, version, payload });

  it("treats an unstamped payload as version 1 and migrates it", async () => {
    expect(await read({ payload: { n: 1 } })).toEqual({
      ok: true,
      payload: { count: 1 },
    });
  });

  it("hands a payload of the handler's own version on as it is", async () => {
    expect(await read({ version: 2, payload: { count: 1 } })).toEqual({
      ok: true,
      payload: { count: 1 },
    });
  });

  it("refuses a payload newer than the handler understands instead of misreading it", async () => {
    const outcome = await read({ version: 3, payload: { count: 1 } });
    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.reason).toMatch(/newer than the version 2/);
  });

  it("refuses a payload that does not match the schema", async () => {
    expect((await read({ version: 2, payload: { count: "x" } })).ok).toBe(false);
    expect((await read({ version: 1, payload: { count: 1 } })).ok).toBe(false);
  });
});
