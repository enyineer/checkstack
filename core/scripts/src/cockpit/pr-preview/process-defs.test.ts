import { describe, expect, it } from "bun:test";
import { buildPreviewProcessDefs } from "./process-defs.ts";

describe("buildPreviewProcessDefs", () => {
  const defs = buildPreviewProcessDefs({
    backendPort: 41234,
    vitePort: 45678,
    previewDatabaseUrl: "postgres://c:c@localhost:5432/checkstack_preview",
    namespace: "preview",
    statePaths: {
      dataDir: "/cache/preview/data",
      runtimePluginsDir: "/cache/preview/runtime_plugins",
    },
  });
  const byId = Object.fromEntries(defs.map((d) => [d.id, d]));

  it("points the backend at its own port, the preview db, the namespace, and data dir", () => {
    expect(byId.backend?.env?.PORT).toBe("41234");
    expect(byId.backend?.env?.DATABASE_URL).toBe(
      "postgres://c:c@localhost:5432/checkstack_preview",
    );
    expect(byId.backend?.env?.CHECKSTACK_INSTANCE_NAMESPACE).toBe("preview");
    expect(byId.backend?.env?.CHECKSTACK_DATA_DIR).toBe("/cache/preview/data");
    expect(byId.backend?.env?.CHECKSTACK_RUNTIME_PLUGINS_DIR).toBe(
      "/cache/preview/runtime_plugins",
    );
    // The dev entry keeps any remaining state outside the checkout too.
    expect(byId.backend?.args).toContain("src/dev.ts");
    // BASE_URL is the preview vite origin so the SPA is same-origin.
    expect(byId.backend?.env?.BASE_URL).toBe("http://localhost:45678");
    // INTERNAL_URL targets the preview backend's own port so intra-instance
    // server-to-server RPC never hits the primary dev backend on :3000.
    expect(byId.backend?.env?.INTERNAL_URL).toBe("http://localhost:41234");
    expect(byId.backend?.cwd).toBe("core/backend");
  });

  it("serves the frontend on a strict random port proxying the preview backend", () => {
    expect(byId.frontend?.args).toEqual([
      "x",
      "vite",
      "--port",
      "45678",
      "--strictPort",
    ]);
    expect(byId.frontend?.env?.CHECKSTACK_DEV_BACKEND_URL).toBe(
      "http://localhost:41234",
    );
    expect(byId.frontend?.cwd).toBe("core/frontend");
  });

  it("marks both as long-running", () => {
    expect(byId.backend?.oneShot).toBe(false);
    expect(byId.frontend?.oneShot).toBe(false);
  });
});
