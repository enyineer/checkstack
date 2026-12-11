import { and, eq, inArray, or, sql } from "drizzle-orm";
import { withScopedTransaction, type SafeDatabase } from "@checkstack/backend-api";
import {
  FOLLOW_EVERYTHING,
  decideFollow,
  followClosure,
  isEverything,
  refKey,
  type AlertTypeRecord,
  type AlertTypeSummary,
  type FollowGraph,
  type FollowImportance,
  type FollowRef,
  type FollowSetting,
  type FollowState,
  type FollowStateItem,
  type FollowSubject,
  type FollowDecision,
} from "@checkstack/notification-common";
import * as schema from "./schema";
import type {
  NotificationReadPrincipal,
  NotificationResourceAccessResolver,
} from "./resource-access";

/**
 * Server side of follows: loads the parent graph and the stored settings a
 * decision needs, then runs the pure `decideFollow` from notification-common
 * (the same function the Follow button's state comes from).
 */

type Db = SafeDatabase<typeof schema>;

const EVERYTHING_LABEL = "Everything";
const MAX_GRAPH_DEPTH = 8;

function pairFilter(
  columns: {
    target: Parameters<typeof eq>[0];
    key: Parameters<typeof eq>[0];
  },
  refs: readonly FollowRef[],
) {
  // Exact (target, key) pairs; few dozen at most per decision.
  return or(
    ...refs.map((ref) =>
      and(eq(columns.target, ref.targetTypeId), eq(columns.key, ref.resourceKey)),
    ),
  );
}

/** Stored parent edges of the given nodes, keyed by node. */
async function loadStoredParents({
  db,
  nodes,
}: {
  db: Db;
  nodes: readonly FollowRef[];
}): Promise<Map<string, FollowRef[]>> {
  const out = new Map<string, FollowRef[]>();
  const real = nodes.filter((n) => !isEverything(n));
  if (real.length === 0) return out;
  const rows = await db
    .select()
    .from(schema.notificationResourceParents)
    .where(
      pairFilter(
        {
          target: schema.notificationResourceParents.childTargetTypeId,
          key: schema.notificationResourceParents.childResourceKey,
        },
        real,
      ),
    );
  for (const row of rows) {
    const key = refKey({
      targetTypeId: row.childTargetTypeId,
      resourceKey: row.childResourceKey,
    });
    const list = out.get(key) ?? [];
    list.push({
      targetTypeId: row.parentTargetTypeId,
      resourceKey: row.parentResourceKey,
    });
    out.set(key, list);
  }
  return out;
}

/**
 * The parent graph above some subjects. A subject's `parents`, when given,
 * replace its stored edges; every other node uses stored edges. Loaded level
 * by level, one query per level.
 */
export async function loadFollowGraph({
  db,
  subjects,
}: {
  db: Db;
  subjects: readonly FollowSubject[];
}): Promise<FollowGraph> {
  const parents = new Map<string, FollowRef[]>();
  for (const subject of subjects) {
    if (subject.parents) parents.set(refKey(subject), subject.parents);
  }
  let frontier: FollowRef[] = subjects.flatMap((s) => s.parents ?? [s]);
  for (let depth = 0; depth < MAX_GRAPH_DEPTH && frontier.length > 0; depth++) {
    const unknown = frontier.filter((n) => !parents.has(refKey(n)));
    const unique = [...new Map(unknown.map((n) => [refKey(n), n])).values()];
    const stored = await loadStoredParents({ db, nodes: unique });
    const next: FollowRef[] = [];
    for (const node of unique) {
      const list = stored.get(refKey(node)) ?? [];
      parents.set(refKey(node), list);
      next.push(...list);
    }
    frontier = next;
  }
  return { parentsOf: (ref) => parents.get(refKey(ref)) ?? [] };
}

/** Settings of one user, or of every user, on the given nodes. */
export async function loadFollowSettings({
  db,
  nodes,
  userId,
}: {
  db: Db;
  nodes: readonly FollowRef[];
  userId?: string;
}): Promise<Map<string, Map<string, FollowSetting>>> {
  const byUser = new Map<string, Map<string, FollowSetting>>();
  if (nodes.length === 0) return byUser;
  const nodeFilter = pairFilter(
    {
      target: schema.notificationFollows.targetTypeId,
      key: schema.notificationFollows.resourceKey,
    },
    nodes,
  );
  const rows = await db
    .select()
    .from(schema.notificationFollows)
    .where(
      userId === undefined
        ? nodeFilter
        : and(eq(schema.notificationFollows.userId, userId), nodeFilter),
    );
  for (const row of rows) {
    const map = byUser.get(row.userId) ?? new Map<string, FollowSetting>();
    map.set(refKey(row), {
      mode: row.mode,
      alertTypeIds: row.alertTypeIds,
      minImportance: row.minImportance,
      environmentIds: row.environmentIds,
      includeUnscoped: row.includeUnscoped,
    });
    byUser.set(row.userId, map);
  }
  return byUser;
}

/**
 * Who receives a notification of `alertTypeId` about `about`, and through
 * which subjects (for the read-access check). An empty `about` reaches only
 * followers of everything.
 */
export async function resolveFollowRecipients({
  db,
  alertTypeId,
  about,
  importance,
  environmentId = null,
  excludeUserIds,
  defaultUserIds,
}: {
  db: Db;
  alertTypeId: string;
  about: readonly FollowSubject[];
  importance: FollowImportance;
  /** The notification's environment; null (default) = not tied to one. */
  environmentId?: string | null;
  excludeUserIds?: readonly string[];
  /**
   * Users reached even without a follow: delivered when NO setting of theirs
   * covers the notification on any path (a mute or narrower floor still wins).
   */
  defaultUserIds?: readonly string[];
}): Promise<Map<string, FollowSubject[]>> {
  const subjects: FollowSubject[] = about.length > 0 ? [...about] : [FOLLOW_EVERYTHING];
  const graph = await loadFollowGraph({ db, subjects });
  const nodes = followClosure({ subjects, graph });
  const settings = await loadFollowSettings({ db, nodes });
  const excluded = new Set(excludeUserIds);
  const recipients = new Map<string, FollowSubject[]>();
  const empty = new Map<string, FollowSetting>();
  const users = new Set([...settings.keys(), ...(defaultUserIds ?? [])]);
  const defaults = new Set(defaultUserIds);
  for (const userId of users) {
    if (excluded.has(userId)) continue;
    const userSettings = settings.get(userId) ?? empty;
    const decisions = subjects.map((subject) => ({
      subject,
      result: decideFollow({
        subject,
        graph,
        settingOf: (ref) => userSettings.get(refKey(ref)),
        alertTypeId,
        importance,
        environmentId,
      }).result,
    }));
    let via = decisions.filter((d) => d.result === "deliver").map((d) => d.subject);
    if (via.length === 0 && defaults.has(userId) && decisions.every((d) => d.result === "none")) {
      via = [...subjects];
    }
    if (via.length > 0) recipients.set(userId, via);
  }
  return recipients;
}

/** Display labels of nodes: registered resource names, else follow labels. */
export async function loadLabels({
  db,
  nodes,
}: {
  db: Db;
  nodes: readonly FollowRef[];
}): Promise<Map<string, string>> {
  const labels = new Map<string, string>([[refKey(FOLLOW_EVERYTHING), EVERYTHING_LABEL]]);
  const real = nodes.filter((n) => !isEverything(n));
  if (real.length === 0) return labels;
  const rows = await db
    .select()
    .from(schema.notificationResources)
    .where(
      pairFilter(
        {
          target: schema.notificationResources.targetTypeId,
          key: schema.notificationResources.resourceKey,
        },
        real,
      ),
    );
  for (const row of rows) labels.set(refKey(row), row.displayLabel);
  return labels;
}

/** What one user hears about each item, per applicable alert type. */
export async function computeFollowStates({
  db,
  userId,
  items,
  alertTypes,
}: {
  db: Db;
  userId: string;
  items: readonly FollowStateItem[];
  alertTypes: readonly AlertTypeSummary[];
}): Promise<FollowState[]> {
  if (items.length === 0) return [];
  const graph = await loadFollowGraph({ db, subjects: items });
  const nodes = followClosure({ subjects: items, graph });
  const [settingsByUser, labels] = await Promise.all([
    loadFollowSettings({ db, nodes, userId }),
    loadLabels({ db, nodes }),
  ]);
  const settings = settingsByUser.get(userId) ?? new Map<string, FollowSetting>();
  return items.map((item) => {
    const applicable = alertTypes.filter(
      (t) => isEverything(item) || t.followableOn.includes(item.targetTypeId),
    );
    const own = refKey(item);
    const statesFor = ({
      settingOf,
      environmentId,
    }: {
      settingOf: (ref: FollowRef) => FollowSetting | undefined;
      environmentId?: string | null;
    }) =>
      applicable.map((type) =>
        toAlertTypeState({
          item,
          alertTypeId: type.alertTypeId,
          labels,
          decision: decideFollow({
            subject: item,
            graph,
            settingOf,
            alertTypeId: type.alertTypeId,
            ...(environmentId === undefined ? {} : { environmentId }),
          }),
        }),
      );
    const environmentIds = item.environmentIds;
    return {
      targetTypeId: item.targetTypeId,
      resourceKey: item.resourceKey,
      direct: settings.get(own) ?? null,
      alertTypes: statesFor({ settingOf: (ref) => settings.get(refKey(ref)) }),
      ...(environmentIds && environmentIds.length > 0
        ? {
            // What reaches the user from BROADER follows, per environment
            // (their own setting here ignored): "still reaches you through X".
            inheritedByEnvironment: [...environmentIds, null].map((environmentId) => ({
              environmentId,
              alertTypes: statesFor({
                settingOf: (ref) => (refKey(ref) === own ? undefined : settings.get(refKey(ref))),
                environmentId,
              }),
            })),
          }
        : {}),
    };
  });
}

function toAlertTypeState({
  item,
  alertTypeId,
  decision,
  labels,
}: {
  item: FollowRef;
  alertTypeId: string;
  decision: FollowDecision;
  labels: ReadonlyMap<string, string>;
}): FollowState["alertTypes"][number] {
  if (decision.result === "none") return { alertTypeId, state: "off" };
  const state = decision.result === "deliver" ? "following" : "muted";
  const sameNode = refKey(decision.at) === refKey(item);
  return {
    alertTypeId,
    state,
    ...(sameNode
      ? {}
      : {
          via: {
            ...decision.at,
            label: labels.get(refKey(decision.at)) ?? decision.at.resourceKey,
          },
        }),
  };
}

/**
 * Alert types with the target types each can be followed on: the target
 * types it is about plus every type-level ancestor of those (an incident
 * alert can be followed on a system and on a group).
 */
export function summarizeAlertTypes({
  alertTypes,
  targets,
}: {
  alertTypes: readonly AlertTypeRecord[];
  targets: ReadonlyArray<{ targetTypeId: string; parentTargetTypeId: string | null }>;
}): AlertTypeSummary[] {
  const parentOf = new Map(targets.map((t) => [t.targetTypeId, t.parentTargetTypeId]));
  return alertTypes.map((type) => {
    const followable = new Set<string>();
    for (const start of type.aboutTargetTypeIds) {
      let current: string | null | undefined = start;
      for (let i = 0; current && i < MAX_GRAPH_DEPTH && !followable.has(current); i++) {
        followable.add(current);
        current = parentOf.get(current);
      }
    }
    followable.add(FOLLOW_EVERYTHING.targetTypeId);
    return { ...type, followableOn: [...followable] };
  });
}

export async function loadAlertTypeSummaries({ db }: { db: Db }): Promise<AlertTypeSummary[]> {
  const [types, targets] = await Promise.all([
    db.select().from(schema.alertTypes),
    db
      .select({
        targetTypeId: schema.notificationTargets.targetTypeId,
        parentTargetTypeId: schema.notificationTargets.parentTargetTypeId,
      })
      .from(schema.notificationTargets),
  ]);
  return summarizeAlertTypes({
    alertTypes: types.map((t) => ({
      alertTypeId: t.alertTypeId,
      ownerPlugin: t.ownerPlugin,
      localId: t.localId,
      title: t.displayTitle,
      description: t.displayDescription,
      iconName: t.displayIconName ?? undefined,
      aboutTargetTypeIds: t.aboutTargetTypeIds,
    })),
    targets,
  }).toSorted((a, b) => a.title.localeCompare(b.title));
}

/**
 * Which of a list of follows' alert types are valid on a target type.
 * Returns the unknown or not-followable ids (empty = valid).
 */
export function invalidAlertTypeIds({
  alertTypeIds,
  targetTypeId,
  summaries,
}: {
  alertTypeIds: readonly string[] | null;
  targetTypeId: string;
  summaries: readonly AlertTypeSummary[];
}): string[] {
  if (alertTypeIds === null) return [];
  const byId = new Map(summaries.map((s) => [s.alertTypeId, s]));
  return alertTypeIds.filter((id) => {
    const summary = byId.get(id);
    return !summary || !summary.followableOn.includes(targetTypeId);
  });
}

// ---------------------------------------------------------------------------
// Read access
// ---------------------------------------------------------------------------

/**
 * Keep only recipients who can READ at least one subject they are reached
 * through. A subject whose target type has no resolver is judged by its
 * governed parents (an incident by its systems); with none governed it is
 * readable. Resolver errors fail closed.
 */
export async function filterFollowRecipientsByReadAccess({
  recipients,
  graph,
  resolverFor,
  onError,
}: {
  recipients: ReadonlyMap<string, readonly FollowSubject[]>;
  graph: FollowGraph;
  resolverFor: (targetTypeId: string) => NotificationResourceAccessResolver | undefined;
  onError: (error: unknown) => void;
}): Promise<string[]> {
  const governing = (ref: FollowRef, depth = 0): FollowRef[] | "open" => {
    if (resolverFor(ref.targetTypeId)) return [ref];
    if (depth >= 3) return "open";
    const out: FollowRef[] = [];
    let anyOpen = false;
    const parents = graph.parentsOf(ref);
    if (parents.length === 0) return "open";
    for (const parent of parents) {
      const sub = governing(parent, depth + 1);
      if (sub === "open") anyOpen = true;
      else out.push(...sub);
    }
    return out.length > 0 ? out : anyOpen ? "open" : [];
  };

  // Per user: open (readable) or the governed refs to ask about.
  const asks = new Map<string, FollowRef[]>();
  const allowed = new Set<string>();
  for (const [userId, subjects] of recipients) {
    const refs: FollowRef[] = [];
    for (const subject of subjects) {
      if (isEverything(subject)) {
        allowed.add(userId);
        break;
      }
      const gov = governing(subject);
      if (gov === "open") {
        allowed.add(userId);
        break;
      }
      refs.push(...gov);
    }
    if (!allowed.has(userId)) asks.set(userId, refs);
  }

  // Batch per target type.
  const byTarget = new Map<string, { keys: Set<string>; users: Set<string> }>();
  for (const [userId, refs] of asks) {
    for (const ref of refs) {
      const entry = byTarget.get(ref.targetTypeId) ?? { keys: new Set(), users: new Set() };
      entry.keys.add(ref.resourceKey);
      entry.users.add(userId);
      byTarget.set(ref.targetTypeId, entry);
    }
  }
  for (const [targetTypeId, { keys, users }] of byTarget) {
    const resolver = resolverFor(targetTypeId);
    if (!resolver) continue;
    const principals: NotificationReadPrincipal[] = [...users].map((userId) => ({
      userId,
      userType: "user",
    }));
    let readable: Map<string, Set<string>>;
    try {
      readable = await resolver.filterReadable({
        targetTypeId,
        principals,
        resourceKeys: [...keys],
      });
    } catch (error) {
      onError(error);
      continue;
    }
    for (const userId of users) {
      const mine = readable.get(userId);
      if (!mine) continue;
      const refs = asks.get(userId) ?? [];
      if (refs.some((r) => r.targetTypeId === targetTypeId && mine.has(r.resourceKey))) {
        allowed.add(userId);
      }
    }
  }
  return [...recipients.keys()].filter((userId) => allowed.has(userId));
}

// ---------------------------------------------------------------------------
// Registration + one-time conversion of old subscriptions
// ---------------------------------------------------------------------------

export class AlertTypeTargetNotRegisteredError extends Error {
  constructor({ targetTypeId, alertTypeId }: { targetTypeId: string; alertTypeId: string }) {
    super(
      `Target type ${targetTypeId} is not registered (needed by alert type ${alertTypeId}). The plugin that owns the target must register it on notificationFollowExtensionPoint.`,
    );
    this.name = "AlertTypeTargetNotRegisteredError";
  }
}

/**
 * Store an alert type, then turn subscribers of each old subscription spec
 * it replaces into followers, once. The claim row and the follows are
 * written in one transaction, so two pods cannot both convert.
 */
export async function persistAlertType({
  db,
  record,
}: {
  db: Db;
  record: AlertTypeRecord;
}): Promise<{ migratedFollows: number }> {
  const known = await db
    .select({ targetTypeId: schema.notificationTargets.targetTypeId })
    .from(schema.notificationTargets)
    .where(inArray(schema.notificationTargets.targetTypeId, record.aboutTargetTypeIds));
  const knownIds = new Set(known.map((k) => k.targetTypeId));
  const missing = record.aboutTargetTypeIds.find((id) => !knownIds.has(id));
  if (missing) {
    throw new AlertTypeTargetNotRegisteredError({
      targetTypeId: missing,
      alertTypeId: record.alertTypeId,
    });
  }

  const values = {
    ownerPlugin: record.ownerPlugin,
    localId: record.localId,
    displayTitle: record.title,
    displayDescription: record.description,
    displayIconName: record.iconName ?? null,
    aboutTargetTypeIds: record.aboutTargetTypeIds,
  };
  await db
    .insert(schema.alertTypes)
    .values({ alertTypeId: record.alertTypeId, ...values })
    .onConflictDoUpdate({ target: [schema.alertTypes.alertTypeId], set: values });

  let migratedFollows = 0;
  for (const local of record.replacesSpecLocalIds ?? []) {
    migratedFollows += await convertLegacySpec({
      db,
      alertTypeId: record.alertTypeId,
      legacySpecId: `${record.ownerPlugin}.${local}`,
    });
  }
  return { migratedFollows };
}

async function convertLegacySpec({
  db,
  alertTypeId,
  legacySpecId,
}: {
  db: Db;
  alertTypeId: string;
  legacySpecId: string;
}): Promise<number> {
  return withScopedTransaction(db, async (tx) => {
    const claimed = await tx
      .insert(schema.followMigrations)
      .values({ legacySpecId, alertTypeId, migratedFollows: 0 })
      .onConflictDoNothing()
      .returning({ id: schema.followMigrations.legacySpecId });
    if (claimed.length === 0) return 0;

    const [spec] = await tx
      .select({ targetTypeId: schema.subscriptionSpecs.targetTypeId })
      .from(schema.subscriptionSpecs)
      .where(eq(schema.subscriptionSpecs.specId, legacySpecId))
      .limit(1);
    if (!spec) return 0;

    const prefix = `${legacySpecId}.`;
    const subs = await tx
      .select({
        userId: schema.notificationSubscriptions.userId,
        groupId: schema.notificationSubscriptions.groupId,
      })
      .from(schema.notificationSubscriptions)
      // An exact prefix compare: LIKE would treat `_` / `%` in a spec id as
      // wildcards and convert another spec's subscribers.
      .where(
        sql`left(${schema.notificationSubscriptions.groupId}, ${prefix.length}) = ${prefix}`,
      );

    let count = 0;
    for (const sub of subs) {
      const resourceKey = sub.groupId.slice(prefix.length);
      if (!resourceKey) continue;
      await tx
        .insert(schema.notificationFollows)
        .values({
          userId: sub.userId,
          targetTypeId: spec.targetTypeId,
          resourceKey,
          mode: "follow",
          alertTypeIds: [alertTypeId],
          minImportance: "info",
        })
        .onConflictDoUpdate({
          target: [
            schema.notificationFollows.userId,
            schema.notificationFollows.targetTypeId,
            schema.notificationFollows.resourceKey,
          ],
          // Merge: NULL (all) stays all; otherwise add this alert type once.
          set: {
            alertTypeIds: sql`
              CASE WHEN ${schema.notificationFollows.alertTypeIds} IS NULL THEN NULL
                            WHEN ${alertTypeId}::text = ANY(${schema.notificationFollows.alertTypeIds}) THEN ${schema.notificationFollows.alertTypeIds}
                            ELSE array_append(${schema.notificationFollows.alertTypeIds}, ${alertTypeId}::text) END
            `,
          },
          // A mute the user already set wins: never widen it.
          setWhere: eq(schema.notificationFollows.mode, "follow"),
        });
      count++;
    }
    await tx
      .update(schema.followMigrations)
      .set({ migratedFollows: count })
      .where(eq(schema.followMigrations.legacySpecId, legacySpecId));
    return count;
  });
}
