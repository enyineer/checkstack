import { describe, expect, it } from "bun:test";
import {
  createOwnedList,
  createOwnedRegistry,
  listOwnedRegistryNames,
  unregisterAllRegistriesByOwner,
} from "./owned-registry";

interface Def {
  id: string;
}

describe("createOwnedRegistry", () => {
  it("prefix mode stores <pluginId>.<localId> and serves it", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.prefix",
      idMode: "prefix",
    });
    const entry = registry.register({
      owner: { pluginId: "a" },
      definition: { id: "http" },
    });
    expect(entry.id).toBe("a.http");
    expect(registry.get("a.http")).toEqual({ id: "http" });
    expect(registry.has("http")).toBe(false);
  });

  it("two plugins may share a local id in prefix mode", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.prefix2",
      idMode: "prefix",
    });
    registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } });
    registry.register({ owner: { pluginId: "b" }, definition: { id: "x" } });
    expect(registry.ids()).toEqual(["a.x", "b.x"]);
  });

  it("a duplicate throws and names both plugins", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.global",
      idMode: "global",
      notNamespaced: "a test",
    });
    registry.register({
      owner: { pluginId: "first" },
      definition: { id: "memory" },
    });
    expect(() =>
      registry.register({
        owner: { pluginId: "second" },
        definition: { id: "memory" },
      }),
    ).toThrow(
      `Duplicate test.global "memory": plugin 'first' already registered it, so plugin 'second' cannot register it too.`,
    );
    expect(registry.get("memory")).toEqual({ id: "memory" });
  });

  it("a plugin registering the same id twice is also a duplicate", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.twice",
      idMode: "prefix",
    });
    registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } });
    expect(() =>
      registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } }),
    ).toThrow(/plugin 'a' registered it twice/);
  });

  it("verify mode rejects an id outside the owner's namespace", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.verify",
      idMode: "verify",
    });
    expect(() =>
      registry.register({
        owner: { pluginId: "evil" },
        definition: { id: "healthcheck.health" },
      }),
    ).toThrow(/namespace of plugin 'healthcheck'/);
    registry.register({
      owner: { pluginId: "mine" },
      definition: { id: "mine.widget" },
    });
    registry.register({
      owner: { pluginId: "status-page" },
      definition: { id: "statuspage.system" },
      allowedNamespaces: ["statuspage"],
    });
    expect(registry.ids()).toEqual(["mine.widget", "statuspage.system"]);
  });

  it("validate rejects before anything is stored", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.validate",
      idMode: "prefix",
      validate: () => {
        throw new Error("bad schema");
      },
    });
    expect(() =>
      registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } }),
    ).toThrow("bad schema");
    expect(registry.size).toBe(0);
  });

  it("unregisterByOwner removes only that plugin's entries and calls onRemoved", () => {
    const removed: string[] = [];
    const registry = createOwnedRegistry<Def>({
      name: "test.unregister",
      idMode: "prefix",
      onRemoved: (entry) => removed.push(entry.id),
    });
    registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } });
    registry.register({ owner: { pluginId: "a" }, definition: { id: "y" } });
    registry.register({ owner: { pluginId: "b" }, definition: { id: "x" } });
    expect(registry.unregisterByOwner({ pluginId: "a" })).toEqual([
      "a.x",
      "a.y",
    ]);
    expect(removed).toEqual(["a.x", "a.y"]);
    expect(registry.ids()).toEqual(["b.x"]);
    registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } });
    expect(registry.has("a.x")).toBe(true);
  });
});

describe("unregister", () => {
  it("removes one entry and reports whether it existed", () => {
    const registry = createOwnedRegistry<Def>({
      name: "test.single",
      idMode: "prefix",
    });
    registry.register({ owner: { pluginId: "a" }, definition: { id: "x" } });
    registry.register({ owner: { pluginId: "a" }, definition: { id: "y" } });
    expect(registry.unregister({ id: "a.x" })).toBe(true);
    expect(registry.unregister({ id: "a.x" })).toBe(false);
    expect(registry.ids()).toEqual(["a.y"]);
  });
});

describe("createOwnedList", () => {
  it("tracks the owner of each item and drops them on removal", () => {
    const removed: string[] = [];
    const list = createOwnedList<string>({
      name: "list.test",
      onRemoved: (entry) => removed.push(entry.item),
    });
    list.add({ owner: { pluginId: "a" }, item: "one" });
    list.add({ owner: { pluginId: "b" }, item: "two" });
    list.add({ owner: { pluginId: "a" }, item: "three" });
    expect(list.list()).toEqual(["one", "two", "three"]);
    expect(list.itemsOf({ pluginId: "a" })).toEqual(["one", "three"]);
    expect(unregisterAllRegistriesByOwner({ pluginId: "a" })).toContainEqual({
      registry: "list.test",
      ids: ["2 item(s)"],
    });
    expect(list.list()).toEqual(["two"]);
    expect(removed).toEqual(["one", "three"]);
  });
});

describe("registry roster", () => {
  it("unregisters a plugin from every live registry", () => {
    const one = createOwnedRegistry<Def>({
      name: "roster.one",
      idMode: "prefix",
    });
    const two = createOwnedRegistry<Def>({
      name: "roster.two",
      idMode: "global",
      notNamespaced: "a test",
    });
    one.register({ owner: { pluginId: "gone" }, definition: { id: "a" } });
    two.register({ owner: { pluginId: "gone" }, definition: { id: "b" } });
    two.register({ owner: { pluginId: "stays" }, definition: { id: "c" } });
    expect(listOwnedRegistryNames()).toContain("roster.one");
    const removed = unregisterAllRegistriesByOwner({ pluginId: "gone" });
    expect(removed).toContainEqual({ registry: "roster.one", ids: ["gone.a"] });
    expect(removed).toContainEqual({ registry: "roster.two", ids: ["b"] });
    expect(one.size).toBe(0);
    expect(two.ids()).toEqual(["c"]);
  });

  it("lets a plugin of the platform keep a bare id, and nobody else", () => {
    const registry = createOwnedRegistry<Def>({ name: "queue.backend", idMode: "legacy" });
    const register = ({ pluginId, id, firstParty }: { pluginId: string; id: string; firstParty?: boolean }) =>
      registry.register({ owner: { pluginId, firstParty }, definition: { id } as Def });
    expect(() => register({ pluginId: "acme-nats", id: "memory", firstParty: false })).toThrow("acme-nats.");
    // Who does not say so is not a plugin of the platform.
    expect(() => register({ pluginId: "acme-nats", id: "nats" })).toThrow("acme-nats.");
    register({ pluginId: "queue-memory", id: "memory", firstParty: true });
    register({ pluginId: "acme-nats", id: "acme-nats.nats", firstParty: false });
    expect(registry.ids()).toEqual(["memory", "acme-nats.nats"]);
  });
});
