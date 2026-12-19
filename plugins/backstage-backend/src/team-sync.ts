import {
  buildTeamGroups,
  normalizeMemberRef,
  planTeamSync,
  type BackstageGroupEntity,
  groupMemberRefs,
  type CheckstackTeam,
  type TeamSyncOptions,
  type TeamSyncPlan,
  type UnresolvedTeamMember,
} from "@checkstack/backstage-common";

import type { BackstageTeamSyncStore, ManagedTeam } from "./team-sync-store";

/**
 * The team sync (plan v2, decision 3): map Backstage owner groups to Checkstack
 * teams and keep their membership in step, without a database or a network in
 * the decision itself. The plan is the pure `planTeamSync`; this service loads
 * its inputs (the managed teams and their members, the catalog groups and the
 * Backstage-user-to-Checkstack-user resolution) and applies the confirmed plan.
 *
 * A member is removed ONLY when the import added it (recorded in the store);
 * a member a person added by hand is never removed. The ports are injected, so
 * the service is unit-testable without Postgres or the auth plugin.
 */

/** The auth calls the sync needs (the AuthApi client satisfies it). */
export interface TeamSyncAuthPort {
  listTeams(): Promise<Array<{ id: string; name: string }>>;
  /** The user ids of a team's members. */
  getTeamMembers(teamId: string): Promise<string[]>;
  createTeam(args: { name: string }): Promise<string>;
  addUserToTeam(args: { teamId: string; userId: string }): Promise<void>;
  removeUserFromTeam(args: { teamId: string; userId: string }): Promise<void>;
}

/** The catalog + identity calls the sync needs. */
export interface TeamSyncCatalogPort {
  /** The catalog's Group entities of an import provider. */
  listGroups(providerId: string): Promise<BackstageGroupEntity[]>;
  /** Resolve Backstage user refs to Checkstack user ids (unresolved omitted). */
  resolveUserIds(userRefs: readonly string[]): Promise<Map<string, string>>;
}

/** What an applied sync did. */
export interface TeamSyncApplyResult {
  created: number;
  updated: number;
  added: number;
  removed: number;
  orphanTeamIds: string[];
  unresolvedMembers: UnresolvedTeamMember[];
}

/**
 * The details of one `team-sync-applied` identity-audit entry. Shared by the
 * manual apply (the acting admin) and the automatic post-sync hook (the
 * `service:backstage` actor), so both paths audit identically.
 */
export function teamSyncAuditDetails({
  providerId,
  result,
}: {
  providerId: string;
  result: TeamSyncApplyResult;
}): Record<string, unknown> {
  return {
    providerId,
    created: result.created,
    updated: result.updated,
    added: result.added,
    removed: result.removed,
    orphanTeamIds: result.orphanTeamIds,
    unresolvedMembers: result.unresolvedMembers,
    detail: `Applied the Backstage team sync for provider ${providerId}: ${result.created} created, ${result.updated} updated, +${result.added}/-${result.removed} members.`,
  };
}

/**
 * The Checkstack teams the plan reads: every team the import manages (bound to
 * its group ref) plus any other team whose name a group would claim, so an
 * existing hand-made "Payments" is ADOPTED instead of duplicated. Members are
 * loaded only for those candidates, not for every team of the instance.
 */
export async function loadCheckstackTeams({
  store,
  auth,
  managed,
  wantedTeamNames,
}: {
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  managed: readonly ManagedTeam[];
  wantedTeamNames: readonly string[];
}): Promise<CheckstackTeam[]> {
  const all = await auth.listTeams();
  const managedById = new Map(managed.map((team) => [team.teamId, team]));
  const wanted = new Set(wantedTeamNames.map((name) => normalizeTeamName(name)));
  const candidates = all.filter(
    (team) => managedById.has(team.id) || wanted.has(normalizeTeamName(team.name)),
  );
  const added = await store.listAddedMembers(
    candidates.filter((team) => managedById.has(team.id)).map((team) => team.id),
  );
  const teams: CheckstackTeam[] = [];
  for (const team of candidates) {
    const link = managedById.get(team.id);
    const memberIds = await auth.getTeamMembers(team.id);
    const addedSet = new Set(added.get(team.id));
    teams.push({
      id: team.id,
      name: team.name,
      managedByBackstage: link !== undefined,
      ...(link === undefined ? {} : { groupRef: link.groupRef }),
      members: memberIds.map((userId) => ({
        userId,
        source: addedSet.has(userId) ? "backstage" : "manual",
      })),
    });
  }
  return teams;
}

/** Team names compare trimmed and case-insensitively. */
function normalizeTeamName(name: string): string {
  return name.trim().toLowerCase();
}

/** Every member ref named by a set of groups, normalized for one resolution call. */
function memberRefsOf(groups: readonly BackstageGroupEntity[]): string[] {
  const refs = new Set<string>();
  for (const group of groups) {
    for (const member of groupMemberRefs({ entity: group })) refs.add(normalizeMemberRef({ ref: member }));
  }
  return [...refs];
}

/**
 * Plan a team sync without writing anything: read the catalog groups and the
 * managed teams, resolve the group members to Checkstack users and produce the
 * create/update/add/remove plan (see `planTeamSync`).
 */
export async function previewTeamSync({
  store,
  auth,
  catalog,
  providerId,
  options,
}: {
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  catalog: TeamSyncCatalogPort;
  providerId: string;
  options: TeamSyncOptions;
}): Promise<TeamSyncPlan> {
  const managed = await store.listManaged(providerId);
  const entities = await catalog.listGroups(providerId);
  const resolved = await catalog.resolveUserIds(memberRefsOf(entities));
  const groups = buildTeamGroups({
    entities,
    resolveUserId: (userRef) => resolved.get(userRef),
  });
  const teams = await loadCheckstackTeams({
    store,
    auth,
    managed,
    wantedTeamNames: groups.map((group) => group.teamName),
  });
  return planTeamSync({ groups, teams, options });
}

/**
 * Serializes the applies of one provider across every pod (a Postgres advisory
 * lock in production). Two concurrent applies would otherwise both see "no team
 * for this group yet" and both create one.
 */
export interface TeamSyncLockPort {
  withLock<T>(args: { key: string; fn: () => Promise<T> }): Promise<T>;
}

/** The lock key one provider's applies serialize on. */
export function teamSyncLockKey({ providerId }: { providerId: string }): string {
  return `backstage.team-sync:${providerId}`;
}

/**
 * Apply a confirmed plan, ONLY ever called from an explicit admin action (never
 * from a catalog sync). Idempotent: under the provider's lock each entry is
 * re-resolved against the CURRENT state (the team already bound to the group,
 * then an existing team of that name) and a team is created only when neither
 * exists, so repeated or concurrent applies never duplicate a team. Adds the
 * planned members and removes the ones the import itself added (recorded in the
 * store); a manually added member is never removed. Orphan teams are reported,
 * never deleted, so an admin decides.
 */
export async function applyTeamSync({
  plan,
  store,
  auth,
  lock,
  providerId,
}: {
  plan: TeamSyncPlan;
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  lock: TeamSyncLockPort;
  providerId: string;
}): Promise<TeamSyncApplyResult> {
  return lock.withLock({
    key: teamSyncLockKey({ providerId }),
    fn: () => applyUnderLock({ plan, store, auth, providerId }),
  });
}

async function applyUnderLock({
  plan,
  store,
  auth,
  providerId,
}: {
  plan: TeamSyncPlan;
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  providerId: string;
}): Promise<TeamSyncApplyResult> {
  const result: TeamSyncApplyResult = {
    created: 0,
    updated: 0,
    added: 0,
    removed: 0,
    orphanTeamIds: plan.orphanTeamIds,
    unresolvedMembers: plan.teams.flatMap((entry) =>
      entry.unresolvedMembers.map((userRef) => ({ teamName: entry.teamName, userRef })),
    ),
  };
  const managedRows = await store.listManaged(providerId);
  const managedByRef = new Map(managedRows.map((team) => [team.groupRef, team.teamId]));
  const current = await auth.listTeams();
  for (const entry of plan.teams) {
    let teamId = entry.teamId;
    if (teamId === undefined) {
      // The plan said "create": re-check, another apply may have won the race.
      teamId =
        managedByRef.get(entry.groupRef) ??
        current.find(
          (team) => normalizeTeamName(team.name) === normalizeTeamName(entry.teamName),
        )?.id;
    }
    if (teamId === undefined) {
      teamId = await auth.createTeam({ name: entry.teamName });
      current.push({ id: teamId, name: entry.teamName });
      result.created += 1;
    } else {
      result.updated += 1;
    }
    managedByRef.set(entry.groupRef, teamId);
    await store.markManaged({
      teamId,
      providerId,
      groupRef: entry.groupRef,
      teamName: entry.teamName,
    });
    for (const userId of entry.addMembers) {
      await auth.addUserToTeam({ teamId, userId });
      await store.recordAddedMember({ teamId, userId });
      result.added += 1;
    }
    for (const userId of entry.removeMembers) {
      await auth.removeUserFromTeam({ teamId, userId });
      await store.removeAddedMember({ teamId, userId });
      result.removed += 1;
    }
  }
  return result;
}
