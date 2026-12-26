import { createHash } from "node:crypto";

import { ORPCError } from "@orpc/server";
import {
  buildTeamGroups,
  normalizeMemberRef,
  planTeamSync,
  type BackstageGroupEntity,
  groupMemberRefs,
  type CheckstackTeam,
  type TeamSyncOptions,
  type TeamSyncApplyResult,
  type TeamSyncPlan,
  type TeamSyncPreview,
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

/**
 * The details of one `team-sync-applied` identity-audit entry, written when an
 * admin applies the plan. A catalog sync never applies it.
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
    orphanTeamIds: result.orphanTeams.map((team) => team.id),
    unresolvedMembers: result.unresolvedMembers,
    detail: `Applied the Backstage team sync for provider ${providerId}: ${result.created} created, ${result.updated} updated, +${result.added}/-${result.removed} members.`,
  };
}

/**
 * The Checkstack teams the plan reads: every team the import manages (bound to
 * its group ref), any other team whose name a group would claim, so an existing
 * hand-made "Payments" is ADOPTED instead of duplicated, and the teams an admin
 * picked in the provider's settings, whatever their name. Members are
 * loaded only for those candidates, not for every team of the instance.
 */
export async function loadCheckstackTeams({
  store,
  auth,
  managed,
  wantedTeamNames,
  chosenTeamIds,
}: {
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  managed: readonly ManagedTeam[];
  wantedTeamNames: readonly string[];
  /** The fallback team and the teams of the group-to-team list. */
  chosenTeamIds: ReadonlySet<string>;
}): Promise<CheckstackTeam[]> {
  const all = await auth.listTeams();
  const managedById = new Map(managed.map((team) => [team.teamId, team]));
  const wanted = new Set(wantedTeamNames.map((name) => normalizeTeamName(name)));
  const candidates = all.filter(
    (team) =>
      managedById.has(team.id) ||
      chosenTeamIds.has(team.id) ||
      wanted.has(normalizeTeamName(team.name)),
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
 * The id of a plan: the same provider and the same changes give the same id on
 * every pod, so no preview has to be kept anywhere.
 */
export function teamSyncPreviewId({
  providerId,
  plan,
}: {
  providerId: string;
  plan: TeamSyncPlan;
}): string {
  const changes = plan.teams.map((entry) => [
    entry.groupRef,
    entry.action,
    entry.teamId ?? null,
    entry.teamName,
    entry.addMembers,
    entry.removeMembers,
  ]);
  return createHash("sha256")
    .update(JSON.stringify([providerId, changes, plan.orphanTeams.map((team) => team.id)]))
    .digest("hex");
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
}): Promise<TeamSyncPreview> {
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
    chosenTeamIds: new Set([
      ...Object.values(options.groupTeamMap ?? {}),
      ...(options.fallbackTeamId === undefined ? [] : [options.fallbackTeamId]),
    ]),
  });
  const plan = planTeamSync({ groups, teams, options });
  return { ...plan, previewId: teamSyncPreviewId({ providerId, plan }) };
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
 * Apply the plan a person confirmed, ONLY ever called from an explicit admin
 * action (never from a catalog sync). Under the provider's lock it plans again
 * and compares: when the plan is not the previewed one (another provider was
 * previewed, the catalog or a team changed, another apply was faster), nothing
 * is written and the caller previews again. So what happens is always what was
 * on screen, and concurrent applies never duplicate a team.
 *
 * Adds the planned members and removes the ones the import itself added
 * (recorded in the store); a manually added member is never removed. Teams that
 * lost their group are reported, never deleted, so an admin decides.
 */
export async function applyTeamSync({
  previewId,
  store,
  auth,
  catalog,
  lock,
  providerId,
  loadOptions,
}: {
  previewId: string;
  store: BackstageTeamSyncStore;
  auth: TeamSyncAuthPort;
  catalog: TeamSyncCatalogPort;
  lock: TeamSyncLockPort;
  providerId: string;
  loadOptions: () => Promise<TeamSyncOptions>;
}): Promise<TeamSyncApplyResult> {
  return lock.withLock({
    key: teamSyncLockKey({ providerId }),
    fn: async () => {
      const plan = await previewTeamSync({
        store,
        auth,
        catalog,
        providerId,
        options: await loadOptions(),
      });
      if (plan.previewId !== previewId) {
        throw new ORPCError("CONFLICT", {
          message:
            "The teams have changed since this preview, so nothing was applied. Preview the team sync again.",
        });
      }
      return applyUnderLock({ plan, store, auth, providerId });
    },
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
    orphanTeams: plan.orphanTeams,
    unresolvedMembers: plan.teams.flatMap((entry) =>
      entry.unresolvedMembers.map((userRef) => ({ teamName: entry.teamName, userRef })),
    ),
  };
  // Two groups with one name share the team the first of them creates.
  const createdByName = new Map<string, string>();
  for (const entry of plan.teams) {
    const nameKey = normalizeTeamName(entry.teamName);
    let teamId = entry.teamId ?? createdByName.get(nameKey);
    if (teamId === undefined) {
      teamId = await auth.createTeam({ name: entry.teamName });
      createdByName.set(nameKey, teamId);
      result.created += 1;
    } else {
      result.updated += 1;
    }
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
