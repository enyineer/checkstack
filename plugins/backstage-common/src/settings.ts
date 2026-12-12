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
        "Annotation claims, suggestions and ignored links, scoped to the systems you can read.",
      keywords: ["claim", "suggestion", "ignore", "reject", "component"],
      gate: { procedure: backstageContract.rejectEntityLink },
      aiTools: ["backstage.listLinkReview", "backstage.rejectEntityLink"],
    },
  ],
});
