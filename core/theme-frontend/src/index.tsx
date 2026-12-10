import {
  createFrontendPlugin,
  createSlotExtension,
  ShellHeadlessSlot,
  TopBarActionsSlot,
} from "@checkstack/frontend-api";
import {
  appearanceSettingsPage,
  pluginMetadata,
  themeRoutes,
} from "@checkstack/theme-common";
import { ThemeSynchronizer } from "./components/ThemeSynchronizer";
import { NavbarThemeToggle } from "./components/NavbarThemeToggle";
import { NavbarPerformanceToggle } from "./components/NavbarPerformanceToggle";
import { UiPreferencesSynchronizer } from "./components/UiPreferencesSynchronizer";

export {
  useUiPreferences,
  type UseUiPreferencesResult,
} from "./hooks/useUiPreferences";

export const themePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: themeRoutes.routes.appearance,
      load: () =>
        import("./components/AppearancePage").then((m) => ({
          default: m.AppearancePage,
        })),
    },
    {
      // `/settings/appearance/<section>` scrolls to the section.
      route: themeRoutes.routes.appearanceSection,
      load: () =>
        import("./components/AppearancePage").then((m) => ({
          default: m.AppearancePage,
        })),
    },
  ],
  settings: {
    pages: [{ descriptor: appearanceSettingsPage, sectionLayout: "stack" }],
  },
  extensions: [
    // Theme synchronizer - headless component that syncs theme from backend on load
    {
      id: "theme.shell.synchronizer",
      slot: ShellHeadlessSlot,
      component: ThemeSynchronizer,
    },
    // UI preferences synchronizer - headless; applies the signed-in user's
    // server-stored density / reduce motion (one-time import of the old
    // localStorage values on first load)
    {
      id: "theme.shell.ui-preferences.synchronizer",
      slot: ShellHeadlessSlot,
      component: UiPreferencesSynchronizer,
    },
    // Signed-out visitors have no account menu or settings page, so they keep
    // a compact theme / reduce-motion control in the top bar. Both render
    // nothing for signed-in users.
    createSlotExtension(TopBarActionsSlot, {
      id: "theme.topbar.toggle",
      metadata: { position: "account", priority: -20 },
      component: NavbarThemeToggle,
    }),
    createSlotExtension(TopBarActionsSlot, {
      id: "theme.topbar.performance.toggle",
      metadata: { position: "account", priority: -10 },
      component: NavbarPerformanceToggle,
    }),
  ],
});
