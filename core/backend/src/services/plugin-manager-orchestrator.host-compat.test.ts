import { hostServices } from "@checkstack/backend-api/host";
import { describe, expect, it, mock } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { coreServices } from "@checkstack/backend-api";
import type { InstallPackageMetadata } from "@checkstack/common";
import { RELEASE_VERSION } from "../generated/release-version";
import { ServiceRegistry } from "./service-registry";
import { installOriginator } from "./plugin-manager-orchestrator";
import { PluginInstallError } from "./plugin-installers/plugin-install-error";

/**
 * The install half of the ordering guarantee: `checkstack.engines` is read from
 * the fetched package manifest and checked in the VALIDATE step, before the
 * artifact is stored, before the `plugins` row is written and before the
 * install is broadcast. Migrations only run when an instance loads the plugin
 * after that broadcast, so a refused plugin can never migrate anything.
 */

const major = Number(RELEASE_VERSION.split(".")[0]);

function packageJson({ engines }: { engines?: string }): InstallPackageMetadata {
  return {
    name: "@acme/widget-backend",
    version: "1.0.0",
    description: "Widget",
    author: "Acme",
    license: "MIT",
    checkstack: { type: "backend", pluginId: "widget", engines },
  };
}

async function install({ engines }: { engines?: string }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-compat-"));
  const store = mock(async () => ({ contentHash: "x" }));
  const insert = mock(() => {
    throw new Error("the plugins row must not be written");
  });
  const tryRuntimePlugin = mock(async () => {});
  const record = mock(async () => {});
  const registry = new ServiceRegistry();
  registry.register(hostServices.pluginInstallerRegistry, {
    fetchTarball: async () => ({
      tarball: new Uint8Array(),
      packageJson: packageJson({ engines }),
    }),
  } as never);
  registry.register(hostServices.pluginArtifactStore, { store } as never);

  registry.register(coreServices.advisoryLock, {
    tryAcquire: async () => ({ release: async () => {} }),
  } as never);

  const result = await installOriginator({
    source: { type: "npm", packageName: "@acme/widget-backend" },
    pluginManager: { tryRuntimePlugin } as never,
    db: { insert, select: () => ({ from: async () => [] }) } as never,
    registry,
    workspaceRoot: dir,
    runtimeDir: dir,
    eventRecorder: { record } as never,
  }).then(
    (value) => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error }),
  );
  return { result, store, insert, tryRuntimePlugin };
}

describe("install: engines is checked before anything is persisted or migrated", () => {
  it("refuses a range that excludes the host and touches nothing", async () => {
    const { result, store, insert, tryRuntimePlugin } = await install({
      engines: `^${major + 1}.0.0`,
    });
    expect(result.error).toBeInstanceOf(PluginInstallError);
    const error = result.error as PluginInstallError;
    expect(error.kind).toBe("COMPATIBILITY_FAILED");
    expect(error.message).toContain("@acme/widget-backend");
    expect(error.message).toContain(`^${major + 1}.0.0`);
    expect(error.message).toContain(RELEASE_VERSION);
    expect(store).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(tryRuntimePlugin).not.toHaveBeenCalled();
  });

  it("refuses a third-party package that declares no engines", async () => {
    const { result, store, tryRuntimePlugin } = await install({});
    expect((result.error as PluginInstallError).kind).toBe("COMPATIBILITY_FAILED");
    expect((result.error as PluginInstallError).message).toContain(
      "declares no `checkstack.engines`",
    );
    expect(store).not.toHaveBeenCalled();
    expect(tryRuntimePlugin).not.toHaveBeenCalled();
  });
});
