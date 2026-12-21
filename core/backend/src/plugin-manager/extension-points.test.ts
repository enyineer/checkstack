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
    const ref = createExtensionPoint<Handle>({ id: "test.things" });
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

  it("lists the owner and what every plugin contributed", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ id: "test.things" });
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
    const ref = createExtensionPoint<Handle>({ id: "test.things" });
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
    const ref = createExtensionPoint<{ add(): Promise<void> }>({ id: "test.async" });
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
    const lateRef = createExtensionPoint<Handle>({ id: "test.late" });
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
    const ref = createSingleOwnerExtensionPoint<Handle>({ id: "test.slot" });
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
    const ref = createExtensionPoint<Handle>({ id: "test.things" });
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
    const ref = createExtensionPoint<Handle>({ id: "test.things" });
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

  it("drops the contributions handle of an uninstalled contributor", () => {
    const manager = createExtensionPointManager();
    const ref = createExtensionPoint<Handle>({ id: "test.things" });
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
