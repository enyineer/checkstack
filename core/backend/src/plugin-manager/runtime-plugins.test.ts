import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hostServices } from "@checkstack/backend-api/host";
import { pluginError } from "@checkstack/common/host";
import { ServiceRegistry } from "../services/service-registry";
import {
  RuntimePlugins,
  type RuntimePluginRow,
  type RuntimePluginsHost,
} from "./runtime-plugins";

const row = (name: string): RuntimePluginRow => ({
  name,
  version: "1.0.0",
  type: "backend",
  bundleId: null,
  isPrimary: true,
  installedDigest: "digest",
  metadata: { checkstack: { engines: ">=0.1.0" } },
  metadataPluginId: null,
});

describe("a plugin that waits for something not installed", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  /**
   * Fetching the package stands for the whole attempt (unpack, install, import,
   * start) and fails with the error a start with a missing service has.
   */
  function world() {
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-plugins-"));
    dirs.push(runtimeDir);
    const attempts: string[] = [];
    const registry = new ServiceRegistry();
    registry.register(hostServices.pluginArtifactStore, {
      fetch: async ({ pluginName }: { pluginName: string }) => {
        attempts.push(pluginName);
        throw pluginError({ code: "CSP112", message: "It needs a missing service." });
      },
    } as never);
    const host = {
      state: { registry, db: {} },
      runtimeDir,
      states: { instanceId: "i", set: async () => {}, retain: async () => {} },
      forgetStopped: async () => {},
    } as unknown as RuntimePluginsHost;
    const plugins = new RuntimePlugins(host);
    const heartbeat = (...names: string[]) =>
      plugins.reconcile({ loadRows: async () => names.map((name) => row(name)) });
    return { attempts, plugins, heartbeat };
  }

  it("is tried once, not with every heartbeat", async () => {
    const { attempts, heartbeat } = world();
    for (let i = 0; i < 4; i++) await heartbeat("needy");
    expect(attempts).toEqual(["needy"]);
  });

  it("is not tried again after the boot left it out", async () => {
    const { attempts, plugins, heartbeat } = world();
    plugins.adopt([{ rows: [row("other")] }]);
    plugins.noteFailed({ rows: [row("needy")], code: "CSP112" });
    for (let i = 0; i < 3; i++) await heartbeat("needy", "other");
    expect(attempts).toEqual([]);
  });

  it("is tried again when another plugin runs that did not before", async () => {
    const { attempts, plugins, heartbeat } = world();
    await heartbeat("needy");
    plugins.adopt([{ rows: [row("other")] }]);
    for (let i = 0; i < 3; i++) await heartbeat("needy", "other");
    expect(attempts).toEqual(["needy", "needy"]);
  });

  it("is tried again when an administrator asks for it", async () => {
    const { attempts, plugins, heartbeat } = world();
    await heartbeat("needy");
    await plugins.reconcile({ loadRows: async () => [row("needy")], retry: ["needy"] });
    expect(attempts).toEqual(["needy", "needy"]);
  });
});
