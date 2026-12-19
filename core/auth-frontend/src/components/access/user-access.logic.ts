import type { CapabilityCatalog, RoleDto } from "@checkstack/auth-common";

/** One feature of a user's effective access. */
export interface UserAccessGroup {
  pluginId: string;
  title: string;
  capabilities: {
    id: string;
    title: string;
    description: string;
    level: string;
    /** Names of the roles that grant it. */
    viaRoles: string[];
  }[];
}

export interface UserAccessSummary {
  /** True when a role holds everything (Admin). */
  everything: boolean;
  groups: UserAccessGroup[];
  totalCapabilities: number;
  /** Roles the user holds that this list does not know (deleted, or hidden). */
  unknownRoleIds: string[];
}

/**
 * A user's effective capabilities from the roles they hold: the union of every
 * role's effective capabilities, grouped by feature, each with the roles that
 * give it. The built-in Admin role holds a wildcard and so grants everything.
 */
export function summarizeUserAccess({
  roleIds,
  roles,
  catalog,
}: {
  roleIds: readonly string[];
  roles: readonly RoleDto[];
  catalog: CapabilityCatalog;
}): UserAccessSummary {
  const byId = new Map(roles.map((role) => [role.id, role] as const));
  const held = roleIds
    .map((id) => byId.get(id))
    .filter((role): role is RoleDto => role !== undefined);
  const unknownRoleIds = roleIds.filter((id) => !byId.has(id));
  const everything = held.some((role) => role.id === "admin");

  const via = new Map<string, string[]>();
  for (const role of held) {
    const ids = everything
      ? catalog.groups.flatMap((g) => g.capabilities.map((c) => c.id))
      : role.capabilities.effective;
    for (const id of ids) {
      const names = via.get(id) ?? [];
      if (!names.includes(role.name)) names.push(role.name);
      via.set(id, names);
    }
  }
  if (everything) {
    // Admin grants everything: name it as the only source.
    const admin = byId.get("admin");
    for (const id of via.keys()) via.set(id, [admin?.name ?? "Admin"]);
  }

  const groups: UserAccessGroup[] = [];
  for (const group of catalog.groups) {
    const capabilities = group.capabilities
      .filter((capability) => via.has(capability.id))
      .map((capability) => ({
        id: capability.id,
        title: capability.title,
        description: capability.description,
        level: capability.level,
        viaRoles: via.get(capability.id) ?? [],
      }));
    if (capabilities.length > 0) {
      groups.push({ pluginId: group.pluginId, title: group.title, capabilities });
    }
  }
  groups.sort((a, b) => a.title.localeCompare(b.title));
  return {
    everything,
    groups,
    totalCapabilities: groups.reduce((n, g) => n + g.capabilities.length, 0),
    unknownRoleIds,
  };
}

const TEAM_ROLE_LABELS: Record<string, string> = {
  viewer: "Viewer",
  responder: "Responder",
  editor: "Editor",
  owner: "Owner",
};

/** Display name of a team's role on a resource (`responder` -> `Responder`). */
export function teamRoleLabel({ relation }: { relation: string }): string {
  return TEAM_ROLE_LABELS[relation] ?? relation;
}

/** One resource type's grants of a team, grouped for display. */
export interface GrantGroup {
  objectType: string;
  grants: { objectId: string; relation: string }[];
}

/**
 * Group a team's grants by resource type, systems first (a team's role on a
 * system is what everything attached to it follows), then alphabetically.
 */
const rank = (type: string) => (type === "catalog.system" ? 0 : 1);

export function groupGrantsByType({
  grants,
}: {
  grants: readonly { objectType: string; objectId: string; relation: string }[];
}): GrantGroup[] {
  const byType = new Map<string, GrantGroup>();
  for (const grant of grants) {
    const group = byType.get(grant.objectType) ?? {
      objectType: grant.objectType,
      grants: [],
    };
    group.grants.push({ objectId: grant.objectId, relation: grant.relation });
    byType.set(grant.objectType, group);
  }
  return [...byType.values()].toSorted(
    (a, b) =>
      rank(a.objectType) - rank(b.objectType) ||
      a.objectType.localeCompare(b.objectType),
  );
}

/**
 * What the "Teams" section of the user sheet shows. `membership` holds, per team
 * the caller can see, whether THIS user belongs to it (member or manager); a
 * team missing from it has not answered yet. Never an empty heading: no team at
 * all, or none that the user belongs to, is `empty` (rendered "Not in any
 * team").
 */
export function userTeamsState({
  teamIds,
  membership,
}: {
  teamIds: readonly string[];
  membership: Readonly<Record<string, boolean | undefined>>;
}): "loading" | "empty" | "list" {
  if (teamIds.length === 0) return "empty";
  if (teamIds.some((id) => membership[id] === undefined)) return "loading";
  return teamIds.some((id) => membership[id]) ? "list" : "empty";
}
