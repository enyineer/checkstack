import type { UpgradeNotice } from "@checkstack/updates-backend-api";
import { pluginManagerRoutes } from "@checkstack/pluginmanager-common";
import { resolveRoute } from "@checkstack/common";

/** Whether one of the plugins left out at start needs another version of itself. */
export function hasPluginThatNeedsUpdate({
  skipped,
}: {
  skipped: readonly { code?: string | undefined }[];
}): boolean {
  return skipped.some(({ code }) => code !== "CSP112");
}

/**
 * Plugins somebody installed for an older release. They are skipped at start
 * with their data untouched, and only a person can pick the version to install.
 */
export function incompatiblePluginsNotice({
  hasIncompatiblePlugins,
}: {
  /** The same on every pod: it compares the shared plugin table with this image. */
  hasIncompatiblePlugins: () => boolean;
}): UpgradeNotice {
  return {
    id: "installed-plugins-incompatible",
    since: "1.0.0",
    kind: "action",
    label: "A plugin you installed does not work with this release",
    body: "It was not loaded, and its data is kept. Install a version of the plugin that was built for this release. The plugin events name each plugin and the reason.",
    link: { label: "Plugin events", href: resolveRoute(pluginManagerRoutes.routes.events) },
    applies: async () => hasIncompatiblePlugins(),
  };
}
