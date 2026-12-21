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
