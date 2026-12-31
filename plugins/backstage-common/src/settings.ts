import { defineSettingsPage } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";
import { backstageContract } from "./rpc-contract";

/**
 * Settings > Organization > Backstage (`/settings/backstage`), two tabs:
 *
 *  - Setup: the import preview, the team sync and the identity mapping. Each
 *    card is gated on the procedure that writes it, so a team or user admin
 *    sees exactly what they may act on, and the tab opens for any of them.
 *  - Links: the link review. A system manager sees every component claiming
 *    their system and can reject a claim (it goes to the persisted ignore
 *    list); suggestions are shown but never applied automatically.
 */
export const backstageSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "backstage",
  group: "organization",
  label: "Backstage",
  description:
    "Import from Backstage, sync its teams and people, and review the links to your systems.",
  icon: "Link",
  routes: { page: "settings", section: "settingsSection" },
  keywords: ["backstage", "components", "annotation", "directory"],
  order: 31,
  sections: [
    {
      id: "setup",
      label: "Setup",
      description:
        "Preview the catalog import, sync Backstage groups to teams, and match Backstage users to accounts.",
      keywords: [
        "import",
        "import preview",
        "dry run",
        "teams",
        "team sync",
        "group",
        "owner",
        "membership",
        "identity",
        "identity matching",
        "directory",
        "ldap",
        "account",
      ],
      gate: {
        any: [
          { procedure: backstageContract.listImportProviders },
          { procedure: backstageContract.applyTeamSync },
          { procedure: backstageContract.confirmIdentityMapping },
        ],
      },
      route: { key: "backstageSetup", legacy: ["/settings/backstage-setup"] },
      aiTools: [
        "backstage.listImportProviders",
        "backstage.previewImport",
        "backstage.previewTeamSync",
        "backstage.applyTeamSync",
        "backstage.previewIdentityMapping",
        "backstage.confirmIdentityMapping",
      ],
    },
    {
      id: "links",
      label: "Links",
      description:
        "Annotation claims, suggestions and rejected links, for the systems you can read.",
      keywords: ["claim", "suggestion", "reject", "component", "annotation"],
      gate: { procedure: backstageContract.rejectEntityLink },
      route: {
        key: "backstageLinks",
        legacy: [
          "/settings/backstage-links",
          "/settings/backstage-links/:section",
        ],
      },
      aiTools: ["backstage.listLinkReview", "backstage.rejectEntityLink"],
      order: 1,
    },
  ],
});
