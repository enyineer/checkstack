import {
  createFrontendPlugin,
  ShellHeadlessSlot,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/tips-common";
import { TipsSynchronizer } from "./components/TipsSynchronizer";
import { HelpMenuItems } from "./components/HelpMenuItems";

export { Tip } from "./components/Tip";
export type { TipProps } from "./components/Tip";
export { TipBanner } from "./components/TipBanner";
export type { TipBannerProps } from "./components/TipBanner";
export { useTipState } from "./hooks/useTipState";
export type {
  UseTipStateOptions,
  UseTipStateResult,
} from "./hooks/useTipState";
export { useResetAllTips } from "./hooks/useResetAllTips";
export type { UseResetAllTipsResult } from "./hooks/useResetAllTips";

export const tipsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [],
  extensions: [
    {
      id: "tips.shell.synchronizer",
      slot: ShellHeadlessSlot,
      component: TipsSynchronizer,
    },
    {
      // Account menu order (fixed priorities, independent of plugin load
      // order): Profile 10, Notification preferences 20, Appearance 30,
      // Help 40, About 50, Sign out 100.
      id: "tips.user-menu.help",
      slot: UserMenuItemsSlot,
      metadata: { priority: 40 },
      component: HelpMenuItems,
    },
  ],
});
