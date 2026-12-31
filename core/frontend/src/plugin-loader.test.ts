import { describe, it, expect, mock, beforeAll, afterAll, beforeEach } from "bun:test";

// The loader registers each runtime (installed) plugin as a Module Federation
// remote (`registerRemotes`) and loads its exposed `./plugin` (`loadRemote`).
// Stub both so the test exercises the loader's wiring without a real federation
// host. `@module-federation/runtime` has exactly one importer in the repo
// (plugin-loader.ts) and no other test imports it, so this process-wide
// `mock.module` can't leak into another suite's expectations.
const registerRemotes = mock(
  (
    _remotes: Array<{ name: string; entry: string }>,
    _options?: { force?: boolean },
  ) => {},
);
const loadRemote = mock((id: string) => {
  // The host loads `<remoteName>/plugin`; hand back a valid FrontendPlugin.
  if (id === "remote_plugin/plugin") {
    return Promise.resolve({
      default: { metadata: { pluginId: "remote-plugin" }, extensions: [] },
    });
  }
  // A single-package plugin: package `@acme/widget`, plugin id `widget`.
  if (id === "acme_widget/plugin") {
    return Promise.resolve({
      default: { metadata: { pluginId: "widget" }, extensions: [] },
    });
  }
  // A bundle's frontend package: package name differs from the plugin id.
  if (id === "acme_gadget_frontend/plugin") {
    return Promise.resolve({
      default: { metadata: { pluginId: "gadget" }, extensions: [] },
    });
  }
  // A runtime plugin that claims a bundled plugin's id.
  if (id === "impostor/plugin") {
    return Promise.resolve({
      default: { metadata: { pluginId: "local" }, extensions: [] },
    });
  }
  // Two remotes where the FIRST one downloads last.
  if (id === "slow_first/plugin") {
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve({
            default: { metadata: { pluginId: "slow-first" }, extensions: [] },
          }),
        30,
      ),
    );
  }
  if (id === "fast_second/plugin") {
    return Promise.resolve({
      default: { metadata: { pluginId: "fast-second" }, extensions: [] },
    });
  }
  return Promise.resolve(undefined);
});

mock.module("@module-federation/runtime", () => ({
  registerRemotes,
  // Only used for the dev-only editor share; bun test is not a Vite dev
  // build, so the loader never calls it here.
  registerShared: mock(() => {}),
  loadRemote,
  getInstance: () => undefined,
}));

// Mock fetch for the enabled-plugins endpoint.
const mockFetch = mock((url: string) => {
  if (url === "/api/plugins") {
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve([{ name: "remote-plugin", path: "/dist" }]),
    } as unknown as Response);
  }
  return Promise.resolve({ ok: false } as unknown as Response);
});

// bun test runs every file in ONE shared process, so leaving fetch overridden
// on `global` leaks into other files - scope it to this suite's lifecycle.
const originalFetch = global.fetch;

beforeAll(() => {
  (global as unknown as { fetch: typeof fetch }).fetch = mockFetch as never;
});

afterAll(() => {
  (global as unknown as { fetch: typeof fetch }).fetch = originalFetch;
});

describe("frontend plugin loader", () => {
  beforeEach(() => {
    mockFetch.mockClear();
    registerRemotes.mockClear();
    loadRemote.mockClear();
  });

  it("registers bundled plugins and loads enabled runtime plugins as MF remotes", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    // Dynamic import so the `mock.module` above is in effect for the loader.
    const { registerLocalPlugins, loadRemotePlugins } = await import("./plugin-loader");

    hostPluginRegistry.reset();

    // Bundled (local) plugins arrive as already-resolved modules from the eager
    // `import.meta.glob`; the override stands in for that map.
    const bundledModules = {
      "../../../plugins/local-frontend/src/index.tsx": {
        default: { metadata: { pluginId: "local" }, extensions: [] },
      },
    };

    registerLocalPlugins(bundledModules);
    await loadRemotePlugins();

    const ids = hostPluginRegistry
      .getPlugins()
      .map((p) => p.metadata.pluginId);
    // Bundled local plugin registered from the eager module map.
    expect(ids).toContain("local");
    // Runtime plugin loaded via MF and registered.
    expect(ids).toContain("remote-plugin");

    // The remote is registered under its identifier-safe name, pointing at the
    // backend-served manifest, and loaded via its exposed `./plugin`.
    expect(registerRemotes).toHaveBeenCalledWith(
      [
        {
          name: "remote_plugin",
          entry: "/assets/plugins/remote-plugin/mf-manifest.json",
        },
      ],
      { force: true },
    );
    expect(loadRemote).toHaveBeenCalledWith("remote_plugin/plugin");

    hostPluginRegistry.reset();
  });

  it("registerLocalPlugins registers bundled plugins synchronously with no fetch", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { registerLocalPlugins } = await import("./plugin-loader");

    hostPluginRegistry.reset();
    registerLocalPlugins({
      "../../../plugins/local-frontend/src/index.tsx": {
        default: { metadata: { pluginId: "local" }, extensions: [] },
      },
    });

    expect(
      hostPluginRegistry.getPlugins().map((p) => p.metadata.pluginId),
    ).toContain("local");
    // First-paint critical path must not touch the network.
    expect(mockFetch).not.toHaveBeenCalled();

    hostPluginRegistry.reset();
  });

  it("registers a plugin that contributes only settings sections", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { registerLocalPlugins } = await import("./plugin-loader");

    hostPluginRegistry.reset();
    registerLocalPlugins({
      "../../cache-frontend/src/index.tsx": {
        cachePlugin: {
          metadata: { pluginId: "settings-only" },
          settings: { sections: [] },
        },
      },
    });

    expect(
      hostPluginRegistry.getPlugins().map((p) => p.metadata.pluginId),
    ).toContain("settings-only");

    hostPluginRegistry.reset();
  });

  it("loadRemotePlugins uses the inlined enabledPlugins list without fetching /api/plugins", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { loadRemotePlugins } = await import("./plugin-loader");

    hostPluginRegistry.reset();
    await loadRemotePlugins({
      enabledPlugins: [{ name: "remote-plugin", path: "/dist" }],
    });

    // The inlined list is used directly — the /api/plugins round trip is gone.
    expect(mockFetch).not.toHaveBeenCalledWith("/api/plugins");
    expect(loadRemote).toHaveBeenCalledWith("remote_plugin/plugin");
    expect(
      hostPluginRegistry.getPlugins().map((p) => p.metadata.pluginId),
    ).toContain("remote-plugin");

    hostPluginRegistry.reset();
  });

  it("rejects a runtime plugin that claims a bundled plugin's id, loudly, and keeps the bundled one", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { registerLocalPlugins, loadRemotePlugins } = await import("./plugin-loader");
    hostPluginRegistry.reset();
    registerLocalPlugins({
      "../../../plugins/local-frontend/src/index.tsx": {
        default: { metadata: { pluginId: "local" }, extensions: [] },
      },
    });
    const original = console.error;
    const logged: string[] = [];
    console.error = (...args: unknown[]) => void logged.push(args.join(" "));
    try {
      await loadRemotePlugins({
        enabledPlugins: [{ name: "impostor", path: "/dist" }],
      });
    } finally {
      console.error = original;
    }
    expect(logged.join("\n")).toMatch(/Rejected remote plugin impostor.*already registered by a bundled plugin/s);
    const plugins = hostPluginRegistry.getPlugins();
    expect(plugins).toHaveLength(1);
    expect(plugins[0].metadata.firstParty).toBe(true);
    hostPluginRegistry.reset();
  });

  it("loads remotes in parallel and registers them in the list's order", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { loadRemotePlugins } = await import("./plugin-loader");
    hostPluginRegistry.reset();
    const started = Date.now();
    await loadRemotePlugins({
      enabledPlugins: [
        { name: "slow-first", path: "/a" },
        { name: "fast-second", path: "/b" },
      ],
    });
    // Both downloads overlapped (sequential would take the sum, not the max)...
    expect(Date.now() - started).toBeLessThan(200);
    // ...and registration order is the list's order, not completion order.
    expect(hostPluginRegistry.getPlugins().map((p) => p.metadata.pluginId)).toEqual([
      "slow-first",
      "fast-second",
    ]);
    expect(hostPluginRegistry.getPlugins().every((p) => p.metadata.firstParty === false)).toBe(true);
    hostPluginRegistry.reset();
  });

  it("syncRemotePlugins follows installs, upgrades and removals it could not hear about", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { loadSinglePlugin, syncRemotePlugins, unloadPlugin } = await import("./plugin-loader");
    hostPluginRegistry.reset();
    // The loader still remembers it from the first test of this file.
    unloadPlugin({ packageName: "remote-plugin" });
    const ids = () => hostPluginRegistry.getPlugins().map((p) => p.metadata.pluginId);
    await loadSinglePlugin({ packageName: "@acme/widget", version: "1.0.0" });
    registerRemotes.mockClear();

    // No answer: nothing changes.
    mockFetch.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    await syncRemotePlugins();
    expect(ids()).toEqual(["widget"]);

    // The endpoint lists only `remote-plugin`.
    await syncRemotePlugins();
    expect(ids()).toEqual(["remote-plugin"]);
    expect(registerRemotes).toHaveBeenCalledTimes(1);

    // Nothing changed since: nothing is loaded again.
    await syncRemotePlugins();
    expect(registerRemotes).toHaveBeenCalledTimes(1);
    unloadPlugin({ packageName: "remote-plugin" });
    hostPluginRegistry.reset();
  });

  it("replaces the remote with the new version's entry after a reinstall", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { loadSinglePlugin, unloadPlugin } = await import("./plugin-loader");
    hostPluginRegistry.reset();
    registerRemotes.mockClear();

    await loadSinglePlugin({ packageName: "@acme/widget", version: "1.0.0" });
    unloadPlugin({ packageName: "@acme/widget" });
    await loadSinglePlugin({ packageName: "@acme/widget", version: "2.0.0" });

    expect(registerRemotes.mock.calls.map((call) => call[0][0].entry)).toEqual([
      "/assets/plugins/@acme/widget/@1.0.0/mf-manifest.json",
      "/assets/plugins/@acme/widget/@2.0.0/mf-manifest.json",
    ]);
    expect(registerRemotes.mock.calls.every((call) => call[1]?.force)).toBe(true);
    unloadPlugin({ packageName: "@acme/widget" });
    hostPluginRegistry.reset();
  });

  it("upgrades a loaded plugin in place, and keeps it when the new version is broken", async () => {
    const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
    const { loadSinglePlugin } = await import("./plugin-loader");
    hostPluginRegistry.reset();
    await loadSinglePlugin({ packageName: "@acme/widget", version: "3.0.0" });
    const before = hostPluginRegistry.getPlugins()[0];

    await loadSinglePlugin({ packageName: "@acme/widget", version: "4.0.0" });
    const upgraded = hostPluginRegistry.getPlugins();
    expect(upgraded).toHaveLength(1);
    expect(upgraded[0]).not.toBe(before);

    // 5.0.0 exposes no plugin at all.
    loadRemote.mockImplementationOnce(() => Promise.resolve({ default: {} } as never));
    await expect(
      loadSinglePlugin({ packageName: "@acme/widget", version: "5.0.0" }),
    ).rejects.toThrow();
    expect(hostPluginRegistry.getPlugins()).toEqual([...upgraded]);
  });

  describe("runtime install and uninstall by package name", () => {
    const ids = async () => {
      const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
      return hostPluginRegistry.getPlugins().map((p) => p.metadata.pluginId);
    };

    it("loads a single-package plugin by its package name and unloads it by the same name", async () => {
      const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
      const { loadSinglePlugin, unloadPlugin } = await import("./plugin-loader");
      hostPluginRegistry.reset();

      await loadSinglePlugin({ packageName: "@acme/widget", version: "1.0.0" });
      expect(registerRemotes).toHaveBeenCalledWith(
        [
          {
            name: "acme_widget",
            entry: "/assets/plugins/@acme/widget/@1.0.0/mf-manifest.json",
          },
        ],
        { force: true },
      );
      expect(await ids()).toContain("widget");

      unloadPlugin({ packageName: "@acme/widget" });
      expect(await ids()).not.toContain("widget");
    });

    it("unloads a bundle's frontend package although its package name is not the plugin id", async () => {
      const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
      const { loadSinglePlugin, unloadPlugin } = await import("./plugin-loader");
      hostPluginRegistry.reset();

      await loadSinglePlugin({ packageName: "@acme/gadget-frontend" });
      expect(await ids()).toContain("gadget");

      unloadPlugin({ packageName: "@acme/gadget-frontend" });
      expect(await ids()).not.toContain("gadget");
    });

    it("ignores a repeated install signal and an unload of a package it never loaded", async () => {
      const { hostPluginRegistry } = await import("@checkstack/frontend-api/host");
      const { loadSinglePlugin, unloadPlugin } = await import("./plugin-loader");
      hostPluginRegistry.reset();

      await loadSinglePlugin({ packageName: "@acme/widget" });
      loadRemote.mockClear();
      await loadSinglePlugin({ packageName: "@acme/widget" });
      expect(loadRemote).not.toHaveBeenCalled();

      unloadPlugin({ packageName: "@acme/never-loaded" });
      expect(await ids()).toContain("widget");

      unloadPlugin({ packageName: "@acme/widget" });
      hostPluginRegistry.reset();
    });
  });
});
