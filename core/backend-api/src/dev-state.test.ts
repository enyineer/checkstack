import { describe, expect, it } from "bun:test";
import { devStateEnvDefaults, devStatePaths } from "./dev-state";

describe("devStatePaths", () => {
  const base = { repoRoot: "/work/checkstack", homeDir: "/home/me", env: {} };

  it("puts dev state under the user cache, outside the checkout", () => {
    const paths = devStatePaths({ ...base, namespace: "" });
    expect(
      paths.root.startsWith("/home/me/.cache/checkstack/dev/checkstack-"),
    ).toBe(true);
    expect(paths.root.endsWith("/default")).toBe(true);
    expect(paths.runtimePluginsDir).toBe(`${paths.root}/runtime_plugins`);
    expect(paths.dataDir).toBe(`${paths.root}/data`);
    expect(paths.root.startsWith("/work/checkstack")).toBe(false);
  });

  it("honours XDG_CACHE_HOME", () => {
    const paths = devStatePaths({
      ...base,
      namespace: "",
      env: { XDG_CACHE_HOME: "/cache" },
    });
    expect(paths.root.startsWith("/cache/checkstack/dev/")).toBe(true);
  });

  it("separates checkouts and instance namespaces", () => {
    const dev = devStatePaths({ ...base, namespace: "" }).root;
    const preview = devStatePaths({ ...base, namespace: "preview" }).root;
    const other = devStatePaths({
      ...base,
      repoRoot: "/work/other/checkstack",
      namespace: "",
    }).root;
    expect(new Set([dev, preview, other]).size).toBe(3);
    expect(preview.endsWith("/preview")).toBe(true);
    // Stable for the same checkout.
    expect(devStatePaths({ ...base, namespace: "" }).root).toBe(dev);
  });
});

describe("devStateEnvDefaults", () => {
  const paths = {
    root: "/c/default",
    runtimePluginsDir: "/c/default/runtime_plugins",
    dataDir: "/c/default/data",
  };

  it("fills the directories that are not configured", () => {
    expect(devStateEnvDefaults({ env: {}, paths })).toEqual({
      CHECKSTACK_RUNTIME_PLUGINS_DIR: "/c/default/runtime_plugins",
      CHECKSTACK_DATA_DIR: "/c/default/data",
    });
  });

  it("never overrides an explicit setting", () => {
    expect(
      devStateEnvDefaults({
        env: {
          CHECKSTACK_DATA_DIR: "/srv/data",
          CHECKSTACK_RUNTIME_PLUGINS_DIR: " ",
        },
        paths,
      }),
    ).toEqual({ CHECKSTACK_RUNTIME_PLUGINS_DIR: "/c/default/runtime_plugins" });
  });
});
