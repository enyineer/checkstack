import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect } from "bun:test";
import { createSignal, type Signal, type SignalMessage } from "../src/index";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";

const testPlugin: PluginMetadata = testPluginMetadata({ pluginId: "notification" });
const otherPlugin: PluginMetadata = testPluginMetadata({ pluginId: "system" });

describe("createSignal", () => {
  it("constructs id as `${pluginId}.${event}` and stores pluginId", () => {
    const schema = z.object({ message: z.string() });
    const signal = createSignal({
      pluginMetadata: testPlugin,
      event: "test",
      scope: "plugin",
      payloadSchema: schema,
    });

    expect(signal.id).toBe("notification.test");
    expect(signal.pluginId).toBe("notification");
    expect(signal.payloadSchema).toBe(schema);
  });

  it("creates signals with different payload types and pluginIds", () => {
    const stringSignal = createSignal({
      pluginMetadata: testPlugin,
      event: "string",
      scope: "plugin",
      payloadSchema: z.string(),
    });
    const numberSignal = createSignal({
      pluginMetadata: otherPlugin,
      event: "number",
      scope: "plugin",
      payloadSchema: z.number(),
    });

    expect(stringSignal.id).toBe("notification.string");
    expect(stringSignal.pluginId).toBe("notification");
    expect(numberSignal.id).toBe("system.number");
    expect(numberSignal.pluginId).toBe("system");
  });

  it("validates payload against schema", () => {
    const signal = createSignal({
      pluginMetadata: testPlugin,
      event: "received",
      scope: "plugin",
      payloadSchema: z.object({
        id: z.string(),
        title: z.string(),
        importance: z.enum(["info", "warning", "critical"]),
      }),
    });

    const validResult = signal.payloadSchema.safeParse({
      id: "n-123",
      title: "Test",
      importance: "info" as const,
    });
    expect(validResult.success).toBe(true);

    const invalidResult = signal.payloadSchema.safeParse({
      id: "n-123",
      title: "Test",
    });
    expect(invalidResult.success).toBe(false);
  });

  it("supports multi-segment event names", () => {
    const signal = createSignal({
      pluginMetadata: testPluginMetadata({ pluginId: "healthcheck" }),
      event: "system.status_changed",
      scope: "plugin",
      payloadSchema: z.object({ systemId: z.string() }),
    });

    expect(signal.id).toBe("healthcheck.system.status_changed");
    expect(signal.pluginId).toBe("healthcheck");
  });
});

describe("Signal type inference", () => {
  it("infers payload type from schema", () => {
    const signal = createSignal({
      pluginMetadata: testPlugin,
      event: "typed",
      scope: "plugin",
      payloadSchema: z.object({ count: z.number(), name: z.string() }),
    });

    type Inferred = z.infer<typeof signal.payloadSchema>;
    const payload: Inferred = { count: 42, name: "test" };
    expect(payload.count).toBe(42);
  });
});

describe("SignalMessage envelope", () => {
  it("carries signalId, pluginId, payload, and timestamp", () => {
    const message: SignalMessage<{ text: string }> = {
      signalId: "notification.test",
      pluginId: "notification",
      payload: { text: "Hello" },
      timestamp: new Date().toISOString(),
    };

    expect(message.signalId).toBe("notification.test");
    expect(message.pluginId).toBe("notification");
    expect(message.payload.text).toBe("Hello");
    expect(typeof message.timestamp).toBe("string");
  });
});

describe("Signal ID conventions", () => {
  it("follows dot-notation naming convention", () => {
    const signals: Signal<unknown>[] = [
      createSignal({
        pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
        event: "received",
        scope: "plugin",
        payloadSchema: z.string(),
      }),
      createSignal({
        pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
        event: "read",
        scope: "plugin",
        payloadSchema: z.string(),
      }),
      createSignal({
        pluginMetadata: testPluginMetadata({ pluginId: "system" }),
        event: "maintenance.scheduled",
        scope: "plugin",
        payloadSchema: z.string(),
      }),
    ];

    for (const signal of signals) {
      expect(signal.id).toMatch(/^[a-z]+(\.[a-z_]+)+$/);
    }
  });
});

describe("signal scope is required", () => {
  it("rejects a signal that does not choose how the frontend refreshes (type error)", () => {
    // Forgetting `scope` used to fall back to a plugin-wide refetch silently.
    // It is now a compile error; the directive below fails `bun run typecheck`
    // if the requirement is ever dropped.
    expect(() =>
      createSignal(
        // @ts-expect-error - `scope` is required
        {
          pluginMetadata: testPluginMetadata({ pluginId: "scoped" }),
          event: "forgot",
          payloadSchema: z.string(),
        },
      ),
    ).toThrow();
  });

  it("puts a resourceKey extractor on the signal for a scoped one", () => {
    const signal = createSignal({
      pluginMetadata: testPluginMetadata({ pluginId: "scoped" }),
      event: "one",
      payloadSchema: z.object({ id: z.string() }),
      scope: { resourceKey: (payload) => payload.id },
    });
    expect(signal.resourceKey?.({ id: "x" })).toBe("x");
  });

  it("has no extractor for a plugin-wide one", () => {
    const signal = createSignal({
      pluginMetadata: testPluginMetadata({ pluginId: "scoped" }),
      event: "wide",
      payloadSchema: z.string(),
      scope: "plugin",
    });
    expect(signal.resourceKey).toBeUndefined();
  });
});
