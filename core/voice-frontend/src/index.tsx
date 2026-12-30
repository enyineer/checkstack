import { createFrontendPlugin } from "@checkstack/frontend-api";
import { pluginMetadata, voiceSettingsPage } from "@checkstack/voice-common";
import { builtInFlowNodeEditors } from "./flow-editor/builtin-editors";
import { phoneProviderEvidence } from "./problem-evidence";
import { voiceStoryLinkResolver } from "./story-links";

/**
 * Frontend plugin for the voice platform.
 *
 * Settings > Organization > Voice calls (`/settings/voice`): the call flows
 * list and the phone provider. The call builder is its own full page below it
 * (`/builder/new`, `/builder/:flowId`); each is gated on the procedure that
 * saves it, so a team manager (a team grant, no global rule) reaches the
 * builder for the flows their team owns.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  // The editors of the voice plugin's own node types, contributed to the same
  // slot a plugin's editors go to.
  extensions: [
    ...builtInFlowNodeEditors,
    phoneProviderEvidence,
    voiceStoryLinkResolver,
  ],
  settings: {
    pages: [
      {
        descriptor: voiceSettingsPage,
        sectionLayout: "tabs",
        load: () =>
          import("./pages/VoiceSettingsPage").then((m) => ({
            default: m.VoiceSettingsPage,
          })),
        subRouteLoads: {
          "/builder/new": () =>
            import("./pages/CallBuilderPage").then((m) => ({
              default: m.CallBuilderPage,
            })),
          "/builder/:flowId": () =>
            import("./pages/CallBuilderPage").then((m) => ({
              default: m.CallBuilderPage,
            })),
        },
      },
    ],
  },
});

export * from "./api";
