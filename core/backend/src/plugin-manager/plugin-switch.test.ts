import { describe, expect, it } from "bun:test";
import { groupByBundle } from "../services/plugin-installers/runtime-plugin-files";
import { installChangeOf } from "../services/plugin-manager-orchestrator";
import { holdDeliveries, releaseDeliveries, whenDeliverable } from "./delivery-hold";
import { PluginHttpHandlers } from "./plugin-http-handlers";

const handler = async () => new Response();

describe("PluginHttpHandlers", () => {
  it("gives a path one owner, and frees it when the plugin leaves", () => {
    const handlers = new PluginHttpHandlers();
    handlers.add({ path: "/api/acme/hook", handler, owner: "acme" });
    expect(() =>
      handlers.add({ path: "/api/acme/hook", handler, owner: "other" }),
    ).toThrow("already served by plugin 'acme', so plugin 'other' cannot serve it too");
    handlers.removeByOwner({ owner: "acme" });
    expect(handlers.size).toBe(0);
    // The next version mounts it again.
    handlers.add({ path: "/api/acme/hook", handler, owner: "acme" });
  });
});

describe("holding deliveries during a switch", () => {
  it("makes a delivery wait for the new version, and only that plugin's", async () => {
    const order: string[] = [];
    holdDeliveries({ pluginId: "acme" });
    const waiting = whenDeliverable({ pluginId: "acme" }).then(() => order.push("acme"));
    await whenDeliverable({ pluginId: "other" });
    order.push("other", "switched");
    releaseDeliveries({ pluginId: "acme" });
    await waiting;
    expect(order).toEqual(["other", "switched", "acme"]);
  });
});

describe("installChangeOf", () => {
  it.each([
    [undefined, "1.0.0", "install"],
    ["1.0.0", "1.0.0", "reinstall"],
    ["1.0.0", "1.1.0", "upgrade"],
    ["1.10.0", "1.9.0", "downgrade"],
    ["1.0.0", "1.0.0-rc.1", "downgrade"],
  ] as const)("%s -> %s is %s", (installed, incoming, change) => {
    expect(installChangeOf({ installed, incoming })).toBe(change);
  });
});

describe("groupByBundle", () => {
  it("keeps the packages of a bundle together", () => {
    const row = (name: string, bundleId: string | null) => ({ name, bundleId });
    expect(
      groupByBundle([row("a-backend", "1"), row("solo", null), row("a-common", "1")]).map(
        (group) => group.map(({ name }) => name),
      ),
    ).toEqual([["a-backend", "a-common"], ["solo"]]);
  });
});
