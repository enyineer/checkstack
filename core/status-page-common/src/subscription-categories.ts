import { z } from "zod";
import { qualifiedIdSchema } from "@checkstack/common";

/**
 * The update CATEGORIES a status-page email subscriber can opt into.
 *
 * The platform keeps NO closed list: a category is declared by the plugin that
 * owns the notifications (a widget's `subscriptionCategory`), qualified as
 * `<pluginId>.<id>` (the incident plugin contributes `incident.incident`, the
 * health-check plugin `healthcheck.health`). The qualified id is what a
 * subscriber stores. A notification maps to the category whose owning plugin is
 * the notification's source plugin, so no source-to-category table exists.
 *
 * A subscriber whose stored `categories` is non-null only receives fan-out for
 * the categories it lists; a NULL `categories` (legacy rows created before this
 * feature) means "every category" for backward compatibility.
 */
export const SubscriptionCategoryIdSchema = qualifiedIdSchema;
export type SubscriptionCategory = z.infer<typeof SubscriptionCategoryIdSchema>;

/** A category as the public subscribe form and the admin list show it. */
export const SubscriptionCategoryDescriptorSchema = z.object({
  /** Qualified id, the value a subscriber stores. */
  id: SubscriptionCategoryIdSchema,
  /** Short, non-technical label. */
  label: z.string(),
  /** Whether a new subscription opts into it when the visitor does not choose. */
  defaultEnabled: z.boolean(),
});
export type SubscriptionCategoryDescriptor = z.infer<
  typeof SubscriptionCategoryDescriptorSchema
>;

/** The ids a NEW subscription defaults to among `available`. */
export function defaultSubscriptionCategories({
  available,
}: {
  available: readonly SubscriptionCategoryDescriptor[];
}): string[] {
  return available.filter((c) => c.defaultEnabled).map((c) => c.id);
}

/**
 * Clamp a caller-supplied category list to the valid, deduped set drawn from
 * `available`. Invalid values are silently dropped (never rejected -
 * preserving the subscribe endpoint's constant response). When nothing valid
 * remains (or the caller supplied nothing), falls back to
 * {@link defaultSubscriptionCategories} so a new subscription always has a
 * meaningful scope. Pure and side-effect free.
 */
export function clampSubscriptionCategories({
  raw,
  available,
}: {
  raw: readonly string[] | undefined;
  available: readonly SubscriptionCategoryDescriptor[];
}): string[] {
  const valid = new Set(available.map((c) => c.id));
  const kept = [...new Set((raw ?? []).filter((c) => valid.has(c)))];
  return kept.length > 0 ? kept : defaultSubscriptionCategories({ available });
}

/**
 * Clamp a caller-supplied `systemIds` to those the page actually surfaces.
 * Returns `null` ("all systems") when the caller supplied none OR when every
 * supplied id was dropped as not-surfaced - so the endpoint never reveals which
 * systems exist by treating an unknown id differently. Pure and side-effect
 * free.
 *
 * NOTE: the all-dropped case deliberately falls back to `null` = "all surfaced
 * systems" rather than "none". This is a broader scope than the caller nominally
 * asked for, but it is NOT a leak (the response is constant and the public form
 * only ever offers surfaced systems), and representing "none" would silently
 * produce a subscription that receives nothing - a worse surprise. A caller that
 * truly wants a narrower scope re-submits with surfaced ids.
 */
export function clampSubscriptionSystemIds(args: {
  requested: readonly string[] | undefined;
  surfaced: ReadonlySet<string>;
}): string[] | null {
  const requested = args.requested ?? [];
  if (requested.length === 0) return null;
  const kept = [...new Set(requested.filter((id) => args.surfaced.has(id)))];
  return kept.length > 0 ? kept : null;
}
