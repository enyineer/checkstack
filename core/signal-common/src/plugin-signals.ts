import { corePluginMetadata } from "@checkstack/common/host";
import { z } from "zod";
import { createSignal } from "./index";

/**
 * Broadcast to all frontends when a plugin's FRONTEND remote has been installed
 * on the backend (a `frontend` package of a bundle, or a single-package
 * `plugin`). Frontends load it as a Module Federation remote by package name.
 * Never sent for backend-only or common packages.
 */
export const PLUGIN_INSTALLED = createSignal({
  plugin: corePluginMetadata,
  id: "plugin.installed",
  scope: "plugin",
  payloadSchema: z.object({
    /** npm package name of the frontend remote (resolves `/assets/plugins/<name>/`). */
    packageName: z.string(),
    /**
     * The installed version. The remote is loaded from that version's own
     * URLs, so a page that had an older version open loads the new code.
     */
    version: z.string(),
  }),
});

/**
 * Broadcast to all frontends when a plugin's FRONTEND remote has been
 * deregistered from the backend. Frontends remove the plugin's extensions and
 * routes; the browser maps the package name back to the frontend plugin id it
 * registered when it loaded the remote.
 */
export const PLUGIN_DEREGISTERED = createSignal({
  plugin: corePluginMetadata,
  id: "plugin.deregistered",
  scope: "plugin",
  payloadSchema: z.object({
    /** npm package name of the frontend remote that was removed. */
    packageName: z.string(),
  }),
});
