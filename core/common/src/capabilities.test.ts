import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { defineAccessRule } from "./access-utils";
import {
  PRESET_ROLES,
  defineCapabilities,
  presetForLevel,
  resolveCapabilityClosure,
  rulesForCapabilities,
  validateCapabilityRegistry,
  type CapabilityDefinition,
} from "./capabilities";

const rule = ({ pluginId, resource, level }: { pluginId: string; resource: string; level: "read" | "operate" | "manage" }) =>
  defineAccessRule({ plugin: { pluginId: pluginId }, label: "Test", labelPlural: "Tests", resource: resource, level: level, description: "x" });

const catalog = defineCapabilities({
  plugin: { pluginId: "catalog", title: "Catalog" },
  capabilities: {
    viewSystems: {
      title: "View systems",
      description: "See systems.",
      level: "view",
      rules: [rule({ pluginId: "catalog", resource: "system", level: "read" })],
      publicSafe: true,
    },
  },
});

const incident = defineCapabilities({
  plugin: { pluginId: "incident", title: "Incident" },
  capabilities: {
    view: {
      title: "View incidents",
      description: "See incidents.",
      level: "view",
      rules: [rule({ pluginId: "incident", resource: "incident", level: "read" })],
      requires: [catalog.viewSystems.ref],
      publicSafe: true,
    },
    respond: {
      title: "Respond to incidents",
      description: "Post updates and resolve.",
      level: "operate",
      rules: [rule({ pluginId: "incident", resource: "incident", level: "operate" })],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    manage: {
      title: "Manage incidents",
      description: "Edit and delete.",
      level: "admin",
      rules: [rule({ pluginId: "incident", resource: "incident", level: "manage" })],
      requires: ["respond"],
    },
  },
});

const registry: CapabilityDefinition[] = [
  ...Object.values(catalog),
  ...Object.values(incident),
];

describe("defineCapabilities", () => {
  test("qualifies ids, rules and requires", () => {
    expect(incident.respond.id).toBe("incident.respond");
    expect(incident.respond.ruleIds).toEqual(["incident.incident.operate"]);
    expect(incident.respond.requires).toEqual(["incident.view"]);
    expect(incident.view.requires).toEqual(["catalog.viewSystems"]);
    expect(incident.view.ref.capabilityId).toBe("incident.view");
    expect(incident.view.publicSafe).toBe(true);
    expect(incident.manage.publicSafe).toBe(false);
    expect(incident.respond.scopedBy).toEqual({
      type: "catalog.system",
      via: "systemIds",
    });
  });

  test("qualifies a rule by its own plugin, not the capability's plugin", () => {
    const cross = defineCapabilities({
      plugin: { pluginId: "mine", title: "Mine" },
      capabilities: {
        x: {
          title: "X",
          description: "X.",
          level: "view",
          rules: [rule({ pluginId: "theirs", resource: "thing", level: "read" })],
        },
      },
    });
    expect(cross.x.ruleIds).toEqual(["theirs.thing.read"]);
  });

  test("rejects keys with dots", () => {
    expect(() =>
      defineCapabilities({
        plugin: { pluginId: "p", title: "P" },
        capabilities: { "a.b": { title: "t", description: "d", level: "view", rules: [] } },
      }),
    ).toThrow(/Invalid capability key/);
  });
});

describe("resolveCapabilityClosure", () => {
  test("includes transitive requires, dependencies first", () => {
    const { capabilities, unknown } = resolveCapabilityClosure({
      ids: ["incident.manage"],
      registry,
    });
    expect(capabilities.map((c) => c.id)).toEqual([
      "catalog.viewSystems",
      "incident.view",
      "incident.respond",
      "incident.manage",
    ]);
    expect(unknown).toEqual([]);
  });

  test("is deterministic regardless of input order and duplicates", () => {
    const a = resolveCapabilityClosure({
      ids: ["incident.respond", "catalog.viewSystems", "incident.respond"],
      registry,
    });
    const b = resolveCapabilityClosure({
      ids: ["catalog.viewSystems", "incident.respond"],
      registry,
    });
    expect(a.capabilities.map((c) => c.id)).toEqual(
      b.capabilities.map((c) => c.id),
    );
  });

  test("reports unknown ids and accepts a map registry", () => {
    const map = new Map(registry.map((c) => [c.id, c] as const));
    const { capabilities, unknown } = resolveCapabilityClosure({
      ids: ["nope.x", "catalog.viewSystems"],
      registry: map,
    });
    expect(unknown).toEqual(["nope.x"]);
    expect(capabilities.map((c) => c.id)).toEqual(["catalog.viewSystems"]);
  });
});

describe("rulesForCapabilities", () => {
  test("unions the rules of the closure, sorted", () => {
    expect(rulesForCapabilities({ ids: ["incident.respond"], registry })).toEqual(
      [
        "catalog.system.read",
        "incident.incident.operate",
        "incident.incident.read",
      ],
    );
  });
});

describe("validateCapabilityRegistry", () => {
  const codes = (capabilities: readonly CapabilityDefinition[]): string[] =>
    validateCapabilityRegistry({ capabilities }).map((i) => i.code);

  test("a valid registry has no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: registry })).toEqual([]);
  });

  test("defineCapabilities carries the plugin's display title on every capability", () => {
    const defined = defineCapabilities({
      plugin: { pluginId: "gitops", title: "GitOps" },
      capabilities: { a: { title: "A", description: "A", level: "view", rules: [] } },
    });
    expect(defined.a.pluginTitle).toBe("GitOps");
  });

  test("a plugin without a display title is reported with a fix", () => {
    const untitled = defineCapabilities({
      plugin: { pluginId: "raw", title: "" },
      capabilities: { a: { title: "A", description: "A", level: "view", rules: [] } },
    });
    const issues = validateCapabilityRegistry({ capabilities: [untitled.a] });
    expect(issues.map((i) => i.code)).toEqual(["missing-plugin-title"]);
    expect(issues[0]!.fix).toContain("title");
  });

  test("reports unknown requires, missing text, duplicates", () => {
    const broken = defineCapabilities({
      plugin: { pluginId: "x", title: "X" },
      capabilities: {
        a: { title: "", description: "", level: "view", rules: [], requires: [catalog.viewSystems.ref] },
        b: { title: "B", description: "B", level: "view", rules: [], requires: [{ capabilityId: "ghost.cap" }] },
      },
    });
    const list = [...Object.values(broken), broken.a];
    expect(codes(list).toSorted()).toEqual(
      [
        "duplicate-id",
        "missing-description",
        "missing-title",
        "unknown-requires",
        "unknown-requires",
      ].toSorted(),
    );
  });

  test("reports a cycle once", () => {
    const cyc = defineCapabilities({
      plugin: { pluginId: "c", title: "C" },
      capabilities: {
        a: { title: "A", description: "A", level: "view", rules: [], requires: ["b"] },
        b: { title: "B", description: "B", level: "view", rules: [], requires: ["a"] },
      },
    });
    const issues = validateCapabilityRegistry({
      capabilities: Object.values(cyc),
    });
    expect(issues.filter((i) => i.code === "requires-cycle")).toHaveLength(1);
  });

  test("reports a rule claimed by two capabilities", () => {
    const shared = rule({ pluginId: "s", resource: "r", level: "read" });
    const two = defineCapabilities({
      plugin: { pluginId: "s", title: "S" },
      capabilities: {
        a: { title: "A", description: "A", level: "view", rules: [shared] },
        b: { title: "B", description: "B", level: "view", rules: [shared] },
      },
    });
    expect(codes(Object.values(two))).toEqual(["rule-claimed-twice"]);
  });

  test("reports a publicSafe capability requiring a non-publicSafe one", () => {
    const mixed = defineCapabilities({
      plugin: { pluginId: "m", title: "M" },
      capabilities: {
        base: { title: "Base", description: "Base", level: "view", rules: [] },
        pub: { title: "Pub", description: "Pub", level: "view", rules: [], publicSafe: true, requires: ["base"] },
      },
    });
    expect(codes(Object.values(mixed))).toEqual(["public-safe-requires-unsafe"]);
  });

  test("reports a requirement on a higher level", () => {
    const up = defineCapabilities({
      plugin: { pluginId: "u", title: "U" },
      capabilities: {
        hi: { title: "Hi", description: "Hi", level: "edit", rules: [] },
        lo: { title: "Lo", description: "Lo", level: "view", rules: [], requires: ["hi"] },
      },
    });
    expect(codes(Object.values(up))).toEqual(["requires-higher-level"]);
  });

  test("returns every issue at once, each with a fix", () => {
    const bad = defineCapabilities({
      plugin: { pluginId: "z", title: "Z" },
      capabilities: {
        a: { title: "", description: "d", level: "view", rules: [], requires: [{ capabilityId: "q.q" }] },
      },
    });
    const issues = validateCapabilityRegistry({ capabilities: Object.values(bad) });
    expect(issues.length).toBe(2);
    expect(issues.every((i) => i.fix.length > 0 && i.capabilityId === "z.a")).toBe(true);
  });
});

describe("presets", () => {
  test("PRESET_ROLES are viewer, responder, editor, admin", () => {
    expect(PRESET_ROLES.map((p) => p.id)).toEqual([
      "viewer",
      "responder",
      "editor",
      "admin",
    ]);
    for (const preset of PRESET_ROLES) {
      expect(preset.title).not.toBe("");
      expect(preset.description).not.toContain("—");
    }
  });

  test("are cumulative by level", () => {
    const viewer = presetForLevel({ level: "view", registry });
    expect(viewer.capabilityIds).toEqual(["catalog.viewSystems", "incident.view"]);
    expect(viewer.wildcard).toBe(false);

    const responder = presetForLevel({ level: "operate", registry });
    expect(responder.capabilityIds).toEqual([
      "catalog.viewSystems",
      "incident.respond",
      "incident.view",
    ]);

    const editor = presetForLevel({ level: "edit", registry });
    expect(editor.capabilityIds).toEqual(responder.capabilityIds);

    const admin = presetForLevel({ level: "admin", registry });
    expect(admin.wildcard).toBe(true);
    expect(admin.capabilityIds).toHaveLength(registry.length);
  });
});
