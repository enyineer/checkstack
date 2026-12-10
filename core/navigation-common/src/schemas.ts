import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/** How many recently visited items are kept per user (oldest pruned first). */
export const RECENT_LIMIT = 20;

/** How many items a user may star. */
export const STARRED_LIMIT = 100;

/**
 * Upper bound for a target's stable key ({@link navTargetKey}). The key is part
 * of the `user_nav_item` primary key, so it must stay well inside the Postgres
 * btree tuple limit; a page target whose params/search would produce a longer
 * key is rejected by {@link NavTargetSchema}.
 */
export const NAV_KEY_MAX_LENGTH = 2400;

const ResourceNavTargetSchema = z.object({
  kind: z.literal("resource"),
  /** Qualified resource type, e.g. `catalog.system`. */
  resourceType: z.string().min(1).max(200),
  resourceId: ResourceIdSchema,
});

const PageNavTargetSchema = z.object({
  kind: z.literal("page"),
  /** The route id of the page, e.g. `catalog.config`. */
  routeId: ResourceIdSchema,
  /** Route path params, e.g. `{ systemId: "..." }`. */
  params: z.record(z.string().max(100), z.string().max(500)).optional(),
  /** The page's query string (with or without the leading `?`). */
  search: z.string().max(2000).optional(),
});

type NavTargetShape =
  | z.infer<typeof ResourceNavTargetSchema>
  | z.infer<typeof PageNavTargetSchema>;

/**
 * Stable, order-independent key for a navigation target. Two targets that
 * point at the same thing produce the same key, so starring or visiting it
 * twice updates one row instead of adding a duplicate.
 *
 * - resource: `r:<resourceType>:<resourceId>`
 * - page: `p:<routeId>`, then `?k=v&...` for the params sorted by key
 *   (URI-encoded), then `#<search>` (leading `?` stripped) when present.
 */
export function navTargetKey({ target }: { target: NavTargetShape }): string {
  if (target.kind === "resource") {
    return `r:${target.resourceType}:${target.resourceId}`;
  }
  let key = `p:${encodeURIComponent(target.routeId)}`;
  const params = Object.entries(target.params ?? {}).toSorted(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  if (params.length > 0) {
    key += `?${params
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join("&")}`;
  }
  const search = target.search?.replace(/^\?/, "") ?? "";
  if (search.length > 0) key += `#${search}`;
  return key;
}

/**
 * Something the user can star or visit: a resource (any type registered in
 * the core resource resolver registry, by qualified type + id) or a page (by
 * route id, with optional path params and query string).
 */
export const NavTargetSchema = z
  .discriminatedUnion("kind", [ResourceNavTargetSchema, PageNavTargetSchema])
  .refine(
    (target) => navTargetKey({ target }).length <= NAV_KEY_MAX_LENGTH,
    {
      message: `The target's params and search are too long (key over ${NAV_KEY_MAX_LENGTH} characters)`,
    },
  );
export type NavTarget = z.infer<typeof NavTargetSchema>;

export const NavItemKindSchema = z.enum(["star", "recent"]);
export type NavItemKind = z.infer<typeof NavItemKindSchema>;

export const NavItemSchema = z.object({
  /** Stable key of the target ({@link navTargetKey}). */
  key: z.string(),
  kind: NavItemKindSchema,
  target: NavTargetSchema,
  /** Display label; refreshed from the resource's current name when known. */
  label: z.string(),
  /** Sort position among starred items (lower first). */
  position: z.number().int(),
  visitedAt: z.date(),
  createdAt: z.date(),
});
export type NavItem = z.infer<typeof NavItemSchema>;

export const NavLabelSchema = z.string().trim().min(1).max(200);

export const NavKeySchema = z.string().min(1).max(NAV_KEY_MAX_LENGTH);

export const NavPreferencesSchema = z.object({
  /**
   * The environment the app's environment picker selects by default for this
   * user. `null` falls back to the organization's default environment.
   */
  defaultEnvironmentId: z
    .string()
    .min(1)
    .max(200)
    .nullable()
    .describe(
      "Id of the user's default environment, or null to use the organization's default.",
    ),
});
export type NavPreferences = z.infer<typeof NavPreferencesSchema>;
