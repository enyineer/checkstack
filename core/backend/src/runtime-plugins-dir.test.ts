import { describe, expect, it } from "bun:test";
import { resolveRuntimePluginsDir } from "./runtime-plugins-dir";

describe("resolveRuntimePluginsDir", () => {
  it("defaults to runtime_plugins under the working directory", () => {
    expect(
      resolveRuntimePluginsDir({ env: {}, cwd: "/app/core/backend" }),
    ).toBe("/app/core/backend/runtime_plugins");
  });

  it("uses CHECKSTACK_RUNTIME_PLUGINS_DIR when set, resolved against cwd", () => {
    expect(
      resolveRuntimePluginsDir({
        env: { CHECKSTACK_RUNTIME_PLUGINS_DIR: "/srv/plugins" },
        cwd: "/app",
      }),
    ).toBe("/srv/plugins");
    expect(
      resolveRuntimePluginsDir({
        env: { CHECKSTACK_RUNTIME_PLUGINS_DIR: "cache/plugins" },
        cwd: "/app",
      }),
    ).toBe("/app/cache/plugins");
  });

  it("ignores a blank setting", () => {
    expect(
      resolveRuntimePluginsDir({
        env: { CHECKSTACK_RUNTIME_PLUGINS_DIR: "  " },
        cwd: "/app",
      }),
    ).toBe("/app/runtime_plugins");
  });
});
