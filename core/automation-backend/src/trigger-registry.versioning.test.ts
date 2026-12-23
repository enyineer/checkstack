import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned, defineHook, migrationChain } from "@checkstack/backend-api";
import { defineTrigger } from "@checkstack/automation-backend-api";
import { createTriggerRegistry } from "./trigger-registry";
import { migrateTriggerPayload } from "./dispatch/trigger-payload-version";

const plugin = testPluginMetadata({ pluginId: "owner" });
const hook = defineHook({
  plugin: { pluginId: "owner" },
  id: "thing",
  payload: z.object({ id: z.string() }),
});

describe("trigger aliases", () => {
  it("resolves a former qualified id to the current trigger", () => {
    const registry = createTriggerRegistry();
    registry.register(
      defineTrigger({ category: "Test",
        id: "moved",
        label: "Moved",
        payloadSchema: z.object({ id: z.string() }),
        hook,
        aliases: ["automation.moved"],
      }),
      plugin,
    );
    expect(registry.getTrigger("owner.moved")?.qualifiedId).toBe("owner.moved");
    expect(registry.getTrigger("automation.moved")?.qualifiedId).toBe(
      "owner.moved",
    );
    expect(registry.hasTrigger("automation.moved")).toBe(true);
    expect(registry.hasTrigger("automation.other")).toBe(false);
  });

  it("does not let an alias shadow a trigger registered under that id", () => {
    const registry = createTriggerRegistry();
    registry.register(
      defineTrigger({ category: "Test",
        id: "a",
        label: "A",
        payloadSchema: z.object({ id: z.string() }),
        hook,
      }),
      testPluginMetadata({ pluginId: "automation" }),
    );
    registry.register(
      defineTrigger({ category: "Test",
        id: "b",
        label: "B",
        payloadSchema: z.object({ id: z.string() }),
        hook,
        aliases: ["automation.a"],
      }),
      plugin,
    );
    expect(registry.getTrigger("automation.a")?.ownerPluginId).toBe(
      "automation",
    );
  });
});

describe("trigger payload versions", () => {
  const v2 = new Versioned({
    version: 2,
    schema: z.object({ id: z.string(), severity: z.string() }),
    migrations: migrationChain<{ id: string }>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "add severity",
      migrate: (data) => ({ ...data, severity: "info" }),
    }),
  });

  it("defaults a bare zod payload to version 1 and keeps a Versioned one's version", () => {
    const registry = createTriggerRegistry();
    registry.register(
      defineTrigger({ category: "Test",
        id: "plain",
        label: "Plain",
        payloadSchema: z.object({ id: z.string() }),
        hook,
      }),
      plugin,
    );
    registry.register(
      defineTrigger({ category: "Test",
        id: "versioned",
        label: "Versioned",
        payloadSchema: v2,
        hook: defineHook({
          plugin: { pluginId: "owner" },
          id: "v2",
          payload: z.object({ id: z.string(), severity: z.string() }),
        }),
      }),
      plugin,
    );
    expect(registry.getTrigger("owner.plain")?.payloadVersion).toBe(1);
    expect(registry.getTrigger("owner.versioned")?.payloadVersion).toBe(2);
  });

  it("migrates a stored payload older than the trigger's version, and only then", async () => {
    const registry = createTriggerRegistry();
    registry.register(
      defineTrigger({ category: "Test",
        id: "versioned",
        label: "Versioned",
        payloadSchema: v2,
        hook: defineHook({
          plugin: { pluginId: "owner" },
          id: "v2",
          payload: z.object({ id: z.string(), severity: z.string() }),
        }),
      }),
      plugin,
    );
    const migrated = await migrateTriggerPayload({
      triggers: registry,
      eventId: "owner.versioned",
      payload: { id: "1" },
      storedVersion: 1,
    });
    expect(migrated).toEqual({ id: "1", severity: "info" });
    const current = { id: "1", severity: "high" };
    expect(
      await migrateTriggerPayload({
        triggers: registry,
        eventId: "owner.versioned",
        payload: current,
        storedVersion: 2,
      }),
    ).toBe(current);
    const orphan = { id: "x" };
    expect(
      await migrateTriggerPayload({
        triggers: registry,
        eventId: "gone.trigger",
        payload: orphan,
        storedVersion: 1,
      }),
    ).toBe(orphan);
  });
});
