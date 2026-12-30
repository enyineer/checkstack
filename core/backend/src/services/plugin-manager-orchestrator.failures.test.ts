import { describe, expect, it, mock } from "bun:test";
import os from "node:os";
import path from "node:path";
import { coreServices } from "@checkstack/backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import { PluginEventRecorder } from "./plugin-event-recorder";
import { uninstallOriginator } from "./plugin-manager-orchestrator";
import { PluginInstallError } from "./plugin-installers/plugin-install-error";
import { ServiceRegistry } from "./service-registry";

const row = {
  name: "@acme/widget-backend",
  version: "1.0.0",
  type: "backend",
  path: path.join(os.tmpdir(), "widget"),
  enabled: true,
  isUninstallable: true,
  isPrimary: true,
  bundleId: null,
  metadata: { checkstack: { pluginId: "widget" } },
  metadataPluginId: "widget",
};

describe("plugin events", () => {
  it("a failed write is logged, not thrown", async () => {
    const recorder = new PluginEventRecorder(
      {
        insert: () => ({
          values: async () => {
            throw new Error("database failover");
          },
        }),
      } as never,
      "instance",
    );
    await recorder.record({ action: "install", phase: "validate", status: "started" });
  });
});

describe("uninstall with an instance that does not unload in time", () => {
  it("deletes nothing and names the instance", async () => {
    const execute = mock(async () => {});
    const remove = mock(() => ({ where: async () => {} }));
    const deleteArtifact = mock(async () => {});
    const registry = new ServiceRegistry();
    registry.register(coreServices.advisoryLock, {
      tryAcquire: async () => ({ release: async () => {} }),
    } as never);
    registry.register(hostServices.pluginArtifactStore, { delete: deleteArtifact } as never);
    // The clock jumps past the follow timeout after the first look.
    const now = Date.now;
    let looked = false;
    Date.now = () => now() + (looked ? 10 * 60_000 : 0);
    try {
      const uninstall = uninstallOriginator({
        pluginName: row.name,
        deleteSchema: true,
        deleteConfigs: true,
        cascade: false,
        db: {
          select: () => ({ from: async () => [row] }),
          update: () => ({ set: () => ({ where: async () => {} }) }),
          execute,
          delete: remove,
        } as never,
        registry,
        pluginManager: {
          syncRuntimePlugins: async () => {},
          broadcastPluginChange: async () => {},
          getInstanceStates: () => ({
            list: async () => {
              looked = true;
              return [{ instanceId: "a", hostname: "pod-7", pluginName: row.name }];
            },
            liveInstances: async () => ["a"],
          }),
        } as never,
        eventRecorder: { record: async () => {} } as never,
      });
      const error = await uninstall.then(
        () => {},
        (error_: unknown) => error_,
      );
      expect(error).toBeInstanceOf(PluginInstallError);
      expect((error as PluginInstallError).message).toContain("pod-7");
      expect((error as PluginInstallError).message).toContain("CSP720");
    } finally {
      Date.now = now;
    }
    expect(execute).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(deleteArtifact).not.toHaveBeenCalled();
  });
});
