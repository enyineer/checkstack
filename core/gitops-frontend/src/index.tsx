import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  pluginMetadata,
  gitopsKindRegistrySection,
  gitopsLegacyRedirects,
  gitopsSettingsPage,
} from "@checkstack/gitops-common";
import { gitopsTourContribution } from "@checkstack/gitops-common";
import { gitopsSyncFailingEvidence } from "./problem-evidence";
import { gitopsStoryLinkResolver } from "./story-links";

const ext = extensionScope({ plugin: pluginMetadata });

const loadGitOpsPage = () =>
  import("./pages/GitOpsPage").then((m) => ({ default: m.GitOpsPage }));
const loadProviderEditor = () =>
  import("./pages/ProviderEditorPage").then((m) => ({ default: m.ProviderEditorPage }));

export const gitopsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  // `/gitops/<tab>` -> the matching section; the old Secrets tab -> Settings >
  // Secrets filtered to GitOps usage.
  redirects: [...gitopsLegacyRedirects],
  settings: {
    pages: [
      {
        descriptor: gitopsSettingsPage,
        sectionLayout: "tabs",
        load: loadGitOpsPage,
        // Add and edit a provider on a full page (gated on create / update).
        subRouteLoads: {
          "/provider/new": loadProviderEditor,
          "/provider/:providerId": loadProviderEditor,
        },
      },
    ],
    sections: [
      {
        // Settings > Developer tools > GitOps file reference (a section of the api-docs
        // plugin's page that owns its own route).
        contribution: gitopsKindRegistrySection,
        load: () =>
          import("./pages/KindRegistryPage").then((m) => ({
            default: m.KindRegistryPage,
          })),
      },
    ],
  },
  extensions: [
    defineTourChapters({ scope: ext, contribution: gitopsTourContribution }),
    gitopsSyncFailingEvidence,
    gitopsStoryLinkResolver,
  ],
});

// Public API for other frontend plugins
export { GIT_MANAGED_LABEL, GIT_MANAGED_REASON } from "@checkstack/gitops-common";
export { useProvenanceLock } from "./hooks/useProvenanceLock";
export { useProvenanceLocks } from "./hooks/useProvenanceLocks";
export type { ProvenanceLock } from "./hooks/useProvenanceLocks";
export { GitOpsLockBanner } from "./components/GitOpsLockBanner";
export { GitOpsSourceBadge } from "./components/GitOpsSourceBadge";
