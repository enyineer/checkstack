import { describe, expect, test } from "bun:test";
import { defineAccessRule, defineCapabilities } from "../core/common/src/index.ts";
import {
  auditCapabilities,
  collectCapabilities,
  collectQualifiedRuleIds,
  exitCodeFor,
  formatAudit,
} from "./check-capabilities.logic.ts";

const read = defineAccessRule({ pluginId: "w" }, { resource: "widget", level: "read", description: "See" });
const manage = defineAccessRule({ pluginId: "w" }, { resource: "widget", level: "manage", description: "Change" });
const orphan = defineAccessRule({ pluginId: "w" }, { resource: "gadget", level: "read", description: "See" });

const caps = defineCapabilities(
  { pluginId: "w", title: "W" },
  {
    view: { title: "View widgets", description: "See.", level: "view", rules: [read] },
    admin: {
      title: "Manage widgets",
      description: "Change.",
      level: "admin",
      rules: [manage],
      requires: ["view"],
    },
  },
);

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

  test("clean audit exits 0 in every mode", () => {
    const audit = auditCapabilities({
      capabilities,
      ruleIds: ["w.widget.read", "w.widget.manage"],
    });
    expect(audit.unclaimedRules).toEqual([]);
    for (const mode of [{}, { strict: true }, { reportOnly: true }]) {
      expect(exitCodeFor({ audit, strict: false, reportOnly: false, ...mode })).toBe(0);
    }
  });

  test("unclaimed rules fail only in strict mode", () => {
    const audit = auditCapabilities({
      capabilities,
      ruleIds: ["w.widget.read", "w.widget.manage", "w.gadget.read"],
    });
    expect(audit.unclaimedRules).toEqual(["w.gadget.read"]);
    expect(exitCodeFor({ audit, strict: false, reportOnly: false })).toBe(0);
    expect(exitCodeFor({ audit, strict: true, reportOnly: false })).toBe(1);
    expect(formatAudit({ audit })).toContain("w.gadget.read");
  });

  test("registry issues and unknown rules fail by default, never in report-only", () => {
    const broken = defineCapabilities(
      { pluginId: "b", title: "B" },
      { x: { title: "", description: "d", level: "view", rules: [read] } },
    );
    const audit = auditCapabilities({
      capabilities: Object.values(broken),
      ruleIds: [],
    });
    expect(audit.registryIssues.map((i) => i.code)).toEqual(["missing-title"]);
    expect(audit.unknownRules).toEqual(["w.widget.read"]);
    expect(exitCodeFor({ audit, strict: false, reportOnly: false })).toBe(1);
    expect(exitCodeFor({ audit, strict: false, reportOnly: true })).toBe(0);
  });
});
