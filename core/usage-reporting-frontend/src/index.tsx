import {
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
import {
  pluginMetadata,
  usageReportingContract,
  usageReportingLegacyRedirects,
  usageReportingSettingsSection,
} from "@checkstack/usage-reporting-common";
import { AboutUsageReporting } from "./components/AboutUsageReporting";
import { ClientErrorRecorder } from "./components/ClientErrorRecorder";
import { ConsentGate } from "./components/ConsentGate";
import { UiEventsRecorder } from "./components/UiEventsRecorder";

const ext = extensionScope({ plugin: pluginMetadata });


export const usageReportingPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  redirects: [...usageReportingLegacyRedirects],
  settings: {
    sections: [
      {
        // The Usage reports tab of Settings > About this installation.
        // Global-only (no team grant): it needs the manage rule itself.
        contribution: usageReportingSettingsSection,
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
      // Inert without the status; the preview is shown inside the prompt.
      reads: [usageReportingContract.getStatus],
      optionalReads: [usageReportingContract.previewReport],
    }),
    // Page-view counters (usage level and up). Inert otherwise.
    ext.headless({
      id: "shell.ui-events",
      component: UiEventsRecorder,
      reads: [usageReportingContract.getStatus],
    }),
    // Error fingerprints (errors level). Inert otherwise.
    ext.headless({
      id: "shell.client-errors",
      component: ClientErrorRecorder,
      reads: [usageReportingContract.getStatus],
    }),
    // "Usage reporting: <level>" on the About page.
    ext.slot(AboutSectionsSlot, {
      id: "about.status",
      metadata: { order: 90 },
      component: AboutUsageReporting,
      reads: [usageReportingContract.getStatus],
    }),
  ],
});

export default usageReportingPlugin;
