import {
  createFrontendPlugin,
  extensionScope,
  TopBarActionsSlot,
} from "@checkstack/frontend-api";
import {
  appearanceSettingsPage,
  pluginMetadata,
  themeContract,
} from "@checkstack/theme-common";
import { ThemeSynchronizer } from "./components/ThemeSynchronizer";
import { NavbarThemeToggle } from "./components/NavbarThemeToggle";
import { NavbarPerformanceToggle } from "./components/NavbarPerformanceToggle";
import { UiPreferencesSynchronizer } from "./components/UiPreferencesSynchronizer";

const ext = extensionScope({ plugin: pluginMetadata });

export {
  useUiPreferences,
  type UseUiPreferencesResult,
} from "./hooks/useUiPreferences";


export const themePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: appearanceSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./components/AppearancePage").then((m) => ({
            default: m.AppearancePage,
          })),
      },
    ],
  },
  extensions: [
    // Theme synchronizer - headless component that syncs theme from backend on load
    ext.headless({
      id: "shell.synchronizer",
      component: ThemeSynchronizer,
      // Signed-out visitors keep the locally stored theme.
      optionalReads: [themeContract.getTheme],
    }),
    // UI preferences synchronizer - headless; applies the signed-in user's
    // server-stored density / reduce motion (one-time import of the old
    // localStorage values on first load)
    ext.headless({
      id: "shell.ui-preferences.synchronizer",
      component: UiPreferencesSynchronizer,
      optionalReads: [themeContract.getUiPreferences],
    }),
    // Signed-out visitors have no account menu or settings page, so they keep
    // a compact theme / reduce-motion control in the top bar. Both render
    // nothing for signed-in users.
    ext.slot(TopBarActionsSlot, {
      id: "topbar.toggle",
      metadata: { position: "account", order: -20 },
      component: NavbarThemeToggle,
    }),
    ext.slot(TopBarActionsSlot, {
      id: "topbar.performance.toggle",
      metadata: { position: "account", order: -10 },
      component: NavbarPerformanceToggle,
    }),
  ],
});
