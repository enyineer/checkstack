import {
  createFrontendPlugin,
  extensionScope,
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

const ext = extensionScope(pluginMetadata);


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
    ext.headless({
      id: "shell.consent",
      component: ConsentGate,
    }),
    // Page-view counters (usage level and up). Inert otherwise.
    ext.headless({
      id: "shell.ui-events",
      component: UiEventsRecorder,
    }),
    // Error fingerprints (errors level). Inert otherwise.
    ext.headless({
      id: "shell.client-errors",
      component: ClientErrorRecorder,
    }),
    // "Usage reporting: <level>" on the About page.
    ext.slot(AboutSectionsSlot, {
      id: "about.status",
      metadata: { priority: 90 },
      component: AboutUsageReporting,
    }),
  ],
});

export default usageReportingPlugin;
