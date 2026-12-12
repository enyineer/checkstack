import { isRuleGranted } from "@checkstack/common";

/**
 * The qualified `catalog.system` resource type and manage rule, written as
 * literals on purpose: status-page is a PLATFORM package and must not import a
 * domain package (`catalog-common`), see `dependencies.md`.
 */
export const CATALOG_SYSTEM_TYPE = "catalog.system";
const CATALOG_SYSTEM_MANAGE_RULE = "catalog.system.manage";

type Caller =
  | { type: "user" | "application"; id: string; accessRules?: string[] }
  | { type: "service" }
  | undefined;

/** The slice of the auth service the gate needs. */
interface GateAuth {
  listAccessibleObjectIds(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    objectIds: string[];
    action: "read" | "operate" | "manage";
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
}

/**
 * A status page inherits access through EVERY system its widgets show (changing
 * it needs the Editor role on all of them). So when an edit ADDS systems to a
 * page, a caller without the global `statuspage.page.manage` rule must be able
 * to manage each added system, otherwise they would lock themselves out of the
 * page they are editing. Returns the added systems the caller may not manage
 * (empty = allowed). Systems already on the page need no check, so a page whose
 * existing systems the caller cannot manage stays editable by its other
 * managers. Fails CLOSED on an auth error.
 */
export async function findUnmanageableAddedSystems({
  user,
  auth,
  previousSystemIds,
  nextSystemIds,
  hasGlobalOverride,
}: {
  user: Caller;
  auth: GateAuth;
  previousSystemIds: Iterable<string>;
  nextSystemIds: Iterable<string>;
  hasGlobalOverride: boolean;
}): Promise<string[]> {
  const before = new Set(previousSystemIds);
  const added = [...new Set(nextSystemIds)].filter((id) => !before.has(id));
  if (added.length === 0 || hasGlobalOverride) return [];
  if (!user) return added;
  if (user.type === "service") return [];
  try {
    const manageable = new Set(
      await auth.listAccessibleObjectIds({
        userId: user.id,
        userType: user.type,
        objectType: CATALOG_SYSTEM_TYPE,
        objectIds: added,
        action: "manage",
        hasGlobalAccess: isRuleGranted({
          granted: user.accessRules ?? [],
          rule: CATALOG_SYSTEM_MANAGE_RULE,
        }),
      }),
    );
    return added.filter((id) => !manageable.has(id));
  } catch {
    return added;
  }
}
