/**
 * Pure edits of the event-feed scope (`systemIds`, `groupIds`,
 * `excludedSystemIds`, `systemLabels`) behind the scope-tree editor. The
 * resolved scope is `(systemIds ∪ members(groupIds)) − excludedSystemIds`.
 */

export interface ScopeValue {
  systemIds: string[];
  groupIds: string[];
  excludedSystemIds: string[];
  systemLabels: Record<string, string>;
}

export interface ScopeGroup {
  id: string;
  systemIds: string[];
}

function memberOfSelectedGroup({
  value,
  groups,
  systemId,
}: {
  value: ScopeValue;
  groups: readonly ScopeGroup[];
  systemId: string;
}): boolean {
  return groups.some(
    (g) => value.groupIds.includes(g.id) && g.systemIds.includes(systemId),
  );
}

/** Whether a system is in the resolved scope. */
export function isSystemInScope({
  value,
  groups,
  systemId,
}: {
  value: ScopeValue;
  groups: readonly ScopeGroup[];
  systemId: string;
}): boolean {
  return (
    value.systemIds.includes(systemId) ||
    (memberOfSelectedGroup({ value, groups, systemId }) &&
      !value.excludedSystemIds.includes(systemId))
  );
}

/**
 * Turn a group on or off. Either way its members' exclusions are cleared, so
 * turning it on re-includes every member and a later re-add starts clean.
 */
export function toggleScopeGroup<T extends ScopeValue>({
  value,
  group,
  on,
}: {
  value: T;
  group: ScopeGroup;
  on: boolean;
}): T {
  const groupIds = on
    ? [...new Set([...value.groupIds, group.id])]
    : value.groupIds.filter((id) => id !== group.id);
  return {
    ...value,
    groupIds,
    excludedSystemIds: value.excludedSystemIds.filter(
      (id) => !group.systemIds.includes(id),
    ),
  };
}

/**
 * Include or exclude one system. Including drops an exclusion and adds an
 * explicit pick only when no selected group covers it; excluding drops an
 * explicit pick and excludes a group-provided member.
 */
export function toggleScopeSystem<T extends ScopeValue>({
  value,
  groups,
  systemId,
  on,
}: {
  value: T;
  groups: readonly ScopeGroup[];
  systemId: string;
  on: boolean;
}): T {
  const covered = memberOfSelectedGroup({ value, groups, systemId });
  if (on) {
    return {
      ...value,
      excludedSystemIds: value.excludedSystemIds.filter((id) => id !== systemId),
      systemIds: covered
        ? value.systemIds
        : [...new Set([...value.systemIds, systemId])],
    };
  }
  return {
    ...value,
    systemIds: value.systemIds.filter((id) => id !== systemId),
    excludedSystemIds:
      covered && !value.excludedSystemIds.includes(systemId)
        ? [...value.excludedSystemIds, systemId]
        : value.excludedSystemIds,
  };
}

/** Set (or, when blank, clear) a system's public label. */
export function setScopeLabel<T extends ScopeValue>({
  value,
  systemId,
  label,
}: {
  value: T;
  systemId: string;
  label: string;
}): T {
  const systemLabels = { ...value.systemLabels };
  const trimmed = label.trim();
  if (trimmed) systemLabels[systemId] = label;
  else delete systemLabels[systemId];
  return { ...value, systemLabels };
}
