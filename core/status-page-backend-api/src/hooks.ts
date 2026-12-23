import { pluginMetadata } from "@checkstack/status-page-common";
import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Status-page hooks for cross-plugin audit. Publishing a page is a deliberate
 * PUBLIC-EXPOSURE action; an audit-log plugin can subscribe to record exactly
 * which resources a page exposed, when, and by whom.
 */
export const statusPageHooks = {
  published: defineHook({
    plugin: pluginMetadata,
    id: "page.published",
    version: 1,
    description: "A status page was published and is now publicly visible.",
    payload: z.object({
      pageId: z.string(),
      slug: z.string(),
      /** Qualified `type:id` of every resource the published widgets expose. */
      exposedResources: z.array(z.string()),
      publishedBy: z.string(),
      publishedAt: z.string(),
    }),
  }),
  /**
   * A page write changed which systems the status pages show (create, edit,
   * publish, unpublish, delete). Carries every system the page showed before
   * OR shows now, so a consumer can refresh exactly those systems. Cluster-wide
   * (subscribe in work-queue mode to act once per event).
   */
  systemReferencesChanged: defineHook({
    plugin: pluginMetadata,
    id: "system-references.announced",
    version: 1,
    description:
      "A status page write changed which systems the status pages show.",
    legacyIds: ["statuspage.systemReferences.announced"],
    payload: z.object({
      pageId: z.string(),
      systemIds: z.array(z.string()),
    }),
  }),
} as const;
