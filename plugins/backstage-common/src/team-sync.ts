import { z } from "zod";

import { backstageEntityRefSchema, formatBackstageEntityRef, parseBackstageEntityRef } from "./entity-ref";

/**
 * Team sync (plan v2, decision 3): map Backstage groups to Checkstack teams.
 *
 * The import creates one Checkstack team per Backstage owner group (opt-in; an
 * admin can turn it off and pick a fallback team) and keeps the group's
 * membership in step. The sync is provenance-tracked (a team it created is
 * marked "managed by Backstage import") and NEVER removes a manually added
 * member: it only adds or removes members it added itself. The pure plan below
 * is the dry run an admin confirms; the backend applies it durably.
 */

/** A Backstage group and its members, as the sync reads it. */
export const backstageTeamGroupSchema = z.object({
  groupRef: backstageEntityRefSchema,
  /** The team name a new Checkstack team gets (the group's display name). */
  teamName: z.string().min(1).max(200),
  /** Checkstack user ids the group's Backstage members resolved to. */
  memberUserIds: z.array(z.string().min(1).max(128)),
  /** Backstage user refs that did not resolve to a Checkstack user. */
  unresolvedMembers: z.array(backstageEntityRefSchema),
});
export type BackstageTeamGroup = z.infer<typeof backstageTeamGroupSchema>;

/** Who added a team member: a person, or the Backstage import. */
export const teamMembershipSourceSchema = z.enum(["manual", "backstage"]);

/** One Checkstack team member. */
export const checkstackTeamMembershipSchema = z.object({
  userId: z.string().min(1).max(128),
  source: teamMembershipSourceSchema,
});
export type CheckstackTeamMembership = z.infer<typeof checkstackTeamMembershipSchema>;

/** A Checkstack team as the sync sees it. */
export const checkstackTeamSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(200),
  /** True when the Backstage import created (and therefore manages) the team. */
  managedByBackstage: z.boolean(),
  /**
   * The Backstage group ref a managed team is bound to: the stable external key
   * the sync matches on first (a rename on either side never forks a duplicate).
   */
  groupRef: backstageEntityRefSchema.optional(),
  members: z.array(checkstackTeamMembershipSchema),
});
export type CheckstackTeam = z.infer<typeof checkstackTeamSchema>;

/** One planned team change in the dry run. */
export const teamSyncPlanEntrySchema = z.object({
  groupRef: backstageEntityRefSchema,
  teamName: z.string().min(1).max(200),
  /** The existing Checkstack team this entry updates (absent when creating). */
  teamId: z.string().min(1).max(128).optional(),
  /** `create` for a new team, `update` for an existing one. */
  action: z.enum(["create", "update"]),
  /**
   * How the target team was chosen: `map` (the admin's group-to-team mapping),
   * `name` (an existing team with the group's name), `fallback` (the configured
   * fallback team) or `new` (a team created per group).
   */
  mappingSource: z.enum(["map", "name", "fallback", "new"]),
  /** The admin-mapped Checkstack team id, when `mappingSource` is `map`. */
  mappedTeamId: z.string().min(1).max(128).optional(),
  /** Members to add (Backstage-sourced). */
  addMembers: z.array(z.string().min(1).max(128)),
  /** Members to remove: only ones the import added, never a manual member. */
  removeMembers: z.array(z.string().min(1).max(128)),
  /** Backstage members that resolved to no Checkstack user (never added). */
  unresolvedMembers: z.array(backstageEntityRefSchema),
  /** A line people read, e.g. "Update team Payments: +2 / -1". */
  summary: z.string().min(1).max(500),
});
export type TeamSyncPlanEntry = z.infer<typeof teamSyncPlanEntrySchema>;

/** The team sync's dry run. */
export const teamSyncPlanSchema = z.object({
  teams: z.array(teamSyncPlanEntrySchema),
  /** Teams the import manages that no current group maps to. */
  orphanTeamIds: z.array(z.string().min(1).max(128)),
  /** A line people read, e.g. "2 teams, 3 members to add, 1 to remove". */
  summary: z.string().min(1).max(500),
});
export type TeamSyncPlan = z.infer<typeof teamSyncPlanSchema>;

/** One Backstage member a sync could not resolve to a Checkstack account. */
export const unresolvedTeamMemberSchema = z.object({
  teamName: z.string().min(1).max(200),
  userRef: backstageEntityRefSchema,
});
export type UnresolvedTeamMember = z.infer<typeof unresolvedTeamMemberSchema>;

/** What an applied team sync did. */
export const teamSyncApplyResultSchema = z.object({
  created: z.number().int(),
  updated: z.number().int(),
  added: z.number().int(),
  removed: z.number().int(),
  orphanTeamIds: z.array(z.string().min(1).max(128)),
  /** Backstage members that resolved to no Checkstack account (never added). */
  unresolvedMembers: z.array(unresolvedTeamMemberSchema),
});
export type TeamSyncApplyResult = z.infer<typeof teamSyncApplyResultSchema>;

/** Options the import config carries into the sync. */
export interface TeamSyncOptions {
  /** Create one team per group (default on); off means everyone goes to the fallback. */
  createTeamPerGroup: boolean;
  /** Team imported systems go to when per-group teams are off. */
  fallbackTeamId?: string;
  /** Admin mapping from a Backstage group ref to an existing Checkstack team id. */
  groupTeamMap?: Record<string, string>;
}

/** Team names compare trimmed and case-insensitively: "Platform" and "platform " are one team. */
function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Plan a team sync without writing anything. For every group it names the team
 * to create or update, the members to add and the members to remove (only ones
 * the import added: a manual member is never removed), and the groups' members
 * that resolved to no Checkstack user. Teams the import manages that no group
 * maps to are reported as orphans.
 */
export function planTeamSync({
  groups,
  teams,
  options,
}: {
  groups: readonly BackstageTeamGroup[];
  teams: readonly CheckstackTeam[];
  options: TeamSyncOptions;
}): TeamSyncPlan {
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  // A managed team wins a name clash with an unmanaged one.
  const teamsByName = new Map<string, CheckstackTeam>();
  for (const team of teams) {
    const key = nameKey(team.name);
    const current = teamsByName.get(key);
    if (current === undefined || (!current.managedByBackstage && team.managedByBackstage)) {
      teamsByName.set(key, team);
    }
  }
  const teamsByGroupRef = new Map<string, CheckstackTeam>();
  for (const team of teams) {
    if (team.groupRef !== undefined && !teamsByGroupRef.has(team.groupRef)) {
      teamsByGroupRef.set(team.groupRef, team);
    }
  }
  const mapping = options.groupTeamMap ?? {};
  const targetedTeamIds = new Set<string>();

  const entries: TeamSyncPlanEntry[] = [];
  for (const group of groups) {
    const mappedId = mapping[group.groupRef];
    let existing = mappedId === undefined ? undefined : teamsById.get(mappedId);
    let mappingSource: TeamSyncPlanEntry["mappingSource"] =
      existing === undefined ? "new" : "map";
    if (existing === undefined && options.createTeamPerGroup) {
      // The stable key first: the team this exact group already created.
      existing = teamsByGroupRef.get(group.groupRef);
      if (existing !== undefined) mappingSource = "name";
    }
    if (existing === undefined && options.createTeamPerGroup) {
      existing = teamsByName.get(nameKey(group.teamName));
      if (existing !== undefined) mappingSource = "name";
    }
    if (existing === undefined && !options.createTeamPerGroup && options.fallbackTeamId !== undefined) {
      existing = teamsById.get(options.fallbackTeamId);
      if (existing !== undefined) mappingSource = "fallback";
    }

    const teamId = existing?.id;
    if (teamId !== undefined) targetedTeamIds.add(teamId);

    const desired = new Set(group.memberUserIds);
    const existingMembers = existing?.members ?? [];
    const present = new Set(existingMembers.map((member) => member.userId));
    const backstageMembers = new Set(
      existingMembers
        .filter((member) => member.source === "backstage")
        .map((member) => member.userId),
    );

    const addMembers = [...desired].filter((userId) => !present.has(userId)).toSorted();
    // Only a member the import added is removed; a manual member stays even if
    // the group no longer lists them.
    const removeMembers = [...backstageMembers]
      .filter((userId) => !desired.has(userId))
      .toSorted();

    entries.push({
      groupRef: group.groupRef,
      teamName: existing?.name ?? group.teamName,
      ...(existing === undefined ? {} : { teamId: existing.id }),
      action: existing === undefined ? "create" : "update",
      mappingSource,
      ...(mappingSource === "map" && mappedId !== undefined ? { mappedTeamId: mappedId } : {}),
      addMembers,
      removeMembers,
      unresolvedMembers: group.unresolvedMembers,
      summary: `${existing === undefined ? "Create" : "Update"} team ${existing?.name ?? group.teamName}: +${addMembers.length} / -${removeMembers.length}`,
    });
  }

  const orphanTeamIds = teams
    .filter((team) => team.managedByBackstage && !targetedTeamIds.has(team.id))
    .map((team) => team.id)
    .toSorted();

  const addTotal = entries.reduce((sum, entry) => sum + entry.addMembers.length, 0);
  const removeTotal = entries.reduce((sum, entry) => sum + entry.removeMembers.length, 0);
  const summary =
    `${entries.length} team${entries.length === 1 ? "" : "s"}, ` +
    `${addTotal} member${addTotal === 1 ? "" : "s"} to add, ` +
    `${removeTotal} to remove` +
    (orphanTeamIds.length > 0 ? `, ${orphanTeamIds.length} orphan` : "");

  return { teams: entries, orphanTeamIds, summary };
}

/**
 * A Backstage Group entity as the team sync reads it: its name and its member
 * user refs (usually `user:default/<name>` or a bare name).
 */
export const backstageGroupEntitySchema = z.object({
  kind: z.string().min(1).max(64),
  metadata: z.object({
    name: z.string().min(1).max(256),
    namespace: z.string().min(1).max(128).default("default"),
    title: z.string().max(500).optional(),
  }),
  spec: z
    .object({ members: z.array(z.string().min(1).max(512)).max(10_000).optional() })
    .optional(),
  /**
   * The catalog's computed relations. Backstage derives a Group's `hasMember`
   * relations from each User's `spec.memberOf` AND from the group's own
   * `spec.members`, so this is the one place every kind of membership shows up
   * (a catalog whose users declare `memberOf` has no `spec.members` at all).
   */
  relations: z
    .array(
      z.object({
        type: z.string().max(64),
        targetRef: z.string().min(1).max(512),
      }),
    )
    .max(100_000)
    .optional(),
});
export type BackstageGroupEntity = z.infer<typeof backstageGroupEntitySchema>;

/**
 * Every member ref of a Group entity: the union of the group's own
 * `spec.members` and the catalog's `hasMember` relations (users that declare
 * `spec.memberOf`), in first-seen order and without duplicates.
 */
export function groupMemberRefs({
  entity,
}: {
  entity: BackstageGroupEntity;
}): string[] {
  const refs = new Set<string>();
  for (const member of entity.spec?.members ?? []) refs.add(member);
  for (const relation of entity.relations ?? []) {
    if (relation.type === "hasMember") refs.add(relation.targetRef);
  }
  return [...refs];
}

/** Canonicalize a group member ref: a bare name is `user:default/<name>`. */
export function normalizeMemberRef({ ref }: { ref: string }): string {
  const trimmed = ref.trim();
  if (trimmed.includes(":")) {
    const parsed = parseBackstageEntityRef({ ref: trimmed });
    return parsed ? formatBackstageEntityRef({ ref: parsed }) : trimmed;
  }
  const slash = trimmed.includes("/") ? trimmed : `default/${trimmed}`;
  return `user:${slash}`;
}

/**
 * Build the team sync's groups from the catalog's Group entities. A member ref
 * is resolved to a Checkstack user id by `resolveUserId`; one that resolves to
 * nobody is reported as unresolved and never added. Groups without members are
 * still planned (so an empty group still creates its team).
 */
export function buildTeamGroups({
  entities,
  resolveUserId,
}: {
  entities: readonly BackstageGroupEntity[];
  resolveUserId: (userRef: string) => string | undefined;
}): BackstageTeamGroup[] {
  const groups: BackstageTeamGroup[] = [];
  for (const entity of entities) {
    if (entity.kind.toLowerCase() !== "group") continue;
    const groupRef = `group:${entity.metadata.namespace}/${entity.metadata.name}`;
    const memberUserIds: string[] = [];
    const unresolvedMembers: string[] = [];
    for (const member of groupMemberRefs({ entity })) {
      const userRef = normalizeMemberRef({ ref: member });
      const userId = resolveUserId(userRef);
      if (userId === undefined) unresolvedMembers.push(userRef);
      else memberUserIds.push(userId);
    }
    groups.push({
      groupRef,
      teamName: entity.metadata.title ?? entity.metadata.name,
      memberUserIds: [...new Set(memberUserIds)].toSorted(),
      unresolvedMembers: [...new Set(unresolvedMembers)].toSorted(),
    });
  }
  return groups.toSorted((a, b) => a.groupRef.localeCompare(b.groupRef));
}
