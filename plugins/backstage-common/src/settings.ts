import { defineSettingsPage } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";
import { backstageContract } from "./rpc-contract";

/**
 * Settings > Organization > Backstage links (`/settings/backstage-links`): the
 * link review view. A system manager sees every component claiming their system
 * and can reject a claim (it goes to the persisted ignore list); suggestions
 * are shown but never applied automatically.
 *
 * The section gate is the contract procedure that WRITES (rejecting a link), so
 * only a caller who may change the links sees the page.
 */
export const backstageLinksSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "backstage-links",
  group: "organization",
  label: "Backstage links",
  description:
    "Review the components that link to your systems, and reject a claim.",
  icon: "Link",
  keywords: ["backstage", "links", "annotation", "suggestions", "components"],
  order: 31,
  sections: [
    {
      id: "links",
      label: "Links",
      description:
        "Annotation claims, suggestions and rejected links, scoped to the systems you can read.",
      keywords: ["claim", "suggestion", "reject", "component"],
      gate: { procedure: backstageContract.rejectEntityLink },
      aiTools: ["backstage.listLinkReview", "backstage.rejectEntityLink"],
    },
  ],
});

/**
 * Settings > Organization > Backstage setup (`/settings/backstage-setup`): the
 * admin surface for the import, the team sync and the identity mapping. Each
 * section is gated on the procedure that writes it (rlac), so a team or user
 * admin sees exactly the section they may act on.
 */
export const backstageSetupSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "backstage-setup",
  group: "organization",
  label: "Backstage setup",
  description:
    "Preview the catalog import, sync Backstage owner groups to Checkstack teams, and map Backstage users to accounts.",
  icon: "Settings",
  keywords: ["backstage", "import", "teams", "identity", "directory", "setup"],
  order: 32,
  sections: [
    {
      id: "import-preview",
      label: "Import preview",
      description:
        "See what a catalog sync would create, update and orphan, without writing anything.",
      keywords: ["import", "preview", "dry run", "orphan"],
      gate: { procedure: backstageContract.listImportProviders },
      aiTools: ["backstage.listImportProviders", "backstage.previewImport"],
    },
    {
      id: "team-sync",
      label: "Team sync",
      description:
        "Create one Checkstack team per Backstage owner group and keep its membership in step. A member added by hand is never removed.",
      keywords: ["team", "group", "owner", "membership", "sync"],
      gate: { procedure: backstageContract.applyTeamSync },
      aiTools: ["backstage.previewTeamSync", "backstage.applyTeamSync"],
    },
    {
      id: "identity-matching",
      label: "Identity matching",
      description:
        "Match Backstage users to Checkstack accounts by a directory key. An ambiguous key never links; the admin confirms the matches in bulk.",
      keywords: ["identity", "directory", "ldap", "link", "account"],
      gate: { procedure: backstageContract.confirmIdentityMapping },
      aiTools: [
        "backstage.previewIdentityMapping",
        "backstage.confirmIdentityMapping",
      ],
    },
  ],
});
