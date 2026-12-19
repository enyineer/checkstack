import { isRuleGranted, type AccessRule } from "@checkstack/common";
import type { AuthService } from "./types";

/**
 * The caller as a handler sees it (`context.user`), structurally: a user or
 * application with its global rules, a trusted service, or anonymous.
 */
export type ReadableObjectCaller =
  | { type: "user" | "application"; id: string; accessRules?: string[] }
  | { type: "service" }
  | undefined;

/** Max ids per auth call (the auth service caps `objectIds`). */
const IDS_PER_CALL = 500;

/**
 * The subset of `ids` (objects of `rule`'s resource type) the caller may READ,
 * with the same decision the `{ by: "id" }` gate makes for one object:
 *
 * - service: trusted, every id;
 * - anonymous: the anonymous role holds `rule` (or `*`) AND the object is not
 *   team-private;
 * - user / application: the global `rule` (minus objects that are
 *   team-private for the caller) OR a team grant on the object, including one
 *   inherited from a parent (e.g. a system the object is attached to).
 *
 * For handler-enforced filtering of objects reached through ANOTHER gate, e.g.
 * incidents listed for a system authorized by `parent` on `catalog.system`:
 * the parent gate says nothing about a team-private incident attached to that
 * system, so the handler drops the incidents this returns no verdict for.
 * Batched (one auth call per 500 ids). Fails CLOSED: an auth error yields an
 * empty set.
 */
export async function filterReadableObjectIds({
  user,
  auth,
  objectType,
  rule,
  ids,
}: {
  user: ReadableObjectCaller;
  auth: Pick<
    AuthService,
    | "getAnonymousAccessRules"
    | "filterPublicObjectIds"
    | "listAccessibleObjectIds"
  >;
  /** Qualified resource type, e.g. `incident.incident`. */
  objectType: string;
  /** The type's READ rule. */
  rule: AccessRule;
  ids: Iterable<string>;
}): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Set();
  if (user?.type === "service") return new Set(unique);
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += IDS_PER_CALL) {
    chunks.push(unique.slice(i, i + IDS_PER_CALL));
  }
  try {
    if (!user) {
      const anonymousRules = await auth.getAnonymousAccessRules();
      if (!isRuleGranted({ granted: anonymousRules, rule: rule.qualifiedId })) {
        return new Set();
      }
      const visible = await Promise.all(
        chunks.map((objectIds) =>
          auth.filterPublicObjectIds({ objectType, objectIds }),
        ),
      );
      return new Set(visible.flat());
    }
    const hasGlobalAccess = isRuleGranted({
      granted: user.accessRules ?? [],
      rule: rule.qualifiedId,
    });
    const accessible = await Promise.all(
      chunks.map((objectIds) =>
        auth.listAccessibleObjectIds({
          userId: user.id,
          userType: user.type,
          objectType,
          objectIds,
          action: "read",
          hasGlobalAccess,
        }),
      ),
    );
    return new Set(accessible.flat());
  } catch {
    // SECURITY: fail closed.
    return new Set();
  }
}

type ReadableFilterArgs = Omit<
  Parameters<typeof filterReadableObjectIds>[0],
  "ids"
>;

/**
 * Lists grouped by a key (e.g. `Record<systemId, Incident[]>`), each narrowed
 * to the objects the caller may read (see {@link filterReadableObjectIds}),
 * with ONE batched readability check over every object of every list.
 */
export async function keepReadableObjectsByKey<T extends { id: string }>({
  itemsByKey,
  ...filter
}: ReadableFilterArgs & {
  itemsByKey: Record<string, T[]>;
}): Promise<Record<string, T[]>> {
  const readable = await filterReadableObjectIds({
    ...filter,
    ids: Object.values(itemsByKey).flatMap((items) => items.map((i) => i.id)),
  });
  return Object.fromEntries(
    Object.entries(itemsByKey).map(([key, items]) => [
      key,
      items.filter((item) => readable.has(item.id)),
    ]),
  );
}

/** One list narrowed to the objects the caller may read. */
export async function keepReadableObjects<T extends { id: string }>({
  items,
  ...filter
}: ReadableFilterArgs & { items: T[] }): Promise<T[]> {
  const { all } = await keepReadableObjectsByKey({
    ...filter,
    itemsByKey: { all: items },
  });
  return all ?? [];
}
