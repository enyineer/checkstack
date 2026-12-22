import { testPluginMetadata } from "@checkstack/common";
import {
  Versioned,
  unregisterAllRegistriesByOwner,
} from "@checkstack/backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";
import { secret } from "@checkstack/backend-api";
import { createTelemetrySinkRegistry, createTelemetrySourceRegistry, toSourceTypeDescriptor } from "./extension-points";
import { defineTelemetrySourceType, type TelemetrySinkContribution } from "@checkstack/telemetry-backend-api";

const ownerMeta: PluginMetadata = testPluginMetadata({ pluginId: "logstream" });
const otherMeta: PluginMetadata = testPluginMetadata({ pluginId: "someplugin" });

function fakeSink(
  signal: "logs" | "metrics",
  owner: PluginMetadata,
): TelemetrySinkContribution {
  return {
    signal,
    streamResourceType: `${owner.pluginId}.stream`,
    assertBindable: () => Promise.resolve(),
    describeStream: () => Promise.resolve(null),
    write: () => Promise.resolve({ accepted: 0, rejected: 0 }),
  };
}

describe("createTelemetrySinkRegistry", () => {
  it("registers one sink per signal and lists them", () => {
    const registry = createTelemetrySinkRegistry();
    registry.register(fakeSink("logs", ownerMeta), ownerMeta);
    registry.register(fakeSink("metrics", otherMeta), otherMeta);
    expect(registry.get("logs")?.ownerPluginId).toBe("logstream");
    expect(registry.get("traces")).toBeUndefined();
    expect(registry.list()).toHaveLength(2);
  });

  it("rejects a duplicate sink for the same signal", () => {
    const registry = createTelemetrySinkRegistry();
    registry.register(fakeSink("logs", ownerMeta), ownerMeta);
    expect(() => registry.register(fakeSink("logs", otherMeta), otherMeta)).toThrow(
      /Duplicate telemetry\.sink "logs".*logstream.*someplugin/,
    );
  });

  it("drops an uninstalled plugin's sink, leaving others", () => {
    const registry = createTelemetrySinkRegistry();
    registry.register(fakeSink("logs", testPluginMetadata({ pluginId: "sink-uninstalled" })), testPluginMetadata({ pluginId: "sink-uninstalled" }));
    registry.register(fakeSink("metrics", otherMeta), otherMeta);
    unregisterAllRegistriesByOwner({ pluginId: "sink-uninstalled" });
    expect(registry.get("logs")).toBeUndefined();
    expect(registry.get("metrics")).toBeDefined();
  });
});

const validPull = defineTelemetrySourceType({
  id: "poller",
  label: "Poller",
  description: "Polls something",
  signals: ["metrics"],
  config: new Versioned({ version: 1, schema: z.object({ url: z.string().max(500).describe("URL") }) }),
  pull: {
    defaultIntervalSeconds: 60,
    minIntervalSeconds: 10,
    execute: async ({ config }) => {
      // Config is inferred from the schema - this line is the type assertion.
      config.url satisfies string;
    },
  },
});

describe("createTelemetrySourceRegistry", () => {
  it("qualifies ids with the owning plugin id", () => {
    const registry = createTelemetrySourceRegistry();
    registry.register(validPull, otherMeta);
    expect(registry.get("someplugin.poller")?.ownerPluginId).toBe(
      "someplugin",
    );
    expect(registry.list()).toHaveLength(1);
  });

  it("rejects a duplicate qualified id", () => {
    const registry = createTelemetrySourceRegistry();
    registry.register(validPull, otherMeta);
    expect(() => registry.register(validPull, otherMeta)).toThrow(
      /Duplicate telemetry\.sourceType "someplugin\.poller"/,
    );
  });

  it("drops an uninstalled plugin's source types and reports each removal", () => {
    const registry = createTelemetrySourceRegistry();
    const removed: string[] = [];
    registry.onRemoved(({ sourceTypeId }) => removed.push(sourceTypeId));
    registry.register(validPull, testPluginMetadata({ pluginId: "type-uninstalled" }));
    registry.register(validPull, otherMeta);
    unregisterAllRegistriesByOwner({ pluginId: "type-uninstalled" });
    expect(registry.get("type-uninstalled.poller")).toBeUndefined();
    expect(registry.get("someplugin.poller")).toBeDefined();
    expect(removed).toEqual(["type-uninstalled.poller"]);
  });

  it("rejects a type with no signals", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register({ ...validPull, id: "empty", signals: [] }, otherMeta),
    ).toThrow(/declares no signals/);
  });

  it("rejects a type with no pull, webhook, listener, derive or push seam", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        { ...validPull, id: "seamless", pull: undefined },
        otherMeta,
      ),
    ).toThrow(/none of pull, webhook, listener, derive or push/);
  });

  it("accepts a top-level x-secret string field (marker round-trips)", () => {
    const registry = createTelemetrySourceRegistry();
    registry.register(
      {
        ...validPull,
        id: "sec-ok",
        config: new Versioned({ version: 1, schema: z.object({
          url: z.string().max(500).describe("URL"),
          apiToken: secret().max(500).optional().describe("Token"),
        }) }),
      },
      otherMeta,
    );
    expect(registry.get("someplugin.sec-ok")).toBeDefined();
  });

  it("rejects a NESTED x-secret field (top-level only)", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        {
          ...validPull,
          id: "sec-nested",
          config: new Versioned({ version: 1, schema: z.object({
            auth: z.object({ token: secret() }),
          }) }),
        },
        otherMeta,
      ),
    ).toThrow(/"auth.token" are nested/);
  });

  it("rejects an x-secret field whose schema rejects the marker string", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        {
          ...validPull,
          id: "sec-refined",
          config: new Versioned({ version: 1, schema: z.object({
            // A max-length refinement rejects the (long) marker string.
            apiToken: secret().max(5),
          }) }),
        },
        otherMeta,
      ),
    ).toThrow(/rejects the internal secret marker/i);
  });

  it("accepts a listener-only type", () => {
    const registry = createTelemetrySourceRegistry();
    registry.register(
      {
        ...validPull,
        id: "syslog",
        pull: undefined,
        listener: { start: async () => () => {} },
      },
      otherMeta,
    );
    const descriptor = toSourceTypeDescriptor(registry.get("someplugin.syslog")!);
    expect(descriptor.modes).toEqual(["listener"]);
  });

  it("rejects a default interval below the minimum", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        {
          ...validPull,
          id: "fast",
          pull: { ...validPull.pull!, defaultIntervalSeconds: 5 },
        },
        otherMeta,
      ),
    ).toThrow(/invalid pull intervals/);
  });

  it("rejects supportsSatellite on a webhook-only type", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        {
          ...validPull,
          id: "hooked",
          pull: undefined,
          supportsSatellite: true,
          webhook: {
            handle: async () => new Response(null, { status: 202 }),
          },
        },
        otherMeta,
      ),
    ).toThrow(/supportsSatellite without a pull seam/);
  });

  it("accepts a valid GitHub-style webhook signature descriptor", () => {
    const registry = createTelemetrySourceRegistry();
    registry.register(
      {
        ...validPull,
        id: "gh",
        pull: undefined,
        webhook: {
          handle: async () => new Response(null, { status: 202 }),
          signature: {
            algorithm: "hmac-sha256",
            header: "x-hub-signature-256",
            encoding: "hex",
            prefix: "sha256=",
            basestring: "body",
          },
        },
      },
      otherMeta,
    );
    expect(registry.get("someplugin.gh")).toBeDefined();
  });

  it("rejects a versioned signature missing timestampHeader/toleranceSeconds", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        {
          ...validPull,
          id: "slack-bad",
          pull: undefined,
          webhook: {
            handle: async () => new Response(null, { status: 202 }),
            signature: {
              algorithm: "hmac-sha256",
              header: "x-slack-signature",
              encoding: "hex",
              prefix: "v0=",
              basestring: "versioned-timestamp-body",
            },
          },
        },
        otherMeta,
      ),
    ).toThrow(/invalid webhook\.signature/i);
  });

  it("rejects a versioned signature missing the prefix", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        {
          ...validPull,
          id: "slack-noprefix",
          pull: undefined,
          webhook: {
            handle: async () => new Response(null, { status: 202 }),
            signature: {
              algorithm: "hmac-sha256",
              header: "x-slack-signature",
              encoding: "hex",
              basestring: "versioned-timestamp-body",
              timestampHeader: "x-slack-request-timestamp",
              toleranceSeconds: 300,
            },
          },
        },
        otherMeta,
      ),
    ).toThrow(/invalid webhook\.signature/i);
  });
});

describe("toSourceTypeDescriptor", () => {
  it("derives modes, intervals and a JSON-schema config", () => {
    const registry = createTelemetrySourceRegistry();
    registry.register(validPull, otherMeta);
    const descriptor = toSourceTypeDescriptor(
      registry.get("someplugin.poller")!,
    );
    expect(descriptor.modes).toEqual(["pull"]);
    expect(descriptor.pull?.minIntervalSeconds).toBe(10);
    expect(descriptor.supportsSatellite).toBe(false);
    const properties = descriptor.configSchema.properties as Record<
      string,
      unknown
    >;
    expect(properties.url).toBeDefined();
  });
});

describe("sink streamResourceType ownership", () => {
  it("rejects a sink claiming another plugin's stream resource type", () => {
    const registry = createTelemetrySinkRegistry();
    expect(() =>
      registry.register(
        { ...fakeSink("logs", ownerMeta), streamResourceType: "auth.team" },
        ownerMeta,
      ),
    ).toThrow(/namespace of plugin 'auth'/);
  });

  it("rejects an unqualified stream resource type", () => {
    const registry = createTelemetrySinkRegistry();
    expect(() =>
      registry.register(
        { ...fakeSink("logs", ownerMeta), streamResourceType: "stream" },
        ownerMeta,
      ),
    ).toThrow(/must be qualified/);
  });
});

describe("webhook seam registration", () => {
  it("rejects declaring both signature and verify", () => {
    const registry = createTelemetrySourceRegistry();
    expect(() =>
      registry.register(
        defineTelemetrySourceType({
          id: "both",
          label: "Both",
          description: "x",
          signals: ["logs"],
          config: new Versioned({ version: 1, schema: z.object({}) }),
          webhook: {
            handle: async () => new Response("ok"),
            signature: {
              algorithm: "hmac-sha256",
              header: "x-sig",
              encoding: "hex",
              basestring: "body",
            },
            verify: async () => true,
          },
        }),
        otherMeta,
      ),
    ).toThrow(/both webhook.signature and webhook.verify/);
  });
});
