import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect, mock, afterAll } from "bun:test";
import { render } from "@testing-library/react";
import * as realSignalFrontend from "@checkstack/signal-frontend";
import { PLUGIN_INSTALLED, PLUGIN_DEREGISTERED } from "@checkstack/signal-common/host";

// Snapshot the real module so the mock can be restored for later files.
const realSignalFrontendModule = { ...realSignalFrontend };

const loadSinglePlugin = mock(
  async (_args: { packageName: string; version?: string }) => {},
);
const unloadPlugin = mock((_args: { packageName: string }) => {});
const syncRemotePlugins = mock(async () => {});
let reconnected = () => {};
const subscriptions = new Map<string, (payload: never) => void>();

mock.module("@checkstack/signal-frontend", () => ({
  ...realSignalFrontendModule,
  useSignal: (signal: { id: string }, cb: (payload: never) => void) => {
    subscriptions.set(signal.id, cb);
  },
  useSignalReconnected: (cb: () => void) => {
    reconnected = cb;
  },
}));
mock.module("../plugin-loader", () => ({
  loadSinglePlugin,
  syncRemotePlugins,
  unloadPlugin,
}));

afterAll(() => {
  mock.module("@checkstack/signal-frontend", () => realSignalFrontendModule);
});

const { usePluginLifecycle, createPluginLifecycleHandlers } = await import(
  "./usePluginLifecycle"
);

function Host() {
  usePluginLifecycle();
  return null;
}

describe("usePluginLifecycle after an interruption", () => {
  it("compares the loaded plugins with the server's list", () => {
    render(<Host />);
    expect(syncRemotePlugins).not.toHaveBeenCalled();
    reconnected();
    expect(syncRemotePlugins).toHaveBeenCalledTimes(1);
  });
});

describe("createPluginLifecycleHandlers", () => {
  it("loads by the package name and version carried in the signal", async () => {
    const load = mock(
      async (_args: { packageName: string; version?: string }) => {},
    );
    const handlers = createPluginLifecycleHandlers({
      loader: { loadSinglePlugin: load, unloadPlugin: () => {} },
    });
    await handlers.onInstalled({ packageName: "@acme/widget", version: "2.0.0" });
    expect(load).toHaveBeenCalledWith({
      packageName: "@acme/widget",
      version: "2.0.0",
    });
  });

  it("swallows a load failure instead of crashing the signal pipeline", async () => {
    const handlers = createPluginLifecycleHandlers({
      loader: {
        loadSinglePlugin: async () => {
          throw new Error("404");
        },
        unloadPlugin: () => {},
      },
    });
    await handlers.onInstalled({ packageName: "@acme/widget" });
  });

  it("unloads by package name", () => {
    const unload = mock((_args: { packageName: string }) => {});
    const handlers = createPluginLifecycleHandlers({
      loader: { loadSinglePlugin: async () => {}, unloadPlugin: unload },
    });
    handlers.onDeregistered({ packageName: "@acme/widget-frontend" });
    expect(unload).toHaveBeenCalledWith({ packageName: "@acme/widget-frontend" });
  });
});

describe("usePluginLifecycle", () => {
  it("wires both lifecycle signals to the loader", async () => {
    render(<Host />);

    const onInstalled = subscriptions.get(PLUGIN_INSTALLED.id);
    const onDeregistered = subscriptions.get(PLUGIN_DEREGISTERED.id);
    expect(onInstalled).toBeDefined();
    expect(onDeregistered).toBeDefined();

    await (
      onInstalled as (p: { packageName: string; version: string }) => Promise<void>
    )({
      packageName: "@acme/widget",
      version: "1.0.0",
    });
    expect(loadSinglePlugin).toHaveBeenCalledWith({
      packageName: "@acme/widget",
      version: "1.0.0",
    });

    (onDeregistered as (p: { packageName: string }) => void)({
      packageName: "@acme/widget",
    });
    expect(unloadPlugin).toHaveBeenCalledWith({ packageName: "@acme/widget" });
  });
});
