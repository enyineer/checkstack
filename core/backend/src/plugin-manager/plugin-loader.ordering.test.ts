import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import {
  cacheBackendExtensionPoint,
  createExtensionPoint,
  queueBackendExtensionPoint,
} from "@checkstack/backend-api";
import { assertOrderingDeclared } from "./plugin-loader";

describe("assertOrderingDeclared (the contributes ordering trap)", () => {
  it("refuses a queue backend contribution from a plugin that never declared contributes", () => {
    expect(() =>
      assertOrderingDeclared({
        ref: queueBackendExtensionPoint,
        pluginId: "queue-forgetful",
        pendingInits: [{ metadata: testPluginMetadata({ pluginId: "queue-forgetful" }) }],
      }),
    ).toThrow(
      /queue-forgetful.*queue\.backend.*contributes.*core\.queueManager/,
    );
  });

  it("refuses a cache backend contribution when contributes names another point", () => {
    expect(() =>
      assertOrderingDeclared({
        ref: cacheBackendExtensionPoint,
        pluginId: "cache-forgetful",
        pendingInits: [
          {
            metadata: testPluginMetadata({ pluginId: "cache-forgetful" }),
            contributes: [queueBackendExtensionPoint],
          },
        ],
      }),
    ).toThrow(/cache-forgetful.*cache\.backend/);
  });

  it("accepts a plugin that declared contributes on one of its inits", () => {
    expect(() =>
      assertOrderingDeclared({
        ref: queueBackendExtensionPoint,
        pluginId: "queue-memory",
        pendingInits: [
          { metadata: testPluginMetadata({ pluginId: "queue-memory" }) },
          {
            metadata: testPluginMetadata({ pluginId: "queue-memory" }),
            contributes: [queueBackendExtensionPoint],
          },
        ],
      }),
    ).not.toThrow();
  });

  it("ignores a declaration made by another plugin", () => {
    expect(() =>
      assertOrderingDeclared({
        ref: queueBackendExtensionPoint,
        pluginId: "queue-forgetful",
        pendingInits: [
          { metadata: testPluginMetadata({ pluginId: "queue-forgetful" }) },
          {
            metadata: testPluginMetadata({ pluginId: "queue-other" }),
            contributes: [queueBackendExtensionPoint],
          },
        ],
      }),
    ).toThrow();
  });

  it("does not constrain an extension point without ordering needs", () => {
    const plain = createExtensionPoint<{ register(): void }>({
      id: "test.plain",
    });
    expect(() =>
      assertOrderingDeclared({
        ref: plain,
        pluginId: "anything",
        pendingInits: [],
      }),
    ).not.toThrow();
  });
});

describe("what the platform starts between init and afterPluginsReady", () => {
  it("awaits onPluginsInitialized after the last init, before any afterPluginsReady", async () => {
    // The cache backend serves from here on: plugins write and invalidate in
    // `afterPluginsReady`, and both used to be dropped.
    const source = await Bun.file(new URL("plugin-loader.ts", import.meta.url)).text();
    const at = (text: string) => {
      const index = source.indexOf(text);
      expect(index).toBeGreaterThan(-1);
      return index;
    };
    expect(at("await deps.onPluginsInitialized?.()")).toBeGreaterThan(at("Phase 2, pass 2"));
    expect(at("await deps.onPluginsInitialized?.()")).toBeLessThan(at("await p.afterPluginsReady("));
    const server = await Bun.file(new URL("../index.ts", import.meta.url)).text();
    expect(server).toMatch(/onPluginsInitialized: async \(\) => \{[^}]*cacheManager\.loadConfiguration\(\)/);
  });
});
