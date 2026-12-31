import { describe, expect, test } from "bun:test";
import {
  defineAccessRule,
  defineResource,
  flattenAccessRules,
} from "./access-utils";
import {
  deriveResourceCapabilities,
  presetForLevel,
  validateCapabilityRegistry,
} from "./capabilities";

const meta = { pluginId: "widgets", title: "Widgets" };

const widget = defineResource({
  plugin: meta,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "See widgets", isPublic: true },
    operate: { description: "Run widgets" },
    manage: { description: "Edit widgets" },
  },
});

describe("defineResource", () => {
  test("derives the qualified resource type from plugin id and noun", () => {
    expect(String(widget.type)).toBe("widgets.widget");
  });

  test("builds rule ids as <noun>.<level> in read, operate, manage order", () => {
    expect(widget.allRules.map((rule) => rule.id)).toEqual([
      "widget.read",
      "widget.operate",
      "widget.manage",
    ]);
    expect(widget.rules.read.pluginId).toBe("widgets");
    expect(widget.rules.read.isPublic).toBe(true);
    expect(widget.rules.manage.isPublic).toBeUndefined();
  });

  test("omits operate when not declared", () => {
    const simple = defineResource({
      plugin: meta,
      id: "gadget",
      label: "Gadget",
      labelPlural: "Gadgets",
      levels: { read: { description: "r" }, manage: { description: "m" } },
    });
    expect(Object.keys(simple.rules)).toEqual(["read", "manage"]);
    expect(simple.allRules).toHaveLength(2);
  });

  test("keeps the plural it is given", () => {
    expect(widget.labelPlural).toBe("Widgets");
    const dependency = defineResource({
      plugin: meta,
      id: "dependency",
      label: "Dependency",
      labelPlural: "Dependencies",
      levels: { read: { description: "r" }, manage: { description: "m" } },
    });
    expect(dependency.labelPlural).toBe("Dependencies");
  });

  test("rejects a noun that contains a dot or uppercase", () => {
    for (const noun of ["a.b", "Widget", "1x", ""]) {
      expect(() =>
        defineResource({
          plugin: meta,
          id: noun,
          label: "X",
          labelPlural: "Xs",
          levels: { read: { description: "r" }, manage: { description: "m" } },
        }),
      ).toThrow(/Invalid resource noun/);
    }
  });
});

describe("defineAccessRule", () => {
  test("creates one standalone rule with the owning plugin id", () => {
    const rule = defineAccessRule({
      plugin: meta, label: "Settings", labelPlural: "Settingses",
      resource: "settings",
      level: "manage",
      description: "Change settings",
    });
    expect(rule.id).toBe("settings.manage");
    expect(rule.pluginId).toBe("widgets");
    expect(rule.level).toBe("manage");
  });
});

describe("flattenAccessRules", () => {
  test("collects nested rules once, whatever the record shape", () => {
    const standalone = defineAccessRule({
      plugin: meta, label: "Extra", labelPlural: "Extras",
      resource: "extra",
      level: "read",
      description: "Extra",
    });
    const flat = flattenAccessRules({
      widget: widget.rules,
      nested: { deeper: { standalone } },
      again: standalone,
    });
    expect(flat.map((rule) => rule.id).toSorted()).toEqual([
      "extra.read",
      "widget.manage",
      "widget.operate",
      "widget.read",
    ]);
  });
});

describe("deriveResourceCapabilities", () => {
  test("chains view, operate and manage and follows the public flag", () => {
    const capabilities = deriveResourceCapabilities({
      pluginMetadata: meta,
      resource: widget,
    });
    expect(capabilities.map((c) => c.id)).toEqual([
      "widgets.widgetView",
      "widgets.widgetOperate",
      "widgets.widgetManage",
    ]);
    expect(capabilities[0]?.publicSafe).toBe(true);
    expect(capabilities[0]?.title).toBe("View widgets");
    expect(capabilities[1]?.requires).toEqual(["widgets.widgetView"]);
    expect(capabilities[2]?.requires).toEqual(["widgets.widgetOperate"]);
    expect(capabilities.flatMap((c) => c.ruleIds)).toEqual(
      widget.allRules.map((rule) => `widgets.${rule.id}`),
    );
  });

  test("manage requires view when there is no operate level", () => {
    const simple = defineResource({
      plugin: meta,
      id: "gadget",
      label: "Gadget",
      labelPlural: "Gadgets",
      levels: { read: { description: "r" }, manage: { description: "m" } },
    });
    const capabilities = deriveResourceCapabilities({
      pluginMetadata: meta,
      resource: simple,
    });
    expect(capabilities.map((c) => c.id)).toEqual([
      "widgets.gadgetView",
      "widgets.gadgetManage",
    ]);
    expect(capabilities[1]?.requires).toEqual(["widgets.gadgetView"]);
  });

  test("produces a registry that validates and feeds the Viewer preset", () => {
    const capabilities = deriveResourceCapabilities({
      pluginMetadata: meta,
      resource: widget,
    });
    expect(validateCapabilityRegistry({ capabilities })).toEqual([]);
    const viewer = presetForLevel({ level: "view", registry: capabilities });
    expect(viewer.capabilityIds).toContain("widgets.widgetView");
    expect(viewer.capabilityIds).not.toContain("widgets.widgetManage");
  });
});
