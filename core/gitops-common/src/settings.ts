import { defineSettingsPage, defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { gitopsAccess } from "./access";
import { gitopsContract } from "./rpc-contract";

/**
 * Settings > Organization > GitOps (`/settings/gitops`): Git providers and
 * sync status. GitOps secrets live on Settings > Secrets (filter "Used by
 * GitOps providers").
 */
export const gitopsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "gitops",
  group: "organization",
  label: "GitOps",
  description:
    "Keep systems, health checks and more in Git and sync them into Checkstack.",
  icon: "GitBranch",
  routes: { page: "home", section: "section", legacy: ["/gitops"] },
  keywords: ["git", "repository", "infrastructure as code", "sync"],
  order: 5,
  sections: [
    {
      id: "providers",
      label: "Providers",
      description: "Git repositories Checkstack syncs from, and their sync state.",
      keywords: ["github", "gitlab", "repository", "branch", "sync now"],
      gate: { procedure: gitopsContract.triggerSync },
      aiTools: [
        "gitops.listProviders",
        "gitops.createProvider",
        "gitops.updateProvider",
        "gitops.deleteProvider",
        "gitops.triggerSync",
      ],
    },
    {
      id: "status",
      label: "Sync status",
      description:
        "Which objects are managed by GitOps and orphans waiting for a decision.",
      keywords: ["provenance", "orphans", "managed by git"],
      gate: { anyRule: [gitopsAccess.provider.manage] },
      aiTools: [
        "gitops.listProvenance",
        "gitops.getProvenance",
        "gitops.confirmOrphanDeletion",
        "gitops.dismissOrphan",
      ],
      order: 1,
    },
  ],
  // A provider is added and edited on its own full page (under GitOps in the
  // breadcrumbs). `provider`, not `providers`: sections and sub-routes share
  // one namespace.
  subRoutes: [
    {
      path: "/provider/new",
      label: "New provider",
      key: "providerCreate",
      gate: { procedure: gitopsContract.createProvider },
    },
    {
      path: "/provider/:providerId",
      label: "Provider",
      key: "providerEdit",
      gate: { procedure: gitopsContract.updateProvider },
    },
  ],
});

/**
 * Settings > Personal > Developer tools > Kind registry, contributed to the
 * api-docs plugin's `developer` page. Owns its route
 * (`gitopsRoutes.routes.kinds`); its body is the frontend's section `load`.
 */
export const gitopsKindRegistrySection = defineSettingsSection({
  pageId: "developer",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "kind-registry",
    label: "Kind registry",
    description:
      "Every kind GitOps understands: what it is, a full example, every field, and a validator for your YAML.",
    keywords: ["kinds", "schema", "yaml", "apiVersion"],
    gate: { anyRule: [gitopsAccess.kinds.read] },
    route: {
      key: "kinds",
      legacy: ["/gitops/kinds", "/settings/kind-registry"],
    },
    aiTools: [
      "gitops.listKinds",
      "gitops.getKind",
      "gitops.getKindVariant",
      "gitops.validateManifest",
    ],
    order: 1,
  },
});
