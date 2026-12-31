import { describe, expect, it } from "bun:test";
import { assertHookEmittable } from "./hook-ownership";

describe("assertHookEmittable", () => {
  const outside = { pluginId: "acme", firstParty: false };

  it("lets a plugin emit its own hooks and announce its own resources", () => {
    assertHookEmittable({ plugin: outside, hookId: "acme.feed.updated" });
    assertHookEmittable({ plugin: outside, hookId: "core.resource.created" });
  });

  it("refuses a hook of another plugin or of the platform", () => {
    for (const hookId of ["incident.incident.resolved", "core.plugin.installed"]) {
      expect(() => assertHookEmittable({ plugin: outside, hookId })).toThrow(
        /Plugin 'acme' cannot emit the hook.*\[CSP508\]/,
      );
    }
  });

  it("does not limit a built-in plugin", () => {
    assertHookEmittable({
      plugin: { pluginId: "problems", firstParty: true },
      hookId: "core.user.deleted",
    });
  });
});
