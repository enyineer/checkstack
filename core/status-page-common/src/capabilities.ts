import { defineCapabilities } from "@checkstack/common";
import { statusPageAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Status page capabilities: what an admin grants.
 *
 * Status pages are a PLATFORM plugin, so none of these requires a domain
 * capability: the widgets read domain data through the owning plugins, which
 * authorize it themselves.
 *
 * - `viewPublished` (view, public-safe): the anonymous read of a PUBLISHED
 *   page. Revoking it from the Anonymous role switches public pages off.
 * - `view` (view): see the page configurations in the builder list.
 * - `manage` (edit): create, edit, unpublish and delete pages (team-scopable).
 * - `publish` (admin): put a page on the internet, route a custom domain to it
 *   and read its subscribers' email addresses. Admin and global-only: a team
 *   that owns a page edits it, but publishing is an instance-wide exposure
 *   decision.
 */
export const statusPageCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewPublished: {
      title: "View published status pages",
      description:
        "See status pages that have been published, without opening the page editor.",
      level: "view",
      rules: [statusPageAccess.published],
      publicSafe: true,
    },
    view: {
      title: "View status pages",
      description: "See the list of status pages and their drafts.",
      level: "view",
      rules: [statusPageAccess.page.read],
    },
    manage: {
      title: "Manage status pages",
      description:
        "Create, edit, unpublish and delete status pages and choose what they show.",
      level: "edit",
      rules: [statusPageAccess.page.manage],
      requires: ["view"],
    },
    publish: {
      title: "Publish status pages",
      description:
        "Publish a status page to the internet, set up a custom domain and see or remove its email subscribers.",
      level: "admin",
      rules: [statusPageAccess.publication],
      requires: ["manage"],
    },
  },
});
