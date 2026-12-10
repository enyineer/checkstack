import {
  createFrontendPlugin,
  createSlotExtension,
  HomeTopSlot,
  ShellHeadlessSlot,
  ShellRightPanelSlot,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import {
  TOUR_CHAPTER_PARAM,
  pluginMetadata,
  tipsAppearanceSection,
  tipsTourContribution,
  tourChaptersExtension,
} from "@checkstack/tips-common";
import { TipsSynchronizer } from "./components/TipsSynchronizer";
import { HelpMenuItems } from "./components/HelpMenuItems";
import { TourController } from "./tour/TourController";
import { TourWelcomeCard } from "./tour/TourWelcomeCard";
import { guardTour } from "./tour/TourErrorBoundary";

const GuardedTourController = guardTour<unknown>({ Component: TourController, label: "controller" });
const GuardedTourWelcomeCard = guardTour<undefined>({ Component: TourWelcomeCard, label: "welcome card" });

export { Tip } from "./components/Tip";
export type { TipProps } from "./components/Tip";
export { TipBanner } from "./components/TipBanner";
export type { TipBannerProps } from "./components/TipBanner";
export { useTipState } from "./hooks/useTipState";
export type {
  UseTipStateOptions,
  UseTipStateResult,
} from "./hooks/useTipState";
export { tourAnchor } from "./tour/anchor";
export { useOpenTour } from "./tour/useOpenTour";
export type { TipGate } from "./components/TipGateResolver";
export { useResetAllTips } from "./hooks/useResetAllTips";
export type { UseResetAllTipsResult } from "./hooks/useResetAllTips";

export const tipsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [],
  settings: {
    sections: [
      {
        contribution: tipsAppearanceSection,
        load: () =>
          import("./components/TipsSettingsSection").then((m) => ({
            default: m.TipsSettingsSection,
          })),
      },
    ],
  },
  extensions: [
    // The platform-owned "First steps" chapter; feature plugins add its steps.
    tourChaptersExtension({
      id: "tips.tour",
      contribution: tipsTourContribution,
    }),
    {
      id: "tips.shell.synchronizer",
      slot: ShellHeadlessSlot,
      component: TipsSynchronizer,
    },
    {
      // Access probes for every chapter gate + the "new for you" prompt.
      id: "tips.shell.tour",
      slot: ShellHeadlessSlot,
      component: GuardedTourController,
    },
    createSlotExtension(HomeTopSlot, {
      id: "tips.home.tour-welcome",
      component: GuardedTourWelcomeCard,
    }),
    // Opened from the Help menu, the Home card, the prompt or a link
    // (`?panel=tour&chapter=<id>`), so it has no top bar toggle.
    createSlotExtension(ShellRightPanelSlot, {
      id: "tips.shell.tour-panel",
      metadata: {
        id: "tour",
        label: "Tour",
        hideToggle: true,
        keepParams: [TOUR_CHAPTER_PARAM],
      },
      load: () =>
        import("./tour/TourPanel").then((m) => ({
          default: guardTour({ Component: m.TourPanel, label: "panel" }),
        })),
    }),
    {
      // Account menu order (fixed priorities, independent of plugin load
      // order): Settings 10, Help 40, About 50, Sign out 100.
      id: "tips.user-menu.help",
      slot: UserMenuItemsSlot,
      metadata: { priority: 40 },
      component: HelpMenuItems,
    },
  ],
});
