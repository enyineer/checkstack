import { countLabel } from "@checkstack/common";
import { z } from "zod";

import { normalizeGroupRef } from "./team-fields";
import { backstageEntityRefSchema, canonicalBackstageRef, clippedText } from "./entity-ref";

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
  /** A line people read, e.g. "Update team Payments: 2 members to add, 1 to remove". */
  summary: z.string().min(1).max(500),
});
export type TeamSyncPlanEntry = z.infer<typeof teamSyncPlanEntrySchema>;

/** A team the import manages that no current group belongs to. */
export const orphanTeamSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(200),
});
export type OrphanTeam = z.infer<typeof orphanTeamSchema>;

/** What a team sync would do. */
export const teamSyncPlanSchema = z.object({
  teams: z.array(teamSyncPlanEntrySchema),
  /** Teams the import manages that no current group maps to. */
  orphanTeams: z.array(orphanTeamSchema),
  /** A line people read, e.g. "2 teams, 3 members to add, 1 to remove". */
  summary: z.string().min(1).max(500),
});
export type TeamSyncPlan = z.infer<typeof teamSyncPlanSchema>;

/**
 * Names one previewed plan of one provider. It is a fingerprint of the
 * provider and of everything the plan would do, so every pod computes the same
 * one and nothing has to be stored: applying needs the id of the preview the
 * person saw, and is refused when the plan is another one by now.
 */
export const teamSyncPreviewIdSchema = z.string().min(1).max(128);

/** The answer of `previewTeamSync`: the plan and the id to apply it with. */
export const teamSyncPreviewSchema = teamSyncPlanSchema.extend({
  previewId: teamSyncPreviewIdSchema,
});
export type TeamSyncPreview = z.infer<typeof teamSyncPreviewSchema>;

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
  orphanTeams: z.array(orphanTeamSchema),
  /** Backstage members that resolved to no Checkstack account (never added). */
  unresolvedMembers: z.array(unresolvedTeamMemberSchema),
});
export type TeamSyncApplyResult = z.infer<typeof teamSyncApplyResultSchema>;

/** Options the import config carries into the sync. */
export interface TeamSyncOptions {
  /** Create one team per group (default on); off means everyone goes to the fallback, if there is one. */
  createTeamPerGroup: boolean;
  /** Team of the groups that have none, when per-group teams are off. */
  fallbackTeamId?: string;
  /** Admin mapping from a Backstage group ref to an existing Checkstack team id. */
  groupTeamMap?: Record<string, string>;
}

/** Team names compare trimmed and case-insensitively: "Platform" and "platform " are one team. */
function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** "2 members to add, 1 to remove". */
function membersText({ add, remove }: { add: number; remove: number }): string {
  return `${countLabel({ count: add, singular: "member" })} to add, ${remove} to remove`;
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
  const mapping = Object.fromEntries(
    Object.entries(options.groupTeamMap ?? {}).map(([ref, teamId]) => [
      normalizeGroupRef({ ref }),
      teamId,
    ]),
  );

  const targets: Array<{
    group: BackstageTeamGroup;
    existing: CheckstackTeam | undefined;
    mappingSource: TeamSyncPlanEntry["mappingSource"];
  }> = [];
  for (const group of groups) {
    const mappedId = mapping[group.groupRef];
    let existing = mappedId === undefined ? undefined : teamsById.get(mappedId);
    let mappingSource: TeamSyncPlanEntry["mappingSource"] =
      existing === undefined ? "new" : "map";
    if (existing === undefined && options.createTeamPerGroup) {
      // The stable key first: the team this exact group already created.
      existing =
        teamsByGroupRef.get(group.groupRef) ?? teamsByName.get(nameKey(group.teamName));
      if (existing !== undefined) mappingSource = "name";
    }
    if (existing === undefined && !options.createTeamPerGroup) {
      existing =
        options.fallbackTeamId === undefined ? undefined : teamsById.get(options.fallbackTeamId);
      // No team per group and no fallback: nothing is created for this group.
      if (existing === undefined) continue;
      mappingSource = "fallback";
    }
    targets.push({ group, existing, mappingSource });
  }

  // Several groups may share one team (the fallback, or one mapped team): its
  // members are the members of ALL of them, or each group would remove the
  // people of the others.
  const desiredByTeam = new Map<string, Set<string>>();
  for (const { group, existing } of targets) {
    if (existing === undefined) continue;
    const desired = desiredByTeam.get(existing.id) ?? new Set<string>();
    for (const userId of group.memberUserIds) desired.add(userId);
    desiredByTeam.set(existing.id, desired);
  }

  const targetedTeamIds = new Set<string>();
  const planned = new Set<string>();
  const entries: TeamSyncPlanEntry[] = targets.map(({ group, existing, mappingSource }) => {
    const present = new Set(existing?.members.map((member) => member.userId));
    const addMembers = [...new Set(group.memberUserIds)]
      .filter((userId) => !present.has(userId))
      .filter((userId) => existing === undefined || !planned.has(`${existing.id} ${userId}`))
      .toSorted();
    let removeMembers: string[] = [];
    if (existing !== undefined) {
      for (const userId of addMembers) planned.add(`${existing.id} ${userId}`);
      // Only a member the import added is removed; a manual member stays even if
      // no group lists them any more. The first group of a team removes them.
      if (!targetedTeamIds.has(existing.id)) {
        const desired = desiredByTeam.get(existing.id);
        removeMembers = existing.members
          .filter((member) => member.source === "backstage" && !desired?.has(member.userId))
          .map((member) => member.userId)
          .toSorted();
      }
      targetedTeamIds.add(existing.id);
    }
    const teamName = existing?.name ?? group.teamName;
    return {
      groupRef: group.groupRef,
      teamName,
      ...(existing === undefined ? {} : { teamId: existing.id }),
      action: existing === undefined ? "create" : "update",
      mappingSource,
      ...(mappingSource === "map" && existing !== undefined ? { mappedTeamId: existing.id } : {}),
      addMembers,
      removeMembers,
      unresolvedMembers: group.unresolvedMembers,
      summary: `${existing === undefined ? "Create" : "Update"} team ${teamName}: ${membersText({ add: addMembers.length, remove: removeMembers.length })}`,
    };
  });

  const orphanTeams = teams
    .filter((team) => team.managedByBackstage && !targetedTeamIds.has(team.id))
    .map((team) => ({ id: team.id, name: team.name }))
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const summary = [
    countLabel({ count: entries.length, singular: "team" }),
    membersText({
      add: entries.reduce((sum, entry) => sum + entry.addMembers.length, 0),
      remove: entries.reduce((sum, entry) => sum + entry.removeMembers.length, 0),
    }),
    ...(orphanTeams.length > 0
      ? [`${countLabel({ count: orphanTeams.length, singular: "team" })} no longer in Backstage`]
      : []),
  ].join(", ");

  return { teams: entries, orphanTeams, summary };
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
    title: clippedText({ max: 200 }),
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
  return canonicalBackstageRef({ ref, kind: "user" });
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
    const groupRef = normalizeGroupRef({
      ref: `${entity.metadata.namespace}/${entity.metadata.name}`,
    });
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
      teamName: entity.metadata.title ?? entity.metadata.name.slice(0, 200),
      memberUserIds: [...new Set(memberUserIds)].toSorted(),
      unresolvedMembers: [...new Set(unresolvedMembers)].toSorted(),
    });
  }
  return groups.toSorted((a, b) => a.groupRef.localeCompare(b.groupRef));
}

/**
 * The Checkstack team that owns the systems of a Backstage owner, by the rules
 * of the provider's settings: the team the admin chose for the group, the team
 * the team sync made for it, else the team for everything else.
 *
 * `undefined`: nobody owns them now. That is also the answer for a group the
 * team sync will still make a team for, so its systems wait for that team
 * instead of going to the wrong one.
 */
export function ownerTeamOf({
  owner,
  namespace,
  defaultOwnerGroup,
  groupRefs,
  managedTeams,
  teamIds,
  options,
}: {
  /** `spec.owner` of the entity. */
  owner: string | undefined;
  /** The entity's namespace, which an owner without one means. */
  namespace: string;
  /** The group that counts as the owner of an entity that names none. */
  defaultOwnerGroup: string | undefined;
  /** The canonical refs of the groups the catalog has. */
  groupRefs: ReadonlySet<string>;
  /** Canonical group ref to the team the sync made or adopted for it. */
  managedTeams: ReadonlyMap<string, string>;
  /** The teams there are: a deleted team owns nothing. */
  teamIds: ReadonlySet<string>;
  options: TeamSyncOptions;
}): string | undefined {
  const existing = (id: string | undefined) =>
    id !== undefined && teamIds.has(id) ? id : undefined;
  const groupRef = owner?.trim()
    ? canonicalBackstageRef({ ref: owner, kind: "group", namespace })
    : normalizeGroupRef({ ref: defaultOwnerGroup ?? "" });
  const mapped = Object.entries(options.groupTeamMap ?? {}).find(
    ([ref]) => normalizeGroupRef({ ref }) === groupRef,
  )?.[1];
  const team = existing(mapped);
  if (team !== undefined) return team;
  if (options.createTeamPerGroup) {
    const synced = existing(managedTeams.get(groupRef));
    if (synced !== undefined || groupRefs.has(groupRef)) return synced;
  }
  return existing(options.fallbackTeamId);
}
