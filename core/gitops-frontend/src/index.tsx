import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  gitopsRoutes,
  pluginMetadata,
  gitopsAccess,
  gitopsKindRegistrySection,
  gitopsLegacyRedirects,
  gitopsSettingsPage,
} from "@checkstack/gitops-common";
import { GitBranch } from "lucide-react";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { gitopsTourContribution } from "@checkstack/gitops-common";

const loadGitOpsPage = () =>
  import("./pages/GitOpsPage").then((m) => ({ default: m.GitOpsPage }));

export const gitopsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  apis: [],
  routes: [
    {
      route: gitopsRoutes.routes.home,
      load: loadGitOpsPage,
      accessRule: gitopsAccess.provider.operate,
      nav: {
        icon: GitBranch,
      },
    },
    {
      route: gitopsRoutes.routes.section,
      load: loadGitOpsPage,
      accessRule: gitopsAccess.provider.operate,
    },
    {
      // Settings > Developer tools > Kind registry (a section of the api-docs
      // plugin's page that owns its own route).
      route: gitopsRoutes.routes.kinds,
      load: () =>
        import("./pages/KindRegistryPage").then((m) => ({
          default: m.KindRegistryPage,
        })),
      accessRule: gitopsAccess.kinds.read,
    },
  ],
  // `/gitops/<tab>` -> the matching section; the old Secrets tab -> Settings >
  // Secrets filtered to GitOps usage.
  redirects: [...gitopsLegacyRedirects],
  settings: {
    pages: [{ descriptor: gitopsSettingsPage, sectionLayout: "tabs" }],
    sections: [{ contribution: gitopsKindRegistrySection }],
  },
  extensions: [
    tourChaptersExtension({ id: "gitops.tour", contribution: gitopsTourContribution }),
  ],
});

// Public API for other frontend plugins
export { useProvenanceLock } from "./hooks/useProvenanceLock";
export { useProvenanceLocks } from "./hooks/useProvenanceLocks";
export type { ProvenanceLock } from "./hooks/useProvenanceLocks";
export { GitOpsLockBanner } from "./components/GitOpsLockBanner";
export { GitOpsSourceBadge } from "./components/GitOpsSourceBadge";
