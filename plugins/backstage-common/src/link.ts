import { z } from "zod";

import { backstageEntityRefSchema, checkstackSystemIdSchema } from "./entity-ref";

/**
 * Link provenance and the persisted ignore list.
 *
 * A component-to-system link (the plan's glossary: "link") is established by an
 * annotation, by a Checkstack import, or proposed as a suggestion. A rejected
 * annotation link must not silently re-appear on the next catalog sync, so it is
 * recorded in a persisted, audited ignore list that is checked before an
 * annotation link is re-applied (plan v2, decision 8).
 */

/** How a component-to-system link was established. */
export const BACKSTAGE_LINK_PROVENANCE = [
  "annotation",
  "imported",
  "suggestion",
] as const;
export const backstageLinkProvenanceSchema = z.enum(BACKSTAGE_LINK_PROVENANCE);
export type BackstageLinkProvenance = z.infer<typeof backstageLinkProvenanceSchema>;

/** One persisted ignore entry: a rejected annotation link. */
export const backstageLinkIgnoreEntrySchema = z.object({
  entityRef: backstageEntityRefSchema,
  systemId: checkstackSystemIdSchema,
  reason: z.string().min(1).max(2000).optional(),
  ignoredBy: z.string().min(1).max(256),
  ignoredAt: z.iso.datetime(),
});
export type BackstageLinkIgnoreEntry = z.infer<typeof backstageLinkIgnoreEntrySchema>;

/** A bounded ignore list, checked before an annotation link is re-applied. */
export const backstageLinkIgnoreListSchema = z
  .array(backstageLinkIgnoreEntrySchema)
  .max(1000);

/**
 * Whether an annotation link is on the ignore list. Compared by the exact
 * (entity ref, system id) pair, so ignoring one claimed system never suppresses
 * a different link.
 */
export function isAnnotationLinkIgnored({
  ignoreList,
  entityRef,
  systemId,
}: {
  ignoreList: readonly BackstageLinkIgnoreEntry[];
  entityRef: string;
  systemId: string;
}): boolean {
  return ignoreList.some(
    (entry) => entry.entityRef === entityRef && entry.systemId === systemId,
  );
}
