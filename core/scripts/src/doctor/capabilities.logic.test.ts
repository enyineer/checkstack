import { describe, expect, test } from "bun:test";
import { defineAccessRule, defineCapabilities } from "@checkstack/common";
import {
  auditCapabilities,
  collectCapabilities,
  collectQualifiedRuleIds,
  exitCodeFor,
  formatAudit,
} from "./capabilities.logic";

const read = defineAccessRule({ plugin: { pluginId: "w" }, label: "Widget", labelPlural: "Widgets", resource: "widget", level: "read", description: "See" });
const manage = defineAccessRule({ plugin: { pluginId: "w" }, label: "Widget", labelPlural: "Widgets", resource: "widget", level: "manage", description: "Change" });
const orphan = defineAccessRule({ plugin: { pluginId: "w" }, label: "Gadget", labelPlural: "Gadgets", resource: "gadget", level: "read", description: "See" });

const caps = defineCapabilities({
  plugin: { pluginId: "w", title: "W" },
  capabilities: {
    view: { title: "View widgets", description: "See.", level: "view", rules: [read] },
    admin: {
      title: "Manage widgets",
      description: "Change.",
      level: "admin",
      rules: [manage],
      requires: ["view"],
    },
  },
});

describe("collectors", () => {
  test("collect capabilities and rules from nested exports, once each", () => {
    const mod = { widgetCapabilities: caps, again: caps, widgetAccess: { widget: { read, manage }, orphan } };
    expect(collectCapabilities({ modules: [mod] }).map((c) => c.id)).toEqual([
      "w.view",
      "w.admin",
    ]);
    expect(collectQualifiedRuleIds({ modules: [mod] })).toEqual([
      "w.gadget.read",
      "w.widget.manage",
      "w.widget.read",
    ]);
  });

  test("ignores unrelated exports", () => {
    expect(collectCapabilities({ modules: [{ a: 1, b: { c: "x" } }] })).toEqual([]);
  });
});

describe("auditCapabilities and exit codes", () => {
  const capabilities = Object.values(caps);

  test("clean audit exits 0", () => {
    const audit = auditCapabilities({
      capabilities,
      ruleIds: ["w.widget.read", "w.widget.manage"],
    });
    expect(audit.unclaimedRules).toEqual([]);
    expect(exitCodeFor({ audit })).toBe(0);
  });

  test("unclaimed rules fail", () => {
    const audit = auditCapabilities({
      capabilities,
      ruleIds: ["w.widget.read", "w.widget.manage", "w.gadget.read"],
    });
    expect(audit.unclaimedRules).toEqual(["w.gadget.read"]);
    expect(exitCodeFor({ audit })).toBe(1);
    expect(formatAudit({ audit })).toContain("w.gadget.read");
  });

  test("registry issues and unknown rules fail", () => {
    const broken = defineCapabilities({
      plugin: { pluginId: "b", title: "B" },
      capabilities: { x: { title: "", description: "d", level: "view", rules: [read] } },
    });
    const audit = auditCapabilities({
      capabilities: Object.values(broken),
      ruleIds: [],
    });
    expect(audit.registryIssues.map((i) => i.code)).toEqual(["missing-title"]);
    expect(audit.unknownRules).toEqual(["w.widget.read"]);
    expect(exitCodeFor({ audit })).toBe(1);
  });
});
