import { describe, expect, test } from "bun:test";
import { defineAccessRule, defineResource, isAccessRuleSatisfied } from "./access-utils";

describe("isAccessRuleSatisfied - qualified ids", () => {
  // Granted ids are stored fully-qualified (`{pluginId}.{ruleId}`); rules carry
  // their owning pluginId so the check qualifies before matching. This prevents
  // collisions when two plugins define the same short rule id.
  const incidentRead = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "read", description: "" });
  const incidentManage = defineAccessRule({ plugin: { pluginId: "incident" }, label: "Incident", labelPlural: "Incidents", resource: "incident", level: "manage", description: "" });

  test("matches a qualified granted id", () => {
    expect(
      isAccessRuleSatisfied(["incident.incident.read"], incidentRead),
    ).toBe(true);
  });

  test("does NOT match the unqualified id when a pluginId is set", () => {
    // The whole point: a bare "incident.read" grant must not satisfy a rule that
    // belongs to the "incident" plugin (collision safety).
    expect(isAccessRuleSatisfied(["incident.read"], incidentRead)).toBe(false);
  });

  test("does not collide across plugins with the same short id", () => {
    // Plugin A granted; plugin B's identically-named rule must NOT be satisfied.
    const ruleA = defineAccessRule({ plugin: { pluginId: "plugin-a" }, label: "Thing", labelPlural: "Things", resource: "thing", level: "read", description: "" });
    const ruleB = defineAccessRule({ plugin: { pluginId: "plugin-b" }, label: "Thing", labelPlural: "Things", resource: "thing", level: "read", description: "" });
    const granted = ["plugin-a.thing.read"];
    expect(isAccessRuleSatisfied(granted, ruleA)).toBe(true);
    expect(isAccessRuleSatisfied(granted, ruleB)).toBe(false);
  });

  test("manage grant escalates to read (qualified)", () => {
    expect(
      isAccessRuleSatisfied(["incident.incident.manage"], incidentRead),
    ).toBe(true);
  });

  test("read grant does NOT escalate to manage", () => {
    expect(
      isAccessRuleSatisfied(["incident.incident.read"], incidentManage),
    ).toBe(false);
  });

  test("wildcard satisfies anything", () => {
    expect(isAccessRuleSatisfied(["*"], incidentManage)).toBe(true);
  });

  test("defineResource stamps pluginId on both levels", () => {
    const pair = defineResource({ plugin: { pluginId: "catalog" }, id: "system", label: "System", labelPlural: "Systems", levels: { read: { description: "" }, manage: { description: "" } } }).rules;
    expect(pair.read.pluginId).toBe("catalog");
    expect(pair.manage.pluginId).toBe("catalog");
    expect(isAccessRuleSatisfied(["catalog.system.read"], pair.read)).toBe(true);
    expect(isAccessRuleSatisfied(["catalog.system.manage"], pair.read)).toBe(
      true,
    ); // escalation
  });

  test("only the qualified form is ever matched (no unqualified fallback)", () => {
    const rule = defineAccessRule({ plugin: { pluginId: "auth" }, label: "Teams", labelPlural: "Teamses", resource: "teams", level: "read", description: "" });
    expect(isAccessRuleSatisfied(["auth.teams.read"], rule)).toBe(true);
    // A bare, unqualified grant must NEVER satisfy a qualified rule.
    expect(isAccessRuleSatisfied(["teams.read"], rule)).toBe(false);
    expect(isAccessRuleSatisfied([], rule)).toBe(false);
  });
});

import { isRuleGranted, parseQualifiedRuleId } from "./access-utils";

describe("isRuleGranted - level implication", () => {
  const levels = ["read", "operate", "manage"] as const;
  const id = (level: string) => `foo.bar.${level}`;

  test("wildcard grants every level", () => {
    for (const level of levels) {
      expect(isRuleGranted({ granted: ["*"], rule: id(level) })).toBe(true);
    }
  });

  test("a higher level implies every lower level, never a higher one", () => {
    for (const held of levels) {
      for (const needed of levels) {
        const expected = levels.indexOf(held) >= levels.indexOf(needed);
        expect(isRuleGranted({ granted: [id(held)], rule: id(needed) })).toBe(
          expected,
        );
      }
    }
  });

  test("does not imply across resources or plugins", () => {
    expect(
      isRuleGranted({ granted: ["foo.baz.manage"], rule: "foo.bar.read" }),
    ).toBe(false);
    expect(
      isRuleGranted({ granted: ["other.bar.manage"], rule: "foo.bar.read" }),
    ).toBe(false);
  });

  test("does not confuse a dotted resource with its prefix", () => {
    expect(
      isRuleGranted({
        granted: ["auth.widgets.manage"],
        rule: "auth.widgets.create.manage",
      }),
    ).toBe(false);
    expect(
      isRuleGranted({
        granted: ["auth.widgets.create.manage"],
        rule: "auth.widgets.create.read",
      }),
    ).toBe(true);
  });

  test("accepts a rule object and never matches a bare id", () => {
    const rule = defineAccessRule({ plugin: { pluginId: "foo" }, label: "Bar", labelPlural: "Bars", resource: "bar", level: "read", description: "" });
    expect(isRuleGranted({ granted: ["foo.bar.manage"], rule })).toBe(true);
    expect(isRuleGranted({ granted: ["bar.read"], rule })).toBe(false);
    expect(isRuleGranted({ granted: [], rule })).toBe(false);
  });

  test("ids without a known level only match exactly", () => {
    expect(isRuleGranted({ granted: ["x.y.z"], rule: "x.y.z" })).toBe(true);
    expect(isRuleGranted({ granted: ["x.y.manage"], rule: "x.y.z" })).toBe(
      false,
    );
  });

  test("parseQualifiedRuleId", () => {
    expect(parseQualifiedRuleId({ qualifiedId: "a.b.operate" })).toEqual({
      prefix: "a.b",
      level: "operate",
    });
    expect(parseQualifiedRuleId({ qualifiedId: "a.b.zzz" })).toBeUndefined();
  });
});

describe("defineResource with operate", () => {
  test("adds an operate rule between read and manage", () => {
    const pair = defineResource({
      plugin: { pluginId: "foo" },
      id: "widget", label: "Widget", labelPlural: "Widgets", levels: {
        read: { description: "See widgets" },
        operate: { description: "Run widgets" },
        manage: { description: "Edit widgets" },
      } }).rules;
    expect(pair.operate.id).toBe("widget.operate");
    expect(pair.operate.level).toBe("operate");
    expect(isRuleGranted({ granted: ["foo.widget.manage"], rule: pair.operate })).toBe(true);
    expect(isRuleGranted({ granted: ["foo.widget.operate"], rule: pair.read })).toBe(true);
    expect(isRuleGranted({ granted: ["foo.widget.operate"], rule: pair.manage })).toBe(false);
  });

  test("keeps the two-level shape without operate", () => {
    const pair = defineResource({ plugin: { pluginId: "foo" }, id: "widget", label: "Widget", labelPlural: "Widgets", levels: { read: { description: "a" }, manage: { description: "b" } } }).rules;
    expect(Object.keys(pair).toSorted()).toEqual(["manage", "read"]);
  });
});
