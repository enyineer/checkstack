import {
  createFrontendPlugin,
  extensionScope,
  SettingsShellSlot,
  SidebarModeSlot,
} from "@checkstack/frontend-api";
import { IA_SETTINGS, definePluginMetadata } from "@checkstack/common";
import { commandContract } from "@checkstack/command-common";
import { SettingsShell } from "./components/SettingsShell";
import { SettingsSidebar } from "./components/SettingsSidebar";

/** The settings shell plugin. It owns no settings page and no route. */
export const pluginMetadata = definePluginMetadata({ pluginId: "settings", title: "Settings" });

const ext = extensionScope(pluginMetadata);

/**
 * Settings shell (Porcelain): wraps every page under `/settings` with the
 * page gate derived from each page's settings descriptor, and (as a sidebar
 * mode) replaces the app sidebar with "Back to app", "Search settings" and
 * the Personal / Organization / Platform page list. Pages register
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
    // Settings mode: under /settings this REPLACES the app sidebar's list
    // (Back to app + the settings page list). The shell never imports us.
    ext.slot(SidebarModeSlot, {
      id: "sidebar",
      component: SettingsSidebar,
      metadata: { pathPrefix: IA_SETTINGS.landing, label: IA_SETTINGS.label },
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

