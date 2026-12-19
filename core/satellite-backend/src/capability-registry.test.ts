import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import {
  satelliteCapabilityExtensionPoint,
  type SatelliteCapabilityHandler,
} from "@checkstack/satellite-backend-api";
import {
  SatelliteCapabilityRegistryImpl,
  checkCapabilityPayload,
} from "./capability-registry";

const plugin = (pluginId: string) =>
  ({ pluginId }) as unknown as PluginMetadata;
const handler = (
  kind: string,
  extra: Partial<SatelliteCapabilityHandler> = {},
): SatelliteCapabilityHandler => ({ kind, payloadVersion: 1, ...extra });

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

  it("requires a payload version of at least 1", () => {
    const registry = new SatelliteCapabilityRegistryImpl();
    expect(() =>
      registry.register({
        handler: handler("acme.feed", { payloadVersion: 0 }),
        plugin: plugin("acme"),
      }),
    ).toThrow(/payloadVersion/);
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

describe("checkCapabilityPayload", () => {
  const versioned = {
    kind: "acme.feed",
    payloadVersion: 2,
    payloadSchema: z.object({ n: z.number() }),
  };

  it("treats an unstamped payload as version 1 and hands the version on", () => {
    expect(
      checkCapabilityPayload({
        handler: versioned,
        version: undefined,
        payload: { n: 1 },
      }),
    ).toEqual({
      ok: true,
      version: 1,
    });
  });

  it("accepts the handler's own version and any older one", () => {
    expect(
      checkCapabilityPayload({
        handler: versioned,
        version: 2,
        payload: { n: 1 },
      }),
    ).toEqual({
      ok: true,
      version: 2,
    });
  });

  it("refuses a payload newer than the handler understands instead of misreading it", () => {
    const outcome = checkCapabilityPayload({
      handler: versioned,
      version: 3,
      payload: { n: 1 },
    });
    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.reason).toMatch(/newer than the version 2/);
  });

  it("refuses a payload that does not match the declared schema", () => {
    const outcome = checkCapabilityPayload({
      handler: versioned,
      version: 2,
      payload: { n: "x" },
    });
    expect(outcome.ok).toBe(false);
  });

  it("lets a handler without a schema validate for itself", () => {
    expect(
      checkCapabilityPayload({
        handler: { kind: "acme.feed", payloadVersion: 1 },
        version: 1,
        payload: "anything",
      }).ok,
    ).toBe(true);
  });
});

describe("advertised capability descriptions", () => {
  it("lists what handlers describe, ordered, first description of an id wins", () => {
    const registry = new SatelliteCapabilityRegistryImpl();
    registry.register({
      handler: {
        ...handler("logstream.forward"),
        advertises: [
          { id: "syslog", label: "Syslog", description: "S", order: 40 },
          { id: "telemetry", label: "Telemetry", description: "T", order: 0 },
        ],
      },
      plugin: plugin("logstream"),
    });
    registry.register({
      handler: handler("tracestream.forward"),
      plugin: plugin("tracestream"),
    });
    expect(registry.listAdvertisedCapabilities().map((c) => c.id)).toEqual([
      "telemetry",
      "syslog",
    ]);
  });
});
