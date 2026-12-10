import {
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
import {
  pluginMetadata,
  usageReportingSettingsPage,
} from "@checkstack/usage-reporting-common";
import { AboutUsageReporting } from "./components/AboutUsageReporting";
import { ClientErrorRecorder } from "./components/ClientErrorRecorder";
import { ConsentGate } from "./components/ConsentGate";
import { UiEventsRecorder } from "./components/UiEventsRecorder";

const ext = extensionScope(pluginMetadata);


export const usageReportingPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        // Settings > Platform > Usage reporting. Global-only (no team grant):
        // every section needs the manage rule itself.
        descriptor: usageReportingSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/UsageReportingPage").then((m) => ({
            default: m.UsageReportingPage,
          })),
      },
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
