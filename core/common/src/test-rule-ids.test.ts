import { describe, expect, it } from "bun:test";
import { defineAccessRule } from "./access-utils";
import { testPluginMetadata } from "./plugin-metadata";
import { testRuleIds } from "./test-rule-ids";

const read = defineAccessRule({
  plugin: testPluginMetadata({ pluginId: "widget" }),
  resource: "item",
  label: "Item",
  labelPlural: "Items",
  level: "read",
  description: "Read items",
});

describe("testRuleIds", () => {
  it("takes rules, qualified ids and the wildcard", () => {
    expect(testRuleIds({ rules: [read, "catalog.system.read", "*"] })).toEqual([
      "widget.item.read",
      "catalog.system.read",
      "*",
    ]);
  });

  it("refuses the unqualified `rule.id`, which grants nothing", () => {
    expect(() => testRuleIds({ rules: [read.id] })).toThrow(
      /"item\.read" is not a qualified access rule id.*Pass the rule itself/,
    );
  });
});
