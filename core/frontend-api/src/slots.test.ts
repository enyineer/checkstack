import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { createSlot, type SlotOrdering, SlotDefinition } from "./slots";
import { hostPluginRegistry } from "./plugin-registry";
import { createFrontendPlugin, createSlotExtension } from "./plugin";
import { testPluginMetadata } from "@checkstack/common";

describe("createSlot", () => {
  test("creates a slot definition with the correct id", () => {
    const slot = createSlot({ plugin: { pluginId: "test" }, id: "slot.id" });
    expect(slot.id).toBe("test.slot.id");
  });

  test("creates a slot definition with typed context", () => {
    interface MyContext {
      userId: string;
      label: string;
    }

    const slot = createSlot<MyContext>({ plugin: { pluginId: "typed" }, id: "slot" });
    expect(slot.id).toBe("typed.slot");

    // Type check: slot._contextType should be assignable to MyContext
    // This is a compile-time check, at runtime _contextType is undefined
    const contextType: MyContext | undefined = slot._contextType;
    expect(contextType).toBeUndefined();
  });

  test("creates slot with undefined context type by default", () => {
    const slot = createSlot({ plugin: { pluginId: "simple" }, id: "slot" });
    expect(slot.id).toBe("simple.slot");
    expect(slot._contextType).toBeUndefined();
  });
});

describe("Cross-Plugin Slot Usage", () => {
  // Simulate: PluginA exposes a slot from its common package
  const PluginASlot = createSlot<{ message: string }>({ plugin: { pluginId: "plugin-a" }, id: "custom.slot" });

  // Simulate: PluginB creates an extension for PluginA's slot
  const MockComponent = () => null;

  beforeEach(() => {
    hostPluginRegistry.reset();
  });

  afterEach(() => {
    hostPluginRegistry.reset();
  });

  test("PluginB can register an extension to PluginA's exported slot", () => {
    // PluginA would typically define its slot in its -common package
    // e.g., export const PluginASlot = createSlot<...>("plugin-a.custom.slot")

    // PluginB imports and uses the slot:
    const pluginB = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "plugin-b" }),
      extensions: [
        createSlotExtension(PluginASlot, {
          id: "plugin-b.extension-for-plugin-a",
          component: MockComponent,
        }),
      ],
    });

    hostPluginRegistry.register(pluginB);

    // Verify the extension is registered to the correct slot
    const extensions = hostPluginRegistry.getExtensions(PluginASlot.id);
    expect(extensions).toHaveLength(1);
    expect(extensions[0].id).toBe("plugin-b.extension-for-plugin-a");
    expect(extensions[0].component).toBe(MockComponent);
  });

  test("multiple plugins can register extensions to the same slot", () => {
    const MockComponentB = () => null;
    const MockComponentC = () => null;

    const pluginB = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "plugin-b" }),
      extensions: [
        createSlotExtension(PluginASlot, {
          id: "plugin-b.extension",
          component: MockComponentB,
        }),
      ],
    });

    const pluginC = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "plugin-c" }),
      extensions: [
        createSlotExtension(PluginASlot, {
          id: "plugin-c.extension",
          component: MockComponentC,
        }),
      ],
    });

    hostPluginRegistry.register(pluginB);
    hostPluginRegistry.register(pluginC);

    const extensions = hostPluginRegistry.getExtensions(PluginASlot.id);
    expect(extensions).toHaveLength(2);
    expect(extensions.map((e) => e.id)).toContain("plugin-b.extension");
    expect(extensions.map((e) => e.id)).toContain("plugin-c.extension");
  });

  test("extensions are removed when plugin is unregistered", () => {
    const pluginB = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "plugin-b" }),
      extensions: [
        createSlotExtension(PluginASlot, {
          id: "plugin-b.extension",
          component: MockComponent,
        }),
      ],
    });

    hostPluginRegistry.register(pluginB);
    expect(hostPluginRegistry.getExtensions(PluginASlot.id)).toHaveLength(1);

    hostPluginRegistry.unregister("plugin-b");
    expect(hostPluginRegistry.getExtensions(PluginASlot.id)).toHaveLength(0);
  });

  test("slot id property is readonly and consistent", () => {
    const slot1 = createSlot({ plugin: { pluginId: "consistent" }, id: "slot" });
    const slot2 = createSlot({ plugin: { pluginId: "consistent" }, id: "slot" });

    // Same id string creates equivalent slot references
    expect(slot1.id).toBe(slot2.id);

    // Extensions registered to either slot.id will be in the same collection
    const pluginB = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "plugin-b" }),
      extensions: [
        createSlotExtension(slot1, {
          id: "plugin-b.ext1",
          component: MockComponent,
        }),
      ],
    });

    const pluginC = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "plugin-c" }),
      extensions: [
        createSlotExtension(slot2, {
          id: "plugin-c.ext2",
          component: MockComponent,
        }),
      ],
    });

    hostPluginRegistry.register(pluginB);
    hostPluginRegistry.register(pluginC);

    // Both extensions should be in the same slot
    expect(hostPluginRegistry.getExtensions(slot1.id)).toHaveLength(2);
    expect(hostPluginRegistry.getExtensions(slot2.id)).toHaveLength(2);
  });
});

describe("SlotDefinition type safety", () => {
  test("slot context type is preserved as phantom type", () => {
    interface SystemContext {
      systemId: string;
      systemName: string;
    }

    const slot: SlotDefinition<SystemContext, SlotOrdering> =
      createSlot<SystemContext>({ plugin: { pluginId: "system" }, id: "details" });

    // The id is accessible
    expect(slot.id).toBe("system.details");

    // Type assertion to verify the phantom type is correct
    // This is a compile-time check - the actual value is undefined
    type ExtractedContext = NonNullable<typeof slot._contextType>;
    const _typeCheck: ExtractedContext = { systemId: "1", systemName: "Test" };
    expect(_typeCheck).toBeDefined();
  });

  test("createSlot with object context type", () => {
    const slot = createSlot<{ count: number; items: string[] }>({ plugin: { pluginId: "complex" }, id: "slot" });
    expect(slot.id).toBe("complex.slot");
  });

  test("createSlot without context type defaults to undefined", () => {
    const slot = createSlot({ plugin: { pluginId: "no-context" }, id: "slot" });

    // Type should be SlotDefinition<undefined>
    // When NonNullable is applied to undefined, it becomes never
    // This is just a compile-time type verification
    expect(slot.id).toBe("no-context.slot");
  });
});

describe("slot extension list identity", () => {
  const IdentitySlot = createSlot({ plugin: { pluginId: "identity" }, id: "test.slot" });
  const Mock = () => null;
  const pluginWith = ({ pluginId }: { pluginId: string }) =>
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId }),
      extensions: [
        createSlotExtension(IdentitySlot, { id: `${pluginId}.ext`, component: Mock }),
      ],
    });

  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  // Consumers memoize on the returned array (useSlotExtensions + useMemo), so
  // a later registration must hand back a NEW array, never mutate the old one.
  test("a later registration returns a new array and leaves the old one intact", () => {
    hostPluginRegistry.register(pluginWith({ pluginId: "first" }));
    const before = hostPluginRegistry.getExtensions(IdentitySlot.id);
    hostPluginRegistry.register(pluginWith({ pluginId: "second" }));
    const after = hostPluginRegistry.getExtensions(IdentitySlot.id);
    expect(after).not.toBe(before);
    expect(before.map((e) => e.id)).toEqual(["first.ext"]);
    expect(after.map((e) => e.id)).toEqual(["first.ext", "second.ext"]);
  });

  test("unregistering returns a new array too", () => {
    hostPluginRegistry.register(pluginWith({ pluginId: "first" }));
    hostPluginRegistry.register(pluginWith({ pluginId: "second" }));
    const before = hostPluginRegistry.getExtensions(IdentitySlot.id);
    hostPluginRegistry.unregister("first");
    const after = hostPluginRegistry.getExtensions(IdentitySlot.id);
    expect(after).not.toBe(before);
    expect(after.map((e) => e.id)).toEqual(["second.ext"]);
  });
});
