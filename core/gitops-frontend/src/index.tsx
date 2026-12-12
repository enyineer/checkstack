import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  gitopsKindRegistrySection,
  gitopsLegacyRedirects,
  gitopsSettingsPage,
} from "@checkstack/gitops-common";
import { gitopsTourContribution } from "@checkstack/gitops-common";
import { gitopsSyncFailingEvidence } from "./problem-evidence";

const loadGitOpsPage = () =>
  import("./pages/GitOpsPage").then((m) => ({ default: m.GitOpsPage }));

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
      },
    ],
    sections: [
      {
        // Settings > Developer tools > Kind registry (a section of the api-docs
        // plugin's page that owns its own route).
        contribution: gitopsKindRegistrySection,
        load: () =>
          import("./pages/KindRegistryPage").then((m) => ({
            default: m.KindRegistryPage,
          })),
      },
    ],
  },
  tour: { contribution: gitopsTourContribution },
  extensions: [gitopsSyncFailingEvidence],
});

// Public API for other frontend plugins
export { useProvenanceLock } from "./hooks/useProvenanceLock";
export { useProvenanceLocks } from "./hooks/useProvenanceLocks";
export type { ProvenanceLock } from "./hooks/useProvenanceLocks";
export { GitOpsLockBanner } from "./components/GitOpsLockBanner";
export { GitOpsSourceBadge } from "./components/GitOpsSourceBadge";
