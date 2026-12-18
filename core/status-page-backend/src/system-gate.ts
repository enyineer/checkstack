import { isRuleGranted } from "@checkstack/common";
import { statusPageParentResource } from "@checkstack/status-page-common";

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
 * A status page inherits access through EVERY resource its widgets show
 * (changing it needs the Editor role on all of them). So when an edit ADDS
 * resources of the page's parent type to a page, a caller without the global
 * `statuspage.page.manage` rule must be able to manage each added one,
 * otherwise they would lock themselves out of the page they are editing.
 * Returns the added ids the caller may not manage (empty = allowed). Ids
 * already on the page need no check, so a page whose existing resources the
 * caller cannot manage stays editable by its other managers. Fails CLOSED on an
 * auth error.
 *
 * The parent type and its manage rule are parameters (defaulting to the page's
 * declared {@link statusPageParentResource}), so this module holds no literal.
 */
export async function findUnmanageableAddedSystems({
  user,
  auth,
  previousSystemIds,
  nextSystemIds,
  hasGlobalOverride,
  parent = statusPageParentResource,
}: {
  user: Caller;
  auth: GateAuth;
  previousSystemIds: Iterable<string>;
  nextSystemIds: Iterable<string>;
  hasGlobalOverride: boolean;
  parent?: { resourceType: string; manageRule: string };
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
        objectType: parent.resourceType,
        objectIds: added,
        action: "manage",
        hasGlobalAccess: isRuleGranted({
          granted: user.accessRules ?? [],
          rule: parent.manageRule,
        }),
      }),
    );
    return added.filter((id) => !manageable.has(id));
  } catch {
    return added;
  }
}
