import {
  createFrontendPlugin,
  createSlotExtension,
  SettingsShellSlot,
} from "@checkstack/frontend-api";
import { definePluginMetadata } from "@checkstack/common";
import { SettingsShell } from "./components/SettingsShell";

/** The settings shell plugin. It owns no settings page and no route. */
export const pluginMetadata = definePluginMetadata({ pluginId: "settings" });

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
    createSlotExtension(SettingsShellSlot, {
      id: "settings.shell",
      component: SettingsShell,
    }),
  ],
});

export { SettingsShell } from "./components/SettingsShell";
export {
  firstSettingsPath,
  groupSettingsPages,
  resolveSettingsLocation,
} from "./settings-route.logic";
