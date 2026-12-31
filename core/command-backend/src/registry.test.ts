import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { SearchContext } from "@checkstack/command-backend-api";
import { COMMAND_CATEGORY } from "@checkstack/command-common";
import type { AccessRule,
  Gate, PluginMetadata } from "@checkstack/common";
import { createCommandRegistry } from "./registry";

function plugin(pluginId: string): PluginMetadata {
  return { pluginId } as unknown as PluginMetadata;
}

const context: SearchContext = {
  principal: { kind: "anonymous" },
  locale: "en",
  limit: 50,
  signal: new AbortController().signal,
  userAccessRules: [],
  filterAccessibleIds: async ({ ids }) => new Set(ids),
};

function entityProvider({
  resultId,
  gate,
  aliasNamespaces,
}: {
  resultId: string;
  gate?: Gate;
  aliasNamespaces?: string[];
}) {
  return {
    id: "things",
    label: "Things",
    aliasNamespaces,
    search: () => [
      {
        id: resultId,
        type: "entity" as const,
        title: "T",
        category: "Things",
        route: "/t",
        gate,
      },
    ],
  };
}

const foreignRule = {
  qualifiedId: "catalog.system.read",
  resource: "system",
  level: "read",
} as unknown as AccessRule;

async function searchOne({
  registry,
  id,
}: {
  registry: ReturnType<typeof createCommandRegistry>;
  id: string;
}) {
  const provider = registry.list().find((p) => p.id === id);
  if (!provider) throw new Error(`no provider ${id}`);
  return provider.search({ query: "", context });
}

describe("command registry", () => {
  it("throws when the same plugin registers a provider id twice", () => {
    const registry = createCommandRegistry();
    const contribution = { providers: [entityProvider({ resultId: "1" })] };
    registry.register({ plugin: plugin("dup-a"), contribution });
    expect(() =>
      registry.register({ plugin: plugin("dup-a"), contribution }),
    ).toThrow(/Duplicate command.searchProvider "dup-a.things"/);
  });

  it("throws on duplicate command ids within a plugin", () => {
    const registry = createCommandRegistry();
    const command = { id: "go", label: "Go", route: "/go" };
    expect(() =>
      registry.register({
        plugin: plugin("dup-b"),
        contribution: { commands: [command, command] },
      }),
    ).toThrow(/Duplicate command "dup-b.go"/);
  });

  it("lets one plugin contribute several providers", () => {
    const registry = createCommandRegistry();
    registry.register({
      plugin: plugin("multi"),
      contribution: {
        providers: [
          { ...entityProvider({ resultId: "1" }), id: "a" },
          { ...entityProvider({ resultId: "1" }), id: "b" },
        ],
      },
    });
    expect(
      registry
        .list()
        .map((p) => p.id)
        .toSorted(),
    ).toEqual(["multi.a", "multi.b"]);
  });

  it("keeps registries instance-owned (no shared module state)", () => {
    const one = createCommandRegistry();
    const two = createCommandRegistry();
    one.register({
      plugin: plugin("solo"),
      contribution: { providers: [entityProvider({ resultId: "1" })] },
    });
    expect(two.list()).toHaveLength(0);
  });

  it("removes only the uninstalled plugin's providers", () => {
    const registry = createCommandRegistry();
    for (const id of ["gone", "stays"]) {
      registry.register({
        plugin: plugin(id),
        contribution: { providers: [entityProvider({ resultId: "1" })] },
      });
    }
    unregisterAllRegistriesByOwner({ pluginId: "gone" });
    const ids = registry.list().map((p) => p.id);
    expect(ids).toContain("stays.things");
    expect(ids).not.toContain("gone.things");
  });

  it("qualifies a bare result id and rejects a result in another namespace", async () => {
    const registry = createCommandRegistry();
    registry.register({
      plugin: plugin("res-a"),
      contribution: { providers: [entityProvider({ resultId: "abc" })] },
    });
    registry.register({
      plugin: plugin("res-b"),
      contribution: { providers: [entityProvider({ resultId: "res-a.abc" })] },
    });
    const ok = await searchOne({ registry, id: "res-a.things" });
    expect(ok[0]?.result.id).toBe("res-a.abc");
    await expect(searchOne({ registry, id: "res-b.things" })).rejects.toThrow(
      /namespace of plugin 'res-a'/,
    );
  });

  it("accepts a foreign result namespace only through a declared alias", async () => {
    const registry = createCommandRegistry();
    registry.register({
      plugin: plugin("res-c"),
      contribution: {
        providers: [
          entityProvider({
            resultId: "legacy.abc",
            aliasNamespaces: ["legacy"],
          }),
        ],
      },
    });
    const results = await searchOne({ registry, id: "res-c.things" });
    expect(results[0]?.result.id).toBe("legacy.abc");
  });

  it("carries the gate next to the wire result, never inside it", async () => {
    const registry = createCommandRegistry();
    const gate = { anyRule: [foreignRule] };
    registry.register({
      plugin: plugin("third"),
      contribution: {
        providers: [entityProvider({ resultId: "1", gate })],
        commands: [{ id: "open", label: "Open", route: "/o", gate }],
      },
    });
    const [entity] = await searchOne({ registry, id: "third.things" });
    expect(entity?.gate).toBe(gate);
    const [command] = await searchOne({ registry, id: "third.commands" });
    expect(command?.gate).toBe(gate);
    expect(command?.result).not.toHaveProperty("gate");
    expect(command?.result.category).toBe(
      typeof COMMAND_CATEGORY === "string"
        ? COMMAND_CATEGORY
        : COMMAND_CATEGORY.default,
    );
  });

  it("rejects an empty gate, which would hide the command from everybody", () => {
    const registry = createCommandRegistry();
    expect(() =>
      registry.register({
        plugin: plugin("empty"),
        contribution: {
          commands: [{ id: "open", label: "Open", route: "/o", gate: { any: [] } }],
        },
      }),
    ).toThrow(/empty { any } gate/);
  });

  it("resolves Text titles to wire strings", async () => {
    const registry = createCommandRegistry();
    registry.register({
      plugin: plugin("text"),
      contribution: {
        commands: [{ id: "x", label: "X", subtitle: "sub", route: "/x" }],
      },
    });
    const [command] = await searchOne({ registry, id: "text.commands" });
    expect(command?.result.title).toBe("X");
    expect(command?.result.subtitle).toBe("sub");
  });
});

describe("provider order", () => {
  it("lists the lowest `order` first: entities, commands, then unordered providers", () => {
    const registry = createCommandRegistry();
    registry.register({
      plugin: plugin("order-a"),
      contribution: {
        providers: [
          { ...entityProvider({ resultId: "1" }), id: "unordered" },
          { ...entityProvider({ resultId: "2" }), id: "first", order: 0 },
        ],
        commands: [{ id: "go", label: "Go", route: "/go" }],
      },
    });
    expect(registry.list().map((p) => p.id)).toEqual([
      "order-a.first",
      "order-a.commands",
      "order-a.unordered",
    ]);
  });
});
