import { z } from "zod";

import { isAllowedWidgetLink } from "@checkstack/embed-common";

import { backstageLinkProvenanceSchema } from "./link";
import { backstageEntityRefSchema, checkstackSystemIdSchema } from "./entity-ref";

/**
 * The link REVIEW view's data: the annotation claims a system manager sees, the
 * suggestions the caller may act on, and the persisted ignore list (plan v2,
 * decision 8). Every link is a component-to-system link (the plan's "link"),
 * never an account connection ("connect").
 */

/** One component-to-system link as the review view shows it. */
export const entityLinkClaimSchema = z.object({
  entityRef: backstageEntityRefSchema,
  systemId: checkstackSystemIdSchema,
  systemName: z.string().min(1).max(200),
  provenance: backstageLinkProvenanceSchema,
  /** The readable source of the link, e.g. "catalog-info.yaml in acme/payments". */
  location: z.string().min(1).max(2000),
  /** A browsable URL for the source, when the location is a URL. */
  sourceUrl: z
    .string()
    .max(2000)
    .refine((url) => isAllowedWidgetLink({ url }), {
      message: "A link source URL must use an http(s) or mailto scheme.",
    })
    .optional(),
  ignored: z.boolean(),
  ignoredBy: z.string().min(1).max(256).optional(),
  /** The name of the person behind `ignoredBy`, when the account still exists. */
  ignoredByName: z.string().max(256).optional(),
  ignoredAt: z.iso.datetime().optional(),
});
export type EntityLinkClaim = z.infer<typeof entityLinkClaimSchema>;

/** A suggested link: never applied automatically, scoped to what the caller reads. */
export const suggestedEntityLinkSchema = z.object({
  entityRef: backstageEntityRefSchema,
  systemId: checkstackSystemIdSchema,
  systemName: z.string().min(1).max(200),
  reason: z.enum(["same-repo-url", "similar-name"]),
});
export type SuggestedEntityLink = z.infer<typeof suggestedEntityLinkSchema>;

/** The review view's payload. */
export const linkReviewSchema = z.object({
  claims: z.array(entityLinkClaimSchema).max(100),
  suggestions: z.array(suggestedEntityLinkSchema).max(100),
  ignored: z.array(entityLinkClaimSchema).max(100),
});
export type LinkReview = z.infer<typeof linkReviewSchema>;

/** Why a suggestion was proposed, in words. */
export function suggestionReasonLabel({
  reason,
}: {
  reason: SuggestedEntityLink["reason"];
}): string {
  return reason === "same-repo-url" ? "Same repository" : "Similar name";
}
