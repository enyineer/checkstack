import { ResourceInheritanceRegistry, type ResourceResolverRegistry } from "@checkstack/backend-api/host";
import { describe, expect, it } from "bun:test";
import {
  defineCapabilities,
  defineResource,
  foreignResourceType,
  type AccessRule,
  type CapabilityDefinition,
} from "@checkstack/common";

import { createResourceRegistrar } from "./resource-registration";

const metadata = { pluginId: "widgets", title: "Widgets" };

const widget = defineResource({
  plugin: metadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "See widgets" },
    manage: { description: "Edit widgets" },
  },
});

function setup() {
  const rules: AccessRule[] = [];
  const capabilities: CapabilityDefinition[] = [];
  const registered: { type: string; readAccessRuleId?: string }[] = [];
  const inheritance = new ResourceInheritanceRegistry();
  const resolverRegistry = {
    register: ({
      resourceType,
      resolver,
    }: {
      resourceType: string;
      resolver: { readAccess?: { qualifiedId: string } };
    }) => {
      registered.push({
        type: resourceType,
        readAccessRuleId: resolver.readAccess?.qualifiedId,
      });
    },
    inheritance,
  } as unknown as ResourceResolverRegistry;
  const registrar = createResourceRegistrar({
    metadata,
    registerAccessRules: (next) => rules.push(...next),
    registerCapabilities: (next) => capabilities.push(...next),
    getResolverRegistry: async () => resolverRegistry,
  });
  return { registrar, rules, capabilities, registered, inheritance };
}

const resolver = {
  resolve: async () => new Map(),
  search: async () => ({ items: [] }),
};

describe("createResourceRegistrar", () => {
  it("registers every rule of the resource immediately", () => {
    const { registrar, rules } = setup();
    registrar.registerResource(widget);
    expect(rules.map((rule) => rule.id)).toEqual(["widget.read", "widget.manage"]);
  });

  it("rejects a resource owned by another plugin and a double registration", () => {
    const { registrar } = setup();
    const foreign = defineResource({
      plugin: { pluginId: "other" },
      id: "thing",
      label: "Thing",
      labelPlural: "Things",
      levels: { read: { description: "r" }, manage: { description: "m" } },
    });
    expect(() => registrar.registerResource(foreign)).toThrow(/owned by "other"/);
    registrar.registerResource(widget);
    expect(() => registrar.registerResource(widget)).toThrow(/twice/);
  });

  it("publishes the resolver with a derived read rule id", async () => {
    const { registrar, registered } = setup();
    const registration = registrar.registerResource(widget);
    await registrar.wrapInit(async () => {
      registration.provide({ resolver });
    })();
    expect(registered).toEqual([
      { type: "widgets.widget", readAccessRuleId: "widgets.widget.read" },
    ]);
  });

  it("publishes the inheritance edge from provide({ links }), merged across calls", async () => {
    const { registrar, inheritance, registered } = setup();
    const registration = registrar.registerResource(widget, {
      inherits: { parent: foreignResourceType({ qualified: "catalog.system" }), kind: "operational" },
    });
    await registrar.wrapInit(async () => {
      registration.provide({
        links: { parentsOf: async () => new Map(), childrenOf: async () => new Map() },
      });
      registration.provide({ resolver });
    })();
    const edge = inheritance.get("widgets.widget");
    expect(edge?.parentType).toBe("catalog.system");
    expect(edge?.kind).toBe("operational");
    expect(registered).toHaveLength(1);
  });

  it("fails the boot when inherits is declared but links never arrive", async () => {
    const { registrar } = setup();
    registrar.registerResource(widget, {
      inherits: { parent: foreignResourceType({ qualified: "catalog.system" }), kind: "operational" },
    });
    await expect(registrar.wrapInit(async () => {})()).rejects.toThrow(
      /never supplied links/,
    );
  });

  it("rejects provide() before init and forwards linksChanged to the registry", async () => {
    const { registrar, inheritance } = setup();
    const registration = registrar.registerResource(widget, {
      inherits: { parent: foreignResourceType({ qualified: "catalog.system" }), kind: "operational" },
    });
    expect(() => registration.provide({ resolver })).toThrow(/init\(\)/);
    const calls: string[] = [];
    inheritance.linksChanged = async ({ childType }) => {
      calls.push(childType);
    };
    await registrar.wrapInit(async () => {
      registration.provide({
        links: { parentsOf: async () => new Map(), childrenOf: async () => new Map() },
      });
      registration.linksChanged();
    })();
    expect(calls).toEqual(["widgets.widget"]);
    const unlinked: unknown[] = [];
    inheritance.onLastLinkRemoval(async (edit) => {
      unlinked.push(edit);
    });
    await registration.beforeLinksChange({ id: "w1", parentIds: ["s1"] });
    await registration.beforeLinksChange({ id: "w1", parentIds: [] });
    expect(unlinked).toEqual([{ childType: "widgets.widget", childId: "w1" }]);
  });

  describe("finalize (default capabilities)", () => {
    it("derives view and manage capabilities when the plugin declares none", () => {
      const { registrar, capabilities } = setup();
      registrar.registerResource(widget);
      registrar.finalize();
      expect(capabilities.map((c) => c.id)).toEqual([
        "widgets.widgetView",
        "widgets.widgetManage",
      ]);
    });

    it("keeps declared capabilities and derives nothing when all rules are claimed", () => {
      const { registrar, capabilities } = setup();
      registrar.registerResource(widget);
      registrar.noteDeclaredCapabilities(
        Object.values(
          defineCapabilities({
            plugin: metadata,
            capabilities: {
              view: { title: "View", description: "d", level: "view", rules: [widget.rules.read] },
              edit: {
                title: "Edit",
                description: "d",
                level: "edit",
                rules: [widget.rules.manage],
                requires: ["view"],
              },
            },
          }),
        ),
      );
      registrar.finalize();
      expect(capabilities).toEqual([]);
    });

    it("fails on a partial claim instead of silently half-covering the resource", () => {
      const { registrar } = setup();
      registrar.registerResource(widget);
      registrar.noteDeclaredCapabilities(
        Object.values(
          defineCapabilities({
            plugin: metadata,
            capabilities: {
              view: { title: "View", description: "d", level: "view", rules: [widget.rules.read] },
            },
          }),
        ),
      );
      expect(() => registrar.finalize()).toThrow(/only some rules/);
    });
  });
});
