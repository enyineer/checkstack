import { createHook } from "@checkstack/backend-api";

/**
 * Status-page hooks for cross-plugin audit. Publishing a page is a deliberate
 * PUBLIC-EXPOSURE action; an audit-log plugin can subscribe to record exactly
 * which resources a page exposed, when, and by whom.
 */
export const statusPageHooks = {
  published: createHook<{
    pageId: string;
    slug: string;
    /** Qualified `type:id` of every resource the published widgets expose. */
    exposedResources: string[];
    publishedBy: string;
    publishedAt: string;
  }>("statuspage.page.published"),
  /**
   * A page write changed which systems the status pages show (create, edit,
   * publish, unpublish, delete). Carries every system the page showed before
   * OR shows now, so a consumer can refresh exactly those systems. Cluster-wide
   * (subscribe in work-queue mode to act once per event).
   */
  systemReferencesChanged: createHook<{
    pageId: string;
    systemIds: string[];
  }>("statuspage.systemReferences.announced"),
} as const;
