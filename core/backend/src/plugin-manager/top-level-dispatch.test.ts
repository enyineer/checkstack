import { afterEach, describe, expect, it } from "bun:test";
import { Hono } from "hono";
import type { PluginMetadata } from "@checkstack/common";
import { createApiRouteHandler } from "./api-router";
import {
  declareTopLevelMount,
  resetTopLevelMounts,
} from "./top-level-handlers";

/**
 * The API route handler serves a top-level mount BEFORE plugin resolution and
 * authentication (the handler authenticates its own callers), and a real plugin
 * of the same name always wins.
 */
function appWith({ pluginIds }: { pluginIds: string[] }) {
  const metadata = new Map<string, PluginMetadata>(
    pluginIds.map((id) => [id, { pluginId: id } as PluginMetadata]),
  );
  // An empty registry: any attempt to resolve a request context (auth) throws,
  // so a response proves the mount ran first.
  const handler = createApiRouteHandler({
    registry: {
      get: () => {
        throw new Error("auth must not run for a top-level mount");
      },
    } as never,
    pluginRpcRouters: new Map(),
    pluginHttpHandlers: new Map(),
    pluginMetadataRegistry: metadata,
  });
  const app = new Hono();
  app.all("/api/:pluginId/*", handler);
  return app;
}

afterEach(() => resetTopLevelMounts());

describe("top-level mount dispatch", () => {
  it("serves the mount before auth, with the original request", async () => {
    declareTopLevelMount({
      owner: "test",
      segment: "push",
      handler: async (req) => new Response(`ping ${new URL(req.url).pathname}`),
      secretPathSegments: 1,
    });
    const response = await appWith({ pluginIds: [] }).request("/api/push/abc/start");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ping /api/push/abc/start");
  });

  it("never shadows a plugin that owns the same id", async () => {
    declareTopLevelMount({
      owner: "test",
      segment: "push",
      handler: async () => new Response("mount"),
      secretPathSegments: 1,
    });
    // With a plugin `push` registered, the request goes down the plugin path
    // (which needs auth and so reaches the registry), not to the mount.
    const response = await appWith({ pluginIds: ["push"] }).request("/api/push/abc");
    expect(await response.text()).not.toBe("mount");
  });
});
