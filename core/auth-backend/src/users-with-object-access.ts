import {
  evaluateAccess,
  type InheritedAccess,
  type ObjectAccessAction,
  type ObjectTuple,
} from "@checkstack/common";

/** `<pluginId>.<resource>.<level>` split into the type and action it grants. */
export function parseRuleId({ ruleId }: { ruleId: string }): {
  objectType: string;
  action: ObjectAccessAction;
} | undefined {
  const dot = ruleId.lastIndexOf(".");
  const level = ruleId.slice(dot + 1);
  return dot > 0 && (level === "read" || level === "operate" || level === "manage")
    ? { objectType: ruleId.slice(0, dot), action: level }
    : undefined;
}

/**
 * PURE: which of `userIds` may act on ONE object, by the same decision the RPC
 * middleware makes when they open it: the global rule unless the object is
 * private, or a team role on the object or on a parent it inherits from.
 */
export function usersWithObjectAccess({
  userIds,
  globalHolders,
  teamIdsByUser,
  tuples,
  inherited,
  action,
}: {
  userIds: readonly string[];
  /** Users holding the rule through a role. */
  globalHolders: ReadonlySet<string>;
  teamIdsByUser: ReadonlyMap<string, readonly string[]>;
  tuples: ObjectTuple[];
  inherited: InheritedAccess | undefined;
  action: ObjectAccessAction;
}): string[] {
  return userIds.filter((userId) =>
    evaluateAccess({
      tuples,
      userTeamIds: [...(teamIdsByUser.get(userId) ?? [])],
      action,
      hasGlobalAccess: globalHolders.has(userId),
      inherited,
    }),
  );
}
