import {
  createFrontendPlugin,
  extensionScope,
  SettingsShellSlot,
} from "@checkstack/frontend-api";
import { definePluginMetadata } from "@checkstack/common";
import { commandContract } from "@checkstack/command-common";
import { SettingsShell } from "./components/SettingsShell";

/** The settings shell plugin. It owns no settings page and no route. */
export const pluginMetadata = definePluginMetadata({ pluginId: "settings" });

const ext = extensionScope(pluginMetadata);

/**
 * Settings shell (Porcelain): wraps every page under `/settings` with
 * "Search settings", the Personal / Organization / Platform section nav and
 * the page gate derived from each page's settings descriptor. Pages register
 * their descriptors through `FrontendPlugin.settings`; see
 * `docs/.../developer-guide/frontend/settings.md`.
 */
export const settingsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(SettingsShellSlot, {
      id: "shell",
      component: SettingsShell,
      // Runtime search keywords only widen the settings search.
      optionalReads: [commandContract.getSettingsKeywords],
    }),
  ],
});

export { SettingsShell } from "./components/SettingsShell";
export {
  firstSettingsPath,
  groupSettingsPages,
  resolveSettingsLocation,
} from "./settings-route.logic";

