import type { AuthUser } from "@checkstack/backend-api";
import { NavTargetSchema } from "@checkstack/navigation-common";
import type { TriageScopeProvider } from "@checkstack/triage-backend-api";
import type { NavItemRow, NavigationStore } from "./store";

/**
 * The qualified resource type of a catalog system. Spelled as a string on
 * purpose: navigation is a platform plugin and must not import the catalog's
 * `*-common` package (dependency direction). Starred items carry the type as
 * plain data, so a string comparison is all we need.
 */
export const STARRED_SYSTEM_RESOURCE_TYPE = "catalog.system";

/**
 * The system ids among a user's starred items, in star order. Pure: rows with
 * an unparsable target, page targets and other resource types are skipped.
 */
export function starredSystemIds({
  rows,
}: {
  rows: readonly Pick<NavItemRow, "target" | "position">[];
}): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const row of rows.toSorted((a, b) => a.position - b.position)) {
    const parsed = NavTargetSchema.safeParse(row.target);
    if (!parsed.success) continue;
    const target = parsed.data;
    if (target.kind !== "resource") continue;
    if (target.resourceType !== STARRED_SYSTEM_RESOURCE_TYPE) continue;
    if (seen.has(target.resourceId)) continue;
    seen.add(target.resourceId);
    ids.push(target.resourceId);
  }
  return ids;
}

/**
 * Home's "Starred" scope (PLAN.md M8): the systems the user starred in the
 * sidebar. One vocabulary and one store - the sidebar stars ARE the scope.
 * Only users have stars; any other principal gets `unavailable` (scope not
 * applicable). A user with no starred systems gets `[]`, so Home shows an
 * empty Starred view with a hint instead of silently falling back to All.
 */
export function createStarredTriageScope({
  store,
}: {
  store: Pick<NavigationStore, "listItems">;
}): TriageScopeProvider {
  return {
    scope: "navigation.starred",
    label: "Starred",
    summary: "Showing your starred systems",
    emptyText:
      "You have not starred any systems yet. Star a system from its page to follow it here.",
    order: 10,
    // The id before scope ids were qualified (bookmarked `?scope=starred`).
    aliases: ["starred"],
    async resolveSystemIds({ principal }: { principal: AuthUser }) {
      if (principal.type !== "user") return { kind: "unavailable" };
      const rows = await store.listItems({ userId: principal.id, kind: "star" });
      return { kind: "systems", systemIds: starredSystemIds({ rows }) };
    },
  };
}
