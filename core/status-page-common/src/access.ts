import { defineAccessRule, defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Status pages: a team-scopable resource.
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
export const statusPageResource = defineResource({
  plugin: pluginMetadata,
  id: "page",
  label: "Status page",
  labelPlural: "Status pages",
  levels: {
    read: { description: "View status page configurations" },
    manage: { description: "Create, edit, unpublish, and delete status pages" },
  },
});

/**
 * Publishing is its own rule (a noun, not a verb in the page rule): putting a
 * page on the internet, routing a custom domain to it and reading its
 * subscribers' email addresses are admin decisions, not page editing.
 * Global-only: not team-scoped, so a team owner edits a page but cannot
 * publish it. `manage` here also covers the reversible half of publishing.
 */
export const statusPagePublicationRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "publication", label: "Status page publication", labelPlural: "Status page publications",
  level: "manage",
  description: "Publish status pages, manage custom domains and view subscribers",
});

export const statusPagePublishedRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "published", label: "Published status page", labelPlural: "Published status pages",
  level: "read",
  description: "View published status pages (public)",
  isPublic: true,
});

/** Rules by name, for `proc({ access: [...] })`. */
export const statusPageAccess = {
  page: statusPageResource.rules,
  publication: statusPagePublicationRule,
  published: statusPagePublishedRule,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const statusPageResourceTypes = {
  page: statusPageResource.type,
};
