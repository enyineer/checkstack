import { inArray, notInArray, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { ReadScope } from "@checkstack/common";

/**
 * Turn the caller's {@link ReadScope} into a drizzle predicate over the column
 * that holds the scoped resource's id, for `instanceAccess: { by: "listFilter" }`
 * handlers:
 *
 * ```ts
 * const scope = readScopeOf({ context });
 * const rows = await db
 *   .select()
 *   .from(stations)
 *   .where(and(readScopeSql({ scope, column: stations.id }), ilike(stations.name, "a%")))
 *   .orderBy(desc(stations.name))
 *   .limit(limit)
 *   .offset(offset);
 * ```
 *
 * Because the predicate is part of the query, pagination and `COUNT(*)` totals
 * are correct for the caller by construction. Returns `undefined` for an
 * unrestricted scope (pass it straight to `and(...)`, which ignores it) and
 * `false` for an empty one.
 */
export function readScopeSql({
  scope,
  column,
}: {
  scope: ReadScope;
  column: AnyColumn;
}): SQL | undefined {
  if (scope.kind === "all") {
    return scope.except.length === 0
      ? undefined
      : notInArray(column, [...scope.except]);
  }
  return scope.ids.length === 0 ? sql`false` : inArray(column, [...scope.ids]);
}
