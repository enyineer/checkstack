import { type NotificationAcknowledgeAction } from "@checkstack/notification-backend-api";
import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { PluginMetadata } from "@checkstack/common";
import { createAcknowledgeActionRegistry } from "./acknowledge-actions";

const plugin = (pluginId: string) => ({ pluginId }) as PluginMetadata;
const action = (id: string): NotificationAcknowledgeAction => ({
  id,
  label: "Acknowledge",
  params: new Versioned({ version: 1, schema: z.object({}) }),
  execute: async () => ({ status: "done", message: "ok" }),
});

describe("createAcknowledgeActionRegistry", () => {
  it("rejects an id outside the contributing plugin's namespace", () => {
    const registry = createAcknowledgeActionRegistry();
    expect(() =>
      registry
        .extensionPoint({ plugin: plugin("evil") })
        .register(action("triage.acknowledge")),
    ).toThrow(/namespace of plugin 'triage'/);
  });

  it("throws on a duplicate id", () => {
    const registry = createAcknowledgeActionRegistry();
    const handle = registry.extensionPoint({ plugin: plugin("triage") });
    handle.register(action("triage.acknowledge"));
    expect(() => handle.register(action("triage.acknowledge"))).toThrow(
      "triage.acknowledge",
    );
  });

  it("drops an uninstalled plugin's actions only", () => {
    const registry = createAcknowledgeActionRegistry();
    registry
      .extensionPoint({ plugin: plugin("triage") })
      .register(action("triage.acknowledge"));
    registry
      .extensionPoint({ plugin: plugin("other") })
      .register(action("other.ack"));
    unregisterAllRegistriesByOwner({ pluginId: "triage" });
    expect(registry.list().map((a) => a.id)).toEqual(["other.ack"]);
    expect(registry.get("triage.acknowledge")).toBeUndefined();
  });
});
