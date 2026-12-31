import {
  type WebSocketRouteRegistry,
  type WebSocketRouteHandler,
  type WebSocketRouteStore,
} from "@checkstack/backend-api/host";
import { createOwnedRegistry } from "@checkstack/backend-api";

/**
 * Global store for all registered WebSocket route handlers.
 * Plugins don't interact with this directly — they use a scoped
 * `WebSocketRouteRegistry` that auto-prefixes the pluginId.
 */
export class WebSocketRouteStoreImpl implements WebSocketRouteStore {
  // Built on `createOwnedRegistry`: a duplicate path throws naming both plugins
  // and an uninstalled plugin's routes stop upgrading. The scoped registry below
  // prefixes every path with the contributing plugin's id (not dot-separated, so
  // not a qualified id): ids are taken as given.
  private readonly handlers = createOwnedRegistry<{
    fullPath: string;
    handler: WebSocketRouteHandler;
  }>({
    name: "core.wsRoute",
    idMode: "global", notNamespaced: "the id is a URL path, prefixed with the plugin id by the scoped registry",
    idOf: (entry) => entry.fullPath,
  });

  /** Register a handler at a fully-qualified path (e.g., "satellite" or "satellite/connect"). */
  registerHandler({
    fullPath,
    handler,
    owner,
  }: {
    fullPath: string;
    handler: WebSocketRouteHandler;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void {
    this.handlers.register({ owner, definition: { fullPath, handler } });
  }

  getHandler(fullPath: string): WebSocketRouteHandler | undefined {
    return this.handlers.get(fullPath)?.handler;
  }
}

/**
 * Create a scoped WebSocket route registry for a specific plugin.
 * Auto-prefixes all paths with the plugin's ID.
 */
export function createScopedWsRegistry(
  store: WebSocketRouteStoreImpl,
  pluginId: string,
): WebSocketRouteRegistry {
  return {
    register(path: string, handler: WebSocketRouteHandler): void {
      // Normalize: "/" maps to just the pluginId, "/foo" maps to "pluginId/foo".
      // Paths are documented to start with `/` (see WebSocketRouteRegistry).
      const suffix = path === "/" ? "" : path;
      const fullPath = `${pluginId}${suffix}`;
      store.registerHandler({ fullPath, handler, owner: { pluginId } });
    },
  };
}
