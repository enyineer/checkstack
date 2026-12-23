import { describe, expect, it } from "bun:test";
import {
  createExtensionPoint,
  createSingleOwnerExtensionPoint,
} from "@checkstack/backend-api";
import { definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import { createExtensionPointManager } from "./extension-points";

const owner = definePluginMetadata(testPluginMetadata({ pluginId: "owner" }));
const alpha = definePluginMetadata(testPluginMetadata({ pluginId: "alpha" }));
const beta = definePluginMetadata(testPluginMetadata({ pluginId: "beta" }));

interface Handle {
  register(definition: { id: string }): void;
}

describe("extension point manager", () => {
  it("buffers contributions made before the owner registered and replays them", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    const seen: string[] = [];
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: ({ plugin }) => ({
        register: (definition) => {
          seen.push(`${plugin.pluginId}:${definition.id}`);
        },
      }),
    });
    expect(seen).toEqual(["alpha:a"]);
  });

  it("hands the owner one id for a local and a qualified spelling, now and on replay", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({
      plugin: { pluginId: "test" },
      id: "things",
      contributions: { register: { ids: "qualified" } },
    });
    const seen: string[] = [];
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ register: (definition) => void seen.push(definition.id) }),
    });
    manager.getExtensionPoint({ ref, plugin: beta }).register({ id: "beta.b" });
    expect(seen).toEqual(["alpha.a", "beta.b"]);
    expect(() =>
      manager.getExtensionPoint({ ref, plugin: beta }).register({ id: "alpha.b" }),
    ).toThrow(/Plugin 'beta' failed contributing to extension point 'test.things'/);
  });

  it("lists the owner and what every plugin contributed", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ register: () => {} }),
    });
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a1" });
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a2" });
    manager.getExtensionPoint({ ref, plugin: beta }).register({ id: "b1" });
    expect(manager.list()).toEqual([
      {
        id: "test.things",
        owner: "owner",
        singleContributor: false,
        contributors: [
          {
            pluginId: "alpha",
            contributions: [
              { method: "register", id: "a1" },
              { method: "register", id: "a2" },
            ],
          },
          {
            pluginId: "beta",
            contributions: [{ method: "register", id: "b1" }],
          },
        ],
      },
    ]);
  });

  it("attributes a failing contribution to the contributing plugin", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({
        register: () => {
          throw new Error("config schema is unbounded");
        },
      }),
    });
    expect(() =>
      manager.getExtensionPoint({ ref, plugin: beta }).register({ id: "x" }),
    ).toThrow(
      "Plugin 'beta' failed contributing to extension point 'test.things' (register): config schema is unbounded",
    );
  });

  it("attributes a rejected async contribution and a failing replay", async () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<{ add(): Promise<void> }>({ plugin: { pluginId: "test" }, id: "async" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({
        add: async () => {
          throw new Error("boom");
        },
      }),
    });
    await expect(
      manager.getExtensionPoint({ ref, plugin: alpha }).add(),
    ).rejects.toThrow("Plugin 'alpha' failed contributing to extension point 'test.async'");

    const late = createExtensionPointManager();
    const lateRef = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "late" });
    late.getExtensionPoint({ ref: lateRef, plugin: beta }).register({ id: "z" });
    expect(() =>
      late.registerExtensionPoint({
        ref: lateRef,
        owner: "owner",
        create: () => ({
          register: () => {
            throw new Error("rejected");
          },
        }),
      }),
    ).toThrow("Plugin 'beta' failed contributing to extension point 'test.late'");
  });

  it("a single-owner point throws on a second contributor and names both plugins", () => {
    const manager = createExtensionPointManager();
    const ref = createSingleOwnerExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "slot" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ register: () => {} }),
    });
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "one" });
    // The same plugin may keep contributing.
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "two" });
    expect(() => manager.getExtensionPoint({ ref, plugin: beta })).toThrow(
      "Extension point 'test.slot' accepts a single contributor: plugin 'alpha' already contributes to it, so plugin 'beta' cannot.",
    );
    expect(manager.list()[0].singleContributor).toBe(true);
  });

  it("refuses a second plugin offering the same extension point", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    manager.registerExtensionPoint({
      ref,
      owner: owner.pluginId,
      create: () => ({ register: () => {} }),
    });
    expect(() =>
      manager.registerExtensionPoint({
        ref,
        owner: "alpha",
        create: () => ({ register: () => {} }),
      }),
    ).toThrow("already offered by plugin 'owner'");
  });

  it("forgets an uninstalled owner so the point can be offered again", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    const seen: string[] = [];
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ register: () => {} }),
    });
    manager.getExtensionPoint({ ref, plugin: alpha });

    manager.removePlugin({ pluginId: "owner" });
    expect(manager.list()[0].owner).toBeUndefined();

    // A different plugin may offer it now; contributions replay to it.
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a" });
    manager.registerExtensionPoint({
      ref,
      owner: "alpha",
      create: ({ plugin }) => ({
        register: (definition) => {
          seen.push(`${plugin.pluginId}:${definition.id}`);
        },
      }),
    });
    expect(seen).toEqual(["alpha:a"]);
  });

  it("resolves an awaited handle instead of hanging", async () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "absent" });
    const handle = manager.getExtensionPoint({ ref, plugin: alpha });
    const awaited = await Promise.race([
      Promise.resolve(handle),
      new Promise((resolve) => setTimeout(() => resolve("hung"), 200)),
    ]);
    expect(awaited).not.toBe("hung");
  });

  it("names the available methods when a contributor calls an unknown one", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<{ registr(): void }>({ plugin: { pluginId: "test" }, id: "typo" });
    class Impl {
      register(): void {}
    }
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => new Impl() as unknown as { registr(): void },
    });
    expect(() =>
      manager.getExtensionPoint({ ref, plugin: alpha }).registr(),
    ).toThrow(
      "Plugin 'alpha' called 'registr' on the extension point 'test.typo', which has no such method. Available: register. [CSP206]",
    );
  });

  it("lists a point nobody offers with its contributors, until somebody does", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "absent" });
    manager.getExtensionPoint({ ref, plugin: beta }).register({ id: "b" });
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a" });
    expect(manager.listUnoffered()).toEqual([
      { id: "test.absent", contributors: ["alpha", "beta"] },
    ]);
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ register: () => {} }),
    });
    expect(manager.listUnoffered()).toEqual([]);
  });

  it("explains the missing plugin when the result of an undelivered call is used", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<{
      define(id: string): { report(): string };
    }>({ plugin: { pluginId: "test" },
    id: "kind" });
    const kind = manager.getExtensionPoint({ ref, plugin: alpha }).define("x");
    expect(() => kind.report()).toThrow("no installed plugin offers 'test.kind'");
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ define: (id) => ({ report: () => `reported ${id}` }) }),
    });
    expect(kind.report()).toBe("reported x");
  });

  it("delivers contributions again when a removable owner is reinstalled", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    const seen: string[] = [];
    const offer = (generation: number) =>
      manager.registerExtensionPoint({
        ref,
        owner: "owner",
        ownerRemovable: true,
        create: () => ({
          register: (definition) => {
            seen.push(`${generation}:${definition.id}`);
          },
        }),
      });
    offer(1);
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a" });
    manager.removePlugin({ pluginId: "owner" });
    offer(2);
    expect(seen).toEqual(["1:a", "2:a"]);
  });

  it("drops the contributions handle of an uninstalled contributor", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ plugin: { pluginId: "test" }, id: "things" });
    manager.registerExtensionPoint({
      ref,
      owner: "owner",
      create: () => ({ register: () => {} }),
    });
    manager.getExtensionPoint({ ref, plugin: alpha }).register({ id: "a" });
    manager.removePlugin({ pluginId: "alpha" });
    expect(manager.list()[0].contributors).toEqual([]);
  });
});
