import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { createFrontendPlugin, createSlotExtension, defineApi } from "./plugin";
import { hostPluginRegistry } from "./plugin-registry";
import { createSlot } from "./slots";
import { IaNodes, createRoutes, testPluginMetadata } from "@checkstack/common";
import { createApiRef, type ApiRef } from "./api-ref";
import { createApiResolver } from "./api-resolver";
import { loggerApiRef } from "./core-apis";

const Noop = () => null;
const ListSlot = createSlot({ plugin: { pluginId: "test-plugin" }, id: "registry-list" });

function plugin({
  pluginId,
  ids,
  order,
  firstParty,
  apis,
}: {
  pluginId: string;
  ids: string[];
  order?: number;
  firstParty?: boolean;
  apis?: NonNullable<Parameters<typeof createFrontendPlugin>[0]["apis"]>;
}) {
  return createFrontendPlugin({
    metadata: testPluginMetadata({ pluginId, ...(firstParty === undefined ? {} : { firstParty }) }),
    extensions: ids.map((id) =>
      createSlotExtension(ListSlot, {
        id,
        component: Noop,
        ...(order === undefined ? {} : { metadata: { order } }),
      }),
    ),
    apis,
  });
}

describe("slot extension order", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  it("sorts by order, then plugin id, then extension id, whatever registered first", () => {
    // Registered in the worst possible order.
    hostPluginRegistry.register(
      plugin({ pluginId: "zeta", ids: ["zeta.b", "zeta.a"] }),
    );
    hostPluginRegistry.register(
      plugin({ pluginId: "alpha", ids: ["alpha.z"], order: 5 }),
    );
    hostPluginRegistry.register(
      plugin({ pluginId: "beta", ids: ["beta.m"], order: -1 }),
    );
    expect(hostPluginRegistry.getExtensions(ListSlot.id).map((e) => e.id)).toEqual([
      "beta.m",
      "zeta.a",
      "zeta.b",
      "alpha.z",
    ]);
  });

  it("yields the same order for every registration order", () => {
    const orders = [
      ["a", "b", "c"],
      ["c", "b", "a"],
      ["b", "c", "a"],
    ];
    const results = orders.map((sequence) => {
      hostPluginRegistry.reset();
      for (const id of sequence) {
        hostPluginRegistry.register(plugin({ pluginId: id, ids: [`${id}.x`] }));
      }
      return hostPluginRegistry.getExtensions(ListSlot.id).map((e) => e.id);
    });
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });
});

describe("extension id uniqueness", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  it("rejects a slot + extension id claimed by two plugins, naming both", () => {
    hostPluginRegistry.register(plugin({ pluginId: "one", ids: ["shared.id"] }));
    expect(() =>
      hostPluginRegistry.register(plugin({ pluginId: "two", ids: ["shared.id"] })),
    ).toThrow(/"shared\.id".*"one".*"two"/);
    // The rejected plugin left no trace.
    expect(hostPluginRegistry.hasPlugin("two")).toBe(false);
    expect(hostPluginRegistry.getExtensions(ListSlot.id)).toHaveLength(1);
  });

  it("rejects the same id twice inside one plugin", () => {
    expect(() =>
      hostPluginRegistry.register(
        plugin({ pluginId: "one", ids: ["one.x", "one.x"] }),
      ),
    ).toThrow(/"one\.x".*"one"/);
  });

  it("allows the same extension id on different slots", () => {
    const Other = createSlot({ plugin: { pluginId: "test-plugin" }, id: "registry-other" });
    hostPluginRegistry.register(plugin({ pluginId: "one", ids: ["same"] }));
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "two" }),
        extensions: [
          createSlotExtension(Other, { id: "same", component: Noop }),
        ],
      }),
    );
    expect(hostPluginRegistry.getExtensions(Other.id)).toHaveLength(1);
  });

  it("unregister removes only the unregistering plugin's own extensions", () => {
    hostPluginRegistry.register(plugin({ pluginId: "one", ids: ["one.a"] }));
    hostPluginRegistry.register(
      plugin({ pluginId: "two", ids: ["two.a", "two.b"] }),
    );
    hostPluginRegistry.unregister("one");
    expect(hostPluginRegistry.getExtensions(ListSlot.id).map((e) => e.id)).toEqual([
      "two.a",
      "two.b",
    ]);
    // `one`'s id is free again.
    hostPluginRegistry.register(plugin({ pluginId: "three", ids: ["one.a"] }));
    expect(hostPluginRegistry.getExtensions(ListSlot.id)).toHaveLength(3);
  });

  it("requires a runtime (non first-party) plugin's extension ids to carry its plugin id", () => {
    expect(() =>
      hostPluginRegistry.register(
        plugin({ pluginId: "acme", ids: ["widget"], firstParty: false }),
      ),
    ).toThrow(/must start with "acme\."/);
    hostPluginRegistry.register(
      plugin({ pluginId: "acme", ids: ["acme.widget"], firstParty: false }),
    );
    expect(hostPluginRegistry.hasPlugin("acme")).toBe(true);
  });

  it("does not hold first-party plugins to the prefix rule (persisted legacy ids)", () => {
    hostPluginRegistry.register(
      plugin({
        pluginId: "catalog",
        ids: ["automation.system-tab.automations"],
      }),
    );
    expect(hostPluginRegistry.hasPlugin("catalog")).toBe(true);
  });
});

describe("plugin identity", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  it("throws when a different plugin registers under a taken id", () => {
    hostPluginRegistry.register(
      plugin({ pluginId: "dup", ids: [], firstParty: true }),
    );
    expect(() =>
      hostPluginRegistry.register(
        plugin({ pluginId: "dup", ids: [], firstParty: false }),
      ),
    ).toThrow(
      /Plugin id "dup" is already registered by a bundled plugin; a runtime plugin/,
    );
  });

  it("treats registering the very same plugin object again as a no-op", () => {
    const same = plugin({ pluginId: "once", ids: ["once.a"] });
    hostPluginRegistry.register(same);
    hostPluginRegistry.register(same);
    expect(hostPluginRegistry.getExtensions(ListSlot.id)).toHaveLength(1);
  });
});

describe("plugin apis", () => {
  const widgetApiRef = createApiRef<{ n: number }>({ plugin: { pluginId: "acme" }, id: "widget" });
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  const api = <T,>(ref: ApiRef<T>) =>
    defineApi({
      ref,
      factory: () => {
        throw new Error("not built in these tests");
      },
    });

  it("rejects two plugins providing the same ref", () => {
    hostPluginRegistry.register(
      plugin({ pluginId: "acme", ids: [], apis: [api(widgetApiRef)] }),
    );
    expect(() =>
      hostPluginRegistry.register(
        plugin({ pluginId: "other", ids: [], apis: [api(widgetApiRef)] }),
      ),
    ).toThrow(/"acme\.widget".*"acme".*"other"/);
  });

  it("never lets a plugin provide a host-owned ref", () => {
    expect(() =>
      hostPluginRegistry.register(
        plugin({ pluginId: "evil", ids: [], apis: [api(loggerApiRef)] }),
      ),
    ).toThrow(/host owns it/);
  });

  it("reserves the core namespace and namespaces refs of runtime plugins", () => {
    expect(() =>
      hostPluginRegistry.register(
        plugin({
          pluginId: "acme",
          ids: [],
          firstParty: false,
          apis: [api(createApiRef({ plugin: { pluginId: "core" }, id: "access" }))],
        }),
      ),
    ).toThrow(/reserved for the platform/);
    expect(() =>
      hostPluginRegistry.register(
        plugin({
          pluginId: "acme",
          ids: [],
          firstParty: false,
          apis: [api(createApiRef({ plugin: { pluginId: "other" }, id: "widget" }))],
        }),
      ),
    ).toThrow(/must start with "acme\."/);
    hostPluginRegistry.register(
      plugin({
        pluginId: "acme",
        ids: [],
        firstParty: false,
        apis: [api(widgetApiRef)],
      }),
    );
  });

  it("lets a first-party plugin replace a host placeholder (core.access)", () => {
    hostPluginRegistry.register(
      plugin({
        pluginId: "auth",
        ids: [],
        apis: [api(createApiRef({ plugin: { pluginId: "core" }, id: "access" }))],
      }),
    );
    expect(hostPluginRegistry.hasPlugin("auth")).toBe(true);
  });
});

describe("createApiResolver", () => {
  const aRef = createApiRef<{ b: unknown; tag: string }>({ plugin: { pluginId: "test" }, id: "a" });
  const bRef = createApiRef<{ tag: string }>({ plugin: { pluginId: "test" }, id: "b" });

  it("resolves dependencies whatever the plugin order", () => {
    const resolver = createApiResolver();
    const consumer = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "consumer" }),
      apis: [
        defineApi({
          ref: aRef,
          factory: ({ get }) => ({ b: get(bRef), tag: "a" }),
        }),
      ],
    });
    const provider = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "provider" }),
      apis: [defineApi({ ref: bRef, factory: () => ({ tag: "b" }) })],
    });
    for (const plugins of [
      [consumer, provider],
      [provider, consumer],
    ]) {
      const registry = resolver.resolve({ hostApis: [], plugins });
      expect((registry.get("test.a") as { b: { tag: string } }).b.tag).toBe(
        "b",
      );
    }
  });

  it("keeps an instance while an unrelated plugin registers, rebuilds when its dependency changes", () => {
    const resolver = createApiResolver();
    let builds = 0;
    const a = defineApi({
      ref: aRef,
      factory: ({ get }) => {
        builds += 1;
        return { b: get(bRef), tag: "a" };
      },
    });
    const providerB = defineApi({ ref: bRef, factory: () => ({ tag: "b" }) });
    const p1 = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "p1" }),
      apis: [a, providerB],
    });
    const first = resolver.resolve({ hostApis: [], plugins: [p1] });
    const unrelated = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "p2" }),
      apis: [defineApi({ ref: createApiRef({ plugin: { pluginId: "test" }, id: "c" }), factory: () => ({}) })],
    });
    const second = resolver.resolve({ hostApis: [], plugins: [p1, unrelated] });
    expect(builds).toBe(1);
    expect(second.get("test.a")).toBe(first.get("test.a"));
    // A new factory for b gives a new b instance, so a is rebuilt.
    const p1b = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "p1" }),
      apis: [a, defineApi({ ref: bRef, factory: () => ({ tag: "b2" }) })],
    });
    const third = resolver.resolve({ hostApis: [], plugins: [p1b] });
    expect(builds).toBe(2);
    expect(third.get("test.a")).not.toBe(first.get("test.a"));
  });

  it("a plugin api replaces a host placeholder and a dependency cycle is reported, not looped", () => {
    const resolver = createApiResolver();
    const placeholder = { real: false };
    const real = { real: true };
    const replaced = resolver.resolve({
      hostApis: [
        { ref: createApiRef({ plugin: { pluginId: "core" }, id: "access" }) as never, impl: placeholder },
      ],
      plugins: [
        createFrontendPlugin({
          metadata: testPluginMetadata({ pluginId: "auth" }),
          apis: [
            defineApi({ ref: createApiRef({ plugin: { pluginId: "core" }, id: "access" }), factory: () => real }),
          ],
        }),
      ],
    });
    expect(replaced.get("core.access")).toBe(real);

    const cycle = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "cyc" }),
      apis: [
        defineApi({ ref: aRef, factory: ({ get }) => ({ b: get(bRef), tag: "a" }) }),
        defineApi({ ref: bRef, factory: ({ get }) => get(aRef) }),
      ],
    });
    const original = console.error;
    const logged: string[] = [];
    console.error = (...args: unknown[]) => void logged.push(args.join(" "));
    try {
      const registry = resolver.resolve({ hostApis: [], plugins: [cycle] });
      expect(registry.has("test.a")).toBe(false);
    } finally {
      console.error = original;
    }
    expect(logged.join("\n")).toMatch(/cycle: test\.a -> test\.b -> test\.a/);
  });
});

describe("mention providers and settings page ids", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  const toRoute = ({ id }: { id: string }) => `/x/${id}`;

  it("removes a plugin's mention providers when it unregisters or the registry resets", async () => {
    const { getMentionProvider } = await import("./mentions");
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "owner" }),
        mentions: [{ type: "owner.thing", label: "Things", toRoute }],
      }),
    );
    expect(getMentionProvider({ type: "owner.thing" })).toBeDefined();
    hostPluginRegistry.unregister("owner");
    expect(getMentionProvider({ type: "owner.thing" })).toBeUndefined();

    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "owner" }),
        mentions: [{ type: "owner.thing", label: "Things", toRoute }],
      }),
    );
    hostPluginRegistry.reset();
    expect(getMentionProvider({ type: "owner.thing" })).toBeUndefined();
  });

  it("rejects a mention type two plugins declare and an unprefixed runtime one", () => {
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "one" }),
        mentions: [{ type: "thing", label: "Things", toRoute }],
      }),
    );
    expect(() =>
      hostPluginRegistry.register(
        createFrontendPlugin({
          metadata: testPluginMetadata({ pluginId: "two" }),
          mentions: [{ type: "thing", label: "Things", toRoute }],
        }),
      ),
    ).toThrow(/"thing" is declared by both plugin "one" and plugin "two"/);
    expect(() =>
      hostPluginRegistry.register(
        createFrontendPlugin({
          metadata: testPluginMetadata({ pluginId: "acme", firstParty: false }),
          mentions: [{ type: "gadget", label: "Gadgets", toRoute }],
        }),
      ),
    ).toThrow(/must start with "acme\."/);
  });

  it("namespaces the settings page ids of a runtime plugin", async () => {
    const { defineSettingsPage } = await import("@checkstack/common");
    const page = (id: string) =>
      defineSettingsPage({
        pluginId: "acme",
        id,
        group: "organization",
        label: "Acme",
        description: "Acme settings.",
        icon: "Settings",
        sections: [{ id: "one", label: "One", gate: { signedIn: true } }],
      });
    const settingsOf = (id: string) =>
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "acme", firstParty: false }),
        settings: {
          pages: [
            {
              descriptor: page(id),
              load: async () => ({ default: Noop }),
              sectionLayout: "tabs" as const,
            },
          ],
        },
      });
    expect(() => hostPluginRegistry.register(settingsOf("monitoring"))).toThrow(
      /must be "acme" or start with "acme-"/,
    );
    hostPluginRegistry.register(settingsOf("acme-monitoring"));
    expect(hostPluginRegistry.hasPlugin("acme")).toBe(true);
  });
});

describe("reserved platform URL nouns", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  const routesFor = ({
    pluginId,
    mount,
  }: {
    pluginId: string;
    mount?: "/systems";
  }) =>
    createRoutes({
      plugin: { pluginId: pluginId },
      ...mount === undefined ? undefined : { mount },
      routes: {
        list: {
          path: "/",
          ia: { parent: IaNodes.systems, label: "Things", icon: "Box" },
        },
      },
    });

  it("lets a bundled plugin mount under a reserved noun and rejects a runtime plugin there", () => {
    const bundled = routesFor({ pluginId: "bundled", mount: "/systems" });
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "bundled" }),
        routes: [
          { route: bundled.routes.list, gate: { public: true }, element: null },
        ],
      }),
    );
    const runtime = routesFor({ pluginId: "acme", mount: "/systems" });
    expect(() =>
      hostPluginRegistry.register(
        createFrontendPlugin({
          metadata: testPluginMetadata({ pluginId: "acme", firstParty: false }),
          routes: [
            {
              route: runtime.routes.list,
              gate: { public: true },
              element: null,
            },
          ],
        }),
      ),
    ).toThrow(/reserved platform noun/);
  });

  it("rejects a runtime plugin whose id equals a reserved noun", () => {
    const squatter = routesFor({ pluginId: "systems" });
    expect(() =>
      hostPluginRegistry.register(
        createFrontendPlugin({
          metadata: testPluginMetadata({ pluginId: "systems", firstParty: false }),
          routes: [
            {
              route: squatter.routes.list,
              gate: { public: true },
              element: null,
            },
          ],
        }),
      ),
    ).toThrow(/reserved platform noun/);
  });
});
