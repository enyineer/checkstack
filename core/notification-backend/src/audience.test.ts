import { affectedResourceIds } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { createNotificationAudienceRegistry } from "./audience";

describe("affectedResourceIds", () => {
  const about = [
    {
      targetTypeId: "widget.part",
      resourceKey: "p1",
      parents: [{ targetTypeId: "widget.box", resourceKey: "b1" }],
    },
    { targetTypeId: "widget.box", resourceKey: "b1" },
  ];

  it("prefers subjects of the sink's type", () => {
    expect(
      affectedResourceIds({
        resourceType: "widget.box",
        affected: { subjects: [{ kind: "widget.box", id: "b9" }, { kind: "other", id: "o" }], about },
      }),
    ).toEqual(["b9"]);
  });

  it("falls back to the resources and parents it is about, de-duplicated", () => {
    expect(affectedResourceIds({ resourceType: "widget.box", affected: { about } })).toEqual(["b1"]);
    expect(affectedResourceIds({ resourceType: "widget.part", affected: { about } })).toEqual(["p1"]);
    expect(affectedResourceIds({ resourceType: "none", affected: { about } })).toEqual([]);
  });
});

describe("createNotificationAudienceRegistry", () => {
  const sink = { id: "subscribers", resourceType: "catalog.system", deliver: async () => {} };

  it("keeps sinks in registration order, qualifies their ids and drops an uninstalled plugin's sink", () => {
    const registry = createNotificationAudienceRegistry();
    const a = { ...sink };
    const b = { ...sink };
    registry.extensionPoint({ plugin: { pluginId: "status-page" } as never }).register(a);
    registry.extensionPoint({ plugin: { pluginId: "other-audience" } as never }).register(b);
    expect(registry.list().map((s) => s.id)).toEqual([
      "status-page.subscribers",
      "other-audience.subscribers",
    ]);
    unregisterAllRegistriesByOwner({ pluginId: "status-page" });
    expect(registry.list().map((s) => s.id)).toEqual(["other-audience.subscribers"]);
  });

  it("throws on a duplicate sink id naming both plugins, and two sinks of one resource type coexist", () => {
    const registry = createNotificationAudienceRegistry();
    registry.extensionPoint({ plugin: { pluginId: "status-page" } as never }).register(sink);
    registry.extensionPoint({ plugin: { pluginId: "status-page" } as never }).register({ ...sink, id: "digest" });
    expect(registry.list()).toHaveLength(2);
    expect(() =>
      registry.extensionPoint({ plugin: { pluginId: "status-page" } as never }).register(sink),
    ).toThrow(/status-page/);
  });
});
