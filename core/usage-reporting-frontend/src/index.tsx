import {
  createFrontendPlugin,
  createSlotExtension,
  ShellHeadlessSlot,
} from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
import {
  pluginMetadata,
  usageReportingAccess,
  usageReportingRoutes,
  usageReportingSettingsPage,
} from "@checkstack/usage-reporting-common";
import { BarChart3 } from "lucide-react";
import { AboutUsageReporting } from "./components/AboutUsageReporting";
import { ClientErrorRecorder } from "./components/ClientErrorRecorder";
import { ConsentGate } from "./components/ConsentGate";
import { UiEventsRecorder } from "./components/UiEventsRecorder";

export const usageReportingPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      // Settings > Platform > Usage reporting. Global-only (no team grant):
      // the route requires the manage rule itself.
      route: usageReportingRoutes.routes.settings,
      accessRule: usageReportingAccess.settings,
      load: () =>
        import("./pages/UsageReportingPage").then((m) => ({
          default: m.UsageReportingPage,
        })),
      nav: { icon: BarChart3 },
    },
  ],
  settings: {
    pages: [
      { descriptor: usageReportingSettingsPage, sectionLayout: "stack" },
    ],
  },
  extensions: [
    // The consent step for a platform admin who has not decided yet.
    {
      id: "usage-reporting.shell.consent",
      slot: ShellHeadlessSlot,
      component: ConsentGate,
    },
    // Page-view counters (usage level and up). Inert otherwise.
    {
      id: "usage-reporting.shell.ui-events",
      slot: ShellHeadlessSlot,
      component: UiEventsRecorder,
    },
    // Error fingerprints (errors level). Inert otherwise.
    {
      id: "usage-reporting.shell.client-errors",
      slot: ShellHeadlessSlot,
      component: ClientErrorRecorder,
    },
    // "Usage reporting: <level>" on the About page.
    createSlotExtension(AboutSectionsSlot, {
      id: "usage-reporting.about.status",
      metadata: { priority: 90 },
      component: AboutUsageReporting,
    }),
  ],
});

export default usageReportingPlugin;
