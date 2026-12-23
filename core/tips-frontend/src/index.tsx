import {
  createFrontendPlugin,
  extensionScope,
  HomeSectionSlot,
  ShellRightPanelSlot,
  UserMenuItemsSlot,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import { authContract } from "@checkstack/auth-common";
import {
  TOUR_CHAPTER_PARAM,
  pluginMetadata,
  tipsContract,
  tipsAppearanceSection,
  tipsTourContribution,
} from "@checkstack/tips-common";
import { TipsSynchronizer } from "./components/TipsSynchronizer";
import { HelpMenuItems } from "./components/HelpMenuItems";
import { TourController } from "./tour/TourController";
import { TourWelcomeCard } from "./tour/TourWelcomeCard";
import { guardTour } from "./tour/TourErrorBoundary";
import { HomeGetStartedSection } from "./home/HomeGetStartedSection";

const ext = extensionScope({ plugin: pluginMetadata });

const GuardedTourController = guardTour<unknown>({ Component: TourController, label: "controller" });
const GuardedTourWelcomeCard = guardTour<HomeSectionContext>({ Component: TourWelcomeCard, label: "welcome card" });

export { Tip } from "./components/Tip";
export type { TipProps } from "./components/Tip";
export { TipBanner, tipReads } from "./components/TipBanner";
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
    defineTourChapters({ scope: ext, contribution: tipsTourContribution }),
    // The platform-owned "First steps" chapter; feature plugins add its steps.
    ext.headless({
      id: "shell.synchronizer",
      reads: [tipsContract.listDismissed],
      component: TipsSynchronizer,
    }),
    ext.headless({
      // Access probes for every chapter gate + the "new for you" prompt.
      id: "shell.tour",
      // What `useTourModel` reads: progress, dismissals and the caller's team
      // reach for the access fingerprint (all signed-in-only).
      reads: [
        tipsContract.getMyTour,
        tipsContract.listDismissed,
        authContract.getMyTeams,
        authContract.myAccessibleTypes,
      ],
      component: GuardedTourController,
    }),
    // The welcome card is a lower-band Home section: it folds to one line
    // while Home is red and can be hidden from Customize home.
    ext.slot(HomeSectionSlot, {
      id: "home.tour-welcome",
      reads: [
        tipsContract.getMyTour,
        tipsContract.listDismissed,
        authContract.getMyTeams,
        authContract.myAccessibleTypes,
      ],
      metadata: {
        id: "welcome-tour",
        order: 510,
        band: "lower",
        title: "Welcome tour",
      },
      component: GuardedTourWelcomeCard,
    }),
    // Home's "Get started" checklist (lower band): the First steps chapter,
    // filtered to what this person can do. Personal (signed-in only), so a
    // guest gets no section.
    ext.slot(HomeSectionSlot, {
      id: "home.get-started",
      reads: [
        tipsContract.getMyTour,
        tipsContract.listDismissed,
        authContract.getMyTeams,
        authContract.myAccessibleTypes,
      ],
      component: guardTour<HomeSectionContext>({
        Component: HomeGetStartedSection,
        label: "get started",
      }),
      metadata: {
        id: "get-started",
        band: "lower",
        title: "Get started",
        hideable: true,
        order: 10,
      },
    }),
    // Opened from the Help menu, the Home card, the prompt or a link
    // (`?panel=tour&chapter=<id>`), so it has no top bar toggle.
    ext.slot(ShellRightPanelSlot, {
      id: "shell.tour-panel",
      reads: [
        tipsContract.getMyTour,
        tipsContract.listDismissed,
        authContract.getMyTeams,
        authContract.myAccessibleTypes,
      ],
      metadata: {
        id: "tour",
        label: "Tour",
        hideToggle: true,
        keepParams: [TOUR_CHAPTER_PARAM],
        // On a phone or tablet the tour must not cover the page it talks
        // about: a non-modal card at the bottom edge, foldable to one row.
        mobilePresentation: "bottom-dock",
      },
      load: () =>
        import("./tour/TourPanel").then((m) => ({
          default: guardTour({ Component: m.TourPanel, label: "panel" }),
        })),
    }),
    ext.slot(UserMenuItemsSlot, {
      // Account menu order (fixed priorities, independent of plugin load
      // order): Settings 10, Help 40, About 50, Sign out 100.
      id: "user-menu.help",
      // The Help menu shows for guests too; only its tour entries need these.
      optionalReads: [
        tipsContract.getMyTour,
        tipsContract.listDismissed,
        authContract.getMyTeams,
        authContract.myAccessibleTypes,
      ],
      metadata: { order: 40 },
      component: HelpMenuItems,
    }),
  ],
});
