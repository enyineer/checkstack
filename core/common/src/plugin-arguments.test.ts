import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "./access-utils";
import { defineHook } from "./hooks";
import { pluginErrorCodeOf } from "./plugin-errors";
import { definePluginMetadata } from "./plugin-metadata";

const metadata = definePluginMetadata({ pluginId: "acme-feeds", title: "Feeds" });

/** A call the types refuse, as a plugin in plain JavaScript makes it. */
const untyped = (helper: unknown, ...args: unknown[]): unknown => {
  try {
    return (helper as (...args: unknown[]) => unknown)(...args);
  } catch (error) {
    return error;
  }
};

describe("a helper called without an argument it needs", () => {
  it("names itself and `plugin` when called with the metadata first", () => {
    const error = untyped(defineAccessRule, metadata, { resource: "item", level: "read" });
    expect(pluginErrorCodeOf(error)).toBe("CSP317");
    expect(String(error)).toContain("defineAccessRule: the argument `plugin` is missing.");
    expect(String(error)).toContain("defineAccessRule({ plugin: pluginMetadata, ... })");
  });

  it("names any other missing argument", () => {
    const rule = { plugin: metadata, resource: "item", level: "read", label: "Item", description: "Read." };
    expect(String(untyped(defineAccessRule, rule))).toContain(
      "defineAccessRule: the argument `labelPlural` is missing.",
    );
    // Used to become the id "acme-feeds.undefined".
    expect(String(untyped(defineHook, { plugin: metadata }))).toContain(
      "defineHook: the argument `id` is missing.",
    );
  });
});
