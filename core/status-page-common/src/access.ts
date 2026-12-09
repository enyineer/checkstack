import { access, accessPair, resourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids for the status page plugin's resources.
 * Reference these (never a raw `"statuspage.page"` string) at capability call
 * sites so a typo fails typecheck.
 */
export const statusPageResourceTypes = {
  page: resourceType(pluginMetadata, "page"),
};

/**
 * Access rules for the Status Pages plugin.
 *
 * Two distinct surfaces with DIFFERENT trust models:
 *
 * - `page.read` / `page.manage` gate the AUTHENTICATED admin builder. Pages are
 *   team-scopable (RLAC): read is team-filtered, manage (create/edit/publish) is
 *   admin or a team with a create-capability grant. NOT public.
 * - `published.read` gates the PUBLIC, anonymous read of a *published* page. It
 *   is default-granted to the anonymous role so visitors can see published
 *   pages; an admin can revoke it from anonymous to switch OFF public status
 *   pages platform-wide without touching the builder. Per-page visibility
 *   (public vs authenticated-only) is enforced in the handler, on top of this.
 */
export const statusPageAccess = {
  page: accessPair(
    "page",
    {
      read: {
        description: "View status page configurations",
        isDefault: true,
      },
      manage: {
        description: "Create, edit, unpublish, and delete status pages",
      },
    },
    { pluginId: pluginMetadata.pluginId, label: "Status page" },
  ),
  /**
   * Publishing is its own rule (a noun, not a verb in the page rule): putting a
   * page on the internet, routing a custom domain to it and reading its
   * subscribers' email addresses are admin decisions, not page editing.
   * Global-only: not team-scoped, so a team owner edits a page but cannot
   * publish it. `manage` here also covers the reversible half of publishing.
   */
  publication: access(
    "publication",
    "manage",
    "Publish status pages, manage custom domains and view subscribers",
    { pluginId: pluginMetadata.pluginId },
  ),
  published: access(
    "published",
    "read",
    "View published status pages (public)",
    {
      pluginId: pluginMetadata.pluginId,
      isDefault: true,
      isPublic: true,
    },
  ),
};

export const statusPageAccessRules = [
  statusPageAccess.page.read,
  statusPageAccess.page.manage,
  statusPageAccess.publication,
  statusPageAccess.published,
];
