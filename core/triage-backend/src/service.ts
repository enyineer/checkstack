import { FOLLOW_UP_SOURCE_ID, deriveFollowUpTasks } from "./follow-ups";
import type { AuthUser } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import {
  MAX_SNOOZE_MS,
  type GetIssueCountOutput,
  type GetIssuesInput,
  type GetIssuesOutput,
  type GetMyTasksOutput,
  type TriageAcknowledgement,
  type TriageIssue,
  type TriageIssueDraft,
  type TriageScope,
  type TriageTask,
  type GetWallInput,
  type SearchWallLinkSystemsOutput,
  WALL_LINK_SYSTEM_PAGE_SIZE,
  type HomeWallLinkScope,
  type WallSnapshot,
} from "@checkstack/triage-common";
import {
  buildGroups,
  computeSystemIssues,
  countGroups,
  filterByEnvironment,
  fingerprintOf,
  isEscalation,
  type SourceDrafts,
  type SystemDescription,
} from "./aggregate";
import type { TriageAckStore } from "./ack-store";
import {
  filterAccessibleIds,
  gateSources,
  type SystemAccessResolver,
} from "./gate";
import type { TriageTimeline, TriageTimelineWindow } from "./extension-points";
import {
  buildWallSnapshot,
  planWallWindow,
  selectWallSystems,
} from "./wall";
import { draftsFromLegacyMap } from "./legacy";
import { pageSystemOptions } from "./wall-links";
import type { TriageRegistry } from "./registry";

/** Default freshness ceiling of a cached source result. */
export const SOURCE_CACHE_TTL_MS = 15_000;

/**
 * The per-source global result cache. Backed by the SHARED platform cache in
 * production (`createCachedScope`), so every pod reads and evicts the same
 * entry (optimization.md / state-and-scale.md).
 */
export interface TriageSourceCache {
  read(args: {
    sourceId: string;
    ttlMs: number;
    load: () => Promise<TriageIssueDraft[]>;
  }): Promise<TriageIssueDraft[]>;
  evict(args: { sourceId: string }): Promise<void>;
}

export class TriageInputError extends Error {}

export interface TriageService {
  getIssues(args: {
    principal: AuthUser;
    input: GetIssuesInput;
  }): Promise<GetIssuesOutput>;
  getIssueCount(args: {
    principal: AuthUser;
    scope?: TriageScope;
  }): Promise<GetIssueCountOutput>;
  acknowledge(args: {
    userId: string;
    userName: string;
    systemId: string;
    note: string | null;
  }): Promise<TriageAcknowledgement>;
  unacknowledge(args: { systemId: string }): Promise<void>;
  snooze(args: {
    userId: string;
    systemId: string;
    until: Date;
  }): Promise<{ snoozedUntil: string }>;
  unsnooze(args: { userId: string; systemId: string }): Promise<void>;
  getMyTasks(args: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
  }): Promise<GetMyTasksOutput>;
  /** A source reported a change: evict its cache entry and signal clients. */
  notifyChanged(args: { sourceId: string; systemIds?: string[] }): Promise<void>;
  /** Delete a user's personal state (user deleted). */
  forgetUser(args: { userId: string }): Promise<void>;
  /** The signed-in wall screen: the caller's scope, gated like `getIssues`. */
  getWall(args: { principal: AuthUser; input: GetWallInput }): Promise<WallSnapshot>;
  /**
   * The TRUSTED wall reader behind a wall link: the frozen scope read with
   * service access, reduced to the public-safe snapshot (opaque tile keys).
   */
  getTrustedWall(args: {
    title: string;
    scope: HomeWallLinkScope;
    environmentId: string | null;
    /** Narrow the scope's systems to these (the creator's current view). */
    restrictSystemIds?: ReadonlySet<string> | null;
  }): Promise<WallSnapshot>;
  /** One page of the systems the caller may put on a wall link, by name. */
  searchWallLinkSystems(args: {
    principal: AuthUser;
    query?: string;
    limit?: number;
    offset?: number;
  }): Promise<SearchWallLinkSystemsOutput>;
  /** A system was deleted: drop its acknowledgement and every snooze of it. */
  forgetSystem(args: { systemId: string }): Promise<void>;
  /**
   * Periodic housekeeping of shared state: expired snoozes and acknowledgements
   * that no longer apply (system recovered or escalated). Idempotent, safe on
   * any pod.
   */
  sweepStaleState(): Promise<{ snoozes: number; acks: number }>;
  /** Systems the principal can read, or `null` when the directory cannot tell. */
  readableSystemIds(args: { principal: AuthUser }): Promise<Set<string> | null>;
}

/** Header label of a signed-in wall per scope. */
const WALL_SCOPE_TITLES: Readonly<Record<TriageScope, string>> = {
  starred: "Starred",
  teams: "My teams",
  all: "All systems",
};

/** The trusted principal of the wall-link reader (holds every rule, like any service call). */
const TRUSTED_WALL_PRINCIPAL: AuthUser = { type: "service", pluginId: "triage" };

interface Collected {
  globalSources: SourceDrafts[];
  gatedSources: SourceDrafts[];
  checkedSources: string[];
  inaccessibleSources: string[];
  failedSources: string[];
  /** True when every global source read succeeded and there is no legacy source. */
  globalComplete: boolean;
}

/** Per-system descriptor of an issue set (for acknowledgement fingerprints). */
const fingerprintsOf = (
  bySystem: ReadonlyMap<string, readonly TriageIssue[]>,
): Map<string, string> =>
  new Map(
    [...bySystem.entries()].map(([systemId, issues]) => [
      systemId,
      fingerprintOf({ issues }),
    ]),
  );

export function createTriageService({
  registry,
  cache,
  store,
  resolver,
  emitChanged,
  logger,
  now = () => new Date(),
}: {
  registry: TriageRegistry;
  cache: TriageSourceCache;
  store: TriageAckStore;
  resolver: SystemAccessResolver;
  /** Debounced `TRIAGE_ISSUES_CHANGED` broadcast. */
  emitChanged: (args: { systemIds?: string[] }) => void;
  logger: { warn(message: string): void };
  now?: () => Date;
}): TriageService {
  const readGlobal = async (): Promise<{
    ok: Array<SourceDrafts & { source: (typeof registry.sources)[number] }>;
    failed: string[];
  }> => {
    const sources = registry.sources;
    const settled = await Promise.allSettled(
      sources.map((source) =>
        cache.read({
          sourceId: source.sourceId,
          ttlMs: source.cacheTtlMs ?? SOURCE_CACHE_TTL_MS,
          load: () => source.readAll(),
        }),
      ),
    );
    const ok: Array<SourceDrafts & { source: (typeof sources)[number] }> = [];
    const failed: string[] = [];
    for (const [index, result] of settled.entries()) {
      const source = sources[index];
      if (result.status === "fulfilled") {
        ok.push({
          sourceId: source.sourceId,
          kind: source.kind,
          drafts: result.value,
          source,
        });
      } else {
        failed.push(source.sourceId);
        logger.warn(
          `[triage] source ${source.sourceId} failed: ${extractErrorMessage(result.reason)}`,
        );
      }
    }
    return { ok, failed };
  };

  const collect = async ({
    principal,
  }: {
    principal: AuthUser;
  }): Promise<Collected> => {
    const [{ ok, failed }, legacySettled] = await Promise.all([
      readGlobal(),
      Promise.allSettled(registry.legacy.map((c) => c.read({ principal }))),
    ]);

    const checkedSources: string[] = [];
    const inaccessibleSources: string[] = [];
    const failedSources = [...failed];
    const gatedSources: SourceDrafts[] = [];

    const gated = await gateSources({
      principal,
      resolver,
      inputs: ok.map(({ sourceId, drafts, source }) => ({
        sourceId,
        drafts: [...drafts],
        accessRule: source.accessRule,
        resourceType: source.resourceType,
      })),
    });
    for (const [index, result] of gated.entries()) {
      if (result.accessible) {
        checkedSources.push(result.sourceId);
        gatedSources.push({
          sourceId: result.sourceId,
          kind: ok[index].kind,
          drafts: result.drafts,
        });
      } else {
        inaccessibleSources.push(result.sourceId);
      }
    }

    for (const [index, result] of legacySettled.entries()) {
      const { sourceId } = registry.legacy[index];
      if (result.status !== "fulfilled") {
        failedSources.push(sourceId);
        continue;
      }
      if (!result.value.accessible) {
        inaccessibleSources.push(sourceId);
        continue;
      }
      checkedSources.push(sourceId);
      gatedSources.push({
        sourceId,
        kind: "other",
        drafts: draftsFromLegacyMap({ signals: result.value.signals }),
      });
    }

    return {
      globalSources: ok.map(({ sourceId, kind, drafts }) => ({
        sourceId,
        kind,
        drafts,
      })),
      gatedSources,
      checkedSources,
      inaccessibleSources,
      failedSources,
      globalComplete: failed.length === 0 && registry.legacy.length === 0,
    };
  };

  const globalDescriptorFor = async (systemId: string): Promise<string> => {
    const { ok } = await readGlobal();
    const issues = computeSystemIssues({ sources: ok }).get(systemId) ?? [];
    return fingerprintOf({ issues });
  };

  /**
   * Delete the acknowledgements that no longer apply (the system recovered or
   * escalated). Judged only when every source answered, and never with legacy
   * (per-principal) sources, which have no global read: a source that could not
   * be read might hide the problem. `systemIds` narrows the pass to the systems
   * a source just reported on. State lives in the shared DB, so it is
   * idempotent on any pod. Returns how many were cleared.
   */
  const clearStaleAcks = async ({
    systemIds,
  }: {
    systemIds?: readonly string[];
  }): Promise<number> => {
    const all = await store.listAcks();
    const candidates = systemIds
      ? [...all].filter(([id]) => systemIds.includes(id))
      : [...all];
    if (candidates.length === 0) return 0;
    const { ok, failed } = await readGlobal();
    if (failed.length > 0 || registry.legacy.length > 0) return 0;
    const issues = computeSystemIssues({ sources: ok });
    const stale: string[] = [];
    for (const [systemId, ack] of candidates) {
      const current = issues.get(systemId);
      if (
        !current ||
        isEscalation({
          previous: ack.fingerprint,
          current: fingerprintOf({ issues: current }),
        })
      ) {
        stale.push(systemId);
      }
    }
    if (stale.length > 0) {
      await store.deleteAcks({ systemIds: stale });
      emitChanged({ systemIds: stale });
    }
    return stale.length;
  };

  /** Resolve the scope to apply and the systems in it (`null` = all). */
  const resolveScope = async ({
    principal,
    requested,
  }: {
    principal: AuthUser;
    requested?: TriageScope;
  }): Promise<{
    scope: TriageScope;
    systemIds: Set<string> | null;
    availableScopes: TriageScope[];
  }> => {
    const availableScopes: TriageScope[] = [
      ...registry.scopes.keys(),
      "all",
    ];
    const tryScope = async (
      scope: Exclude<TriageScope, "all">,
    ): Promise<string[] | null> => {
      const provider = registry.scopes.get(scope);
      if (!provider) return null;
      try {
        return await provider.resolveSystemIds({ principal });
      } catch (error) {
        logger.warn(
          `[triage] scope ${scope} failed: ${extractErrorMessage(error)}`,
        );
        return null;
      }
    };

    if (requested && requested !== "all") {
      const ids = await tryScope(requested);
      if (ids !== null) {
        return { scope: requested, systemIds: new Set(ids), availableScopes };
      }
      // Requested a scope this instance or principal cannot resolve: all.
      return { scope: "all", systemIds: null, availableScopes };
    }
    if (requested === "all") {
      return { scope: "all", systemIds: null, availableScopes };
    }
    // Default (PLAN.md M8 / 04 2.1): My teams when the caller has a team with
    // systems, otherwise All.
    const teamIds = await tryScope("teams");
    if (teamIds && teamIds.length > 0) {
      return { scope: "teams", systemIds: new Set(teamIds), availableScopes };
    }
    return { scope: "all", systemIds: null, availableScopes };
  };

  const describe = async (
    systemIds: string[],
  ): Promise<Map<string, SystemDescription>> => {
    const directory = registry.directory;
    if (!directory || systemIds.length === 0) return new Map();
    try {
      const described = await directory.describeSystems({ systemIds });
      return new Map(
        described.map((d) => [
          d.id,
          { name: d.name, href: d.href, ownerTeam: d.ownerTeam },
        ]),
      );
    } catch (error) {
      logger.warn(
        `[triage] system directory failed: ${extractErrorMessage(error)}`,
      );
      return new Map();
    }
  };

  const getIssues: TriageService["getIssues"] = async ({
    principal,
    input,
  }) => {
    const at = now();
    const collected = await collect({ principal });
    const globalIssues = computeSystemIssues({
      sources: collected.globalSources,
    });
    const gatedIssues = computeSystemIssues({
      sources: collected.gatedSources,
    });

    const filterIds =
      input.systemIds ?? (input.systemId ? [input.systemId] : undefined);
    const scoped = filterIds
      ? {
          scope: "all" as const,
          systemIds: new Set(filterIds),
          availableScopes: [...registry.scopes.keys(), "all" as const],
        }
      : await resolveScope({ principal, requested: input.scope });

    const inScope = new Map<string, TriageIssue[]>();
    for (const [systemId, issues] of gatedIssues) {
      if (scoped.systemIds && !scoped.systemIds.has(systemId)) continue;
      inScope.set(systemId, issues);
    }

    const [described, acks, snoozes] = await Promise.all([
      describe([...inScope.keys()]),
      store.listAcks(),
      principal.type === "user"
        ? store.listSnoozes({ userId: principal.id })
        : Promise.resolve(new Map()),
    ]);

    const built = buildGroups({
      issuesBySystem: inScope,
      globalFingerprints: fingerprintsOf(globalIssues),
      describe: described,
      acks,
      snoozes,
      now: at,
      environmentId: input.environmentId,
      includeSnoozed: input.includeSnoozed ?? false,
      includeAcknowledged: input.includeAcknowledged ?? true,
    });

    // Housekeeping on shared state, safe on any pod: an ack whose system
    // escalated, or (when every source answered) recovered, no longer applies.
    const staleAcks = new Set(built.escalatedAckSystemIds);
    if (collected.globalComplete) {
      for (const systemId of acks.keys()) {
        if (!globalIssues.has(systemId)) staleAcks.add(systemId);
      }
    }
    if (staleAcks.size > 0) {
      await store.deleteAcks({ systemIds: [...staleAcks] });
      if (built.escalatedAckSystemIds.length > 0) {
        emitChanged({ systemIds: built.escalatedAckSystemIds });
      }
    }

    let scopeSize: number | null = null;
    if (scoped.systemIds) {
      scopeSize = scoped.systemIds.size;
    } else if (registry.directory?.countReadableSystems) {
      try {
        scopeSize = await registry.directory.countReadableSystems({
          principal,
        });
      } catch {
        scopeSize = null;
      }
    }

    const groups = built.groups;
    return {
      groups,
      healthy: {
        count:
          scopeSize === null ? null : Math.max(0, scopeSize - inScope.size),
      },
      totals: {
        issues: groups.reduce((sum, g) => sum + g.issues.length, 0),
        systems: groups.length,
        folded: groups.reduce((sum, g) => sum + g.foldedTotal, 0),
      },
      snoozed: built.snoozedCount,
      scope: scoped.scope,
      availableScopes: scoped.availableScopes,
      checkedSources: collected.checkedSources,
      inaccessibleSources: collected.inaccessibleSources,
      failedSources: collected.failedSources,
      generatedAt: at.toISOString(),
    };
  };

  const readableSystemIds: TriageService["readableSystemIds"] = async ({
    principal,
  }) => {
    const directory = registry.directory;
    if (!directory?.listReadableSystemIds) return null;
    try {
      const ids = await directory.listReadableSystemIds({ principal });
      return ids ? new Set(ids) : new Set();
    } catch (error) {
      logger.warn(
        `[triage] readable systems failed: ${extractErrorMessage(error)}`,
      );
      return null;
    }
  };

  /** Each provider's strips; a provider is gated per principal unless trusted. */
  const readTimelines = async ({
    principal,
    trusted,
    systemIds,
    window,
    environmentId,
  }: {
    principal: AuthUser;
    trusted: boolean;
    systemIds: string[];
    window: TriageTimelineWindow;
    environmentId: string | null;
  }): Promise<{ strips: Array<Record<string, TriageTimeline>>; failed: boolean }> => {
    const at = now();
    const settled = await Promise.allSettled(
      registry.timelines.map(async (provider) => {
        let ids = systemIds;
        if (!trusted) {
          const accessible = await filterAccessibleIds({
            principal,
            accessRule: provider.accessRule,
            resourceType: provider.resourceType,
            ids: systemIds,
            resolver,
          });
          ids = accessible.ids;
        }
        if (ids.length === 0) return {};
        return provider.readTimelines({
          systemIds: ids,
          window,
          environmentId,
          now: at,
        });
      }),
    );
    let failed = false;
    const strips = settled.map((result, index) => {
      if (result.status === "fulfilled") return result.value;
      failed = true;
      logger.warn(
        `[triage] timeline ${registry.timelines[index].sourceId} failed: ${extractErrorMessage(result.reason)}`,
      );
      return {};
    });
    return { strips, failed };
  };

  const assembleWall = async ({
    principal,
    trusted,
    systemIds,
    title,
    environmentId,
  }: {
    principal: AuthUser;
    trusted: boolean;
    systemIds: readonly string[];
    title: string;
    environmentId: string | null;
  }): Promise<WallSnapshot> => {
    const at = now();
    const collected = await collect({ principal });
    const all = computeSystemIssues({ sources: collected.gatedSources });
    const issuesBySystem = new Map(
      systemIds.map((id) => [
        id,
        filterByEnvironment({ issues: all.get(id) ?? [], environmentId }),
      ]),
    );
    const selected = selectWallSystems({ systemIds, issuesBySystem });
    const window = planWallWindow({ now: at });
    const [described, timelines] = await Promise.all([
      describe(selected.systemIds),
      readTimelines({
        principal,
        trusted,
        systemIds: selected.systemIds,
        window,
        environmentId,
      }),
    ]);
    // A system the directory does not know (deleted since) gets no tile.
    const systems = selected.systemIds.flatMap((systemId) => {
      const description = described.get(systemId);
      if (!description) return [];
      return [
        {
          systemId,
          name: description.name,
          issues: issuesBySystem.get(systemId) ?? [],
          timelines: timelines.strips.map((strip) => strip[systemId]),
        },
      ];
    });
    return buildWallSnapshot({
      title,
      systems,
      window,
      now: at,
      revealIds: !trusted,
      truncated: selected.truncated,
      incomplete:
        timelines.failed ||
        collected.failedSources.length > 0 ||
        collected.inaccessibleSources.length > 0,
    });
  };

  return {
    getIssues,
    readableSystemIds,

    async getWall({ principal, input }) {
      const scoped = await resolveScope({ principal, requested: input.scope });
      const readable = await readableSystemIds({ principal });
      let systemIds: string[];
      if (scoped.systemIds) {
        // A scope list (teams, starred) is narrowed to what the caller can read.
        systemIds = [...scoped.systemIds].filter(
          (id) => !readable || readable.has(id),
        );
      } else if (readable) {
        systemIds = [...readable];
      } else {
        // No directory: the systems the caller's gated sources report.
        const collected = await collect({ principal });
        systemIds = [
          ...computeSystemIssues({ sources: collected.gatedSources }).keys(),
        ];
      }
      return assembleWall({
        principal,
        trusted: false,
        systemIds,
        title: WALL_SCOPE_TITLES[scoped.scope],
        environmentId: input.environmentId ?? null,
      });
    },

    async getTrustedWall({ title, scope, environmentId, restrictSystemIds }) {
      let systemIds: string[] = [];
      if (scope.kind === "systems") {
        systemIds = scope.systemIds;
      } else if (registry.directory?.listSystemIdsForTeams) {
        systemIds = await registry.directory.listSystemIdsForTeams({
          teamIds: scope.teamIds,
        });
      }
      if (restrictSystemIds) {
        systemIds = systemIds.filter((id) => restrictSystemIds.has(id));
      }
      return assembleWall({
        principal: TRUSTED_WALL_PRINCIPAL,
        trusted: true,
        systemIds,
        title,
        environmentId,
      });
    },

    async searchWallLinkSystems({ principal, query, limit, offset }) {
      const pageSize = limit ?? WALL_LINK_SYSTEM_PAGE_SIZE;
      const start = offset ?? 0;
      const empty = { systems: [], total: 0, hasMore: false };
      const readable = await readableSystemIds({ principal });
      if (!readable || readable.size === 0) return empty;
      const directory = registry.directory;
      if (!directory) return empty;
      try {
        if (directory.searchSystemNames) {
          const found = await directory.searchSystemNames({
            systemIds: [...readable],
            query: (query ?? "").trim(),
            limit: pageSize,
            offset: start,
          });
          return {
            systems: found.systems,
            total: found.total,
            hasMore: start + found.systems.length < found.total,
          };
        }
        const described = await describe([...readable]);
        return pageSystemOptions({
          systems: [...described.entries()].map(([id, d]) => ({
            id,
            name: d.name,
          })),
          query,
          limit: pageSize,
          offset: start,
        });
      } catch (error) {
        logger.warn(
          `[triage] wall-link system search failed: ${extractErrorMessage(error)}`,
        );
        return empty;
      }
    },

    async forgetSystem({ systemId }) {
      await store.deleteForSystem({ systemId });
      emitChanged({ systemIds: [systemId] });
    },

    async sweepStaleState() {
      const at = now();
      const snoozes = await store.deleteStaleSnoozes({ now: at });
      const acks = await clearStaleAcks({});
      return { snoozes, acks };
    },

    async getIssueCount({ principal, scope }) {
      const result = await getIssues({ principal, input: { scope } });
      return { ...countGroups({ groups: result.groups }), scope: result.scope };
    },

    async acknowledge({ userId, userName, systemId, note }) {
      const fingerprint = await globalDescriptorFor(systemId);
      const ack = await store.upsertAck({
        systemId,
        userId,
        userName,
        fingerprint,
        note,
        at: now(),
      });
      emitChanged({ systemIds: [systemId] });
      return {
        byUserId: ack.byUserId,
        byName: ack.byName,
        at: ack.at,
        note: ack.note,
      };
    },

    async unacknowledge({ systemId }) {
      await store.deleteAcks({ systemIds: [systemId] });
      emitChanged({ systemIds: [systemId] });
    },

    async snooze({ userId, systemId, until }) {
      const at = now();
      if (until.getTime() <= at.getTime()) {
        throw new TriageInputError("The snooze end must be in the future.");
      }
      if (until.getTime() - at.getTime() > MAX_SNOOZE_MS) {
        throw new TriageInputError("A snooze can last at most 7 days.");
      }
      const fingerprint = await globalDescriptorFor(systemId);
      await store.upsertSnooze({ userId, systemId, until, fingerprint });
      // Cheap, index-backed purge of everyone's expired snoozes.
      await store.deleteExpiredSnoozes({ now: at });
      return { snoozedUntil: until.toISOString() };
    },

    async unsnooze({ userId, systemId }) {
      await store.deleteSnooze({ userId, systemId });
    },

    async getMyTasks({ principal, scope, environmentId }) {
      const resolved = await resolveScope({ principal, requested: scope });
      let systemIds = resolved.systemIds;
      // The top-bar environment: keep the systems that exist in it (systems
      // assigned to no environment apply everywhere).
      const directory = registry.directory;
      if (environmentId && directory?.listSystemIdsInEnvironment) {
        try {
          const inEnvironment = new Set(
            await directory.listSystemIdsInEnvironment({ environmentId }),
          );
          systemIds = systemIds
            ? new Set([...systemIds].filter((id) => inEnvironment.has(id)))
            : inEnvironment;
        } catch (error) {
          logger.warn(
            `[triage] environment systems failed: ${extractErrorMessage(error)}`,
          );
        }
      }
      const scopedIds = systemIds ? [...systemIds] : null;
      const settled = await Promise.allSettled(
        registry.tasks.map((source) =>
          source.readForPrincipal({
            principal,
            systemIds: scopedIds,
            environmentId: environmentId ?? null,
          }),
        ),
      );
      const tasks: TriageTask[] = [];
      const checkedSources: string[] = [];
      const inaccessibleSources: string[] = [];
      const failedSources: string[] = [];
      for (const [index, result] of settled.entries()) {
        const { sourceId } = registry.tasks[index];
        if (result.status !== "fulfilled") {
          failedSources.push(sourceId);
          logger.warn(
            `[triage] task source ${sourceId} failed: ${extractErrorMessage(result.reason)}`,
          );
          continue;
        }
        if (!result.value.accessible) {
          inaccessibleSources.push(sourceId);
          continue;
        }
        checkedSources.push(sourceId);
        for (const draft of result.value.tasks) {
          const task: TriageTask = {
            id: `${sourceId}:${draft.localId}`,
            sourceId,
            kind: draft.kind,
            title: draft.title,
          };
          if (draft.detail !== undefined) task.detail = draft.detail;
          if (draft.dueAt !== undefined) task.dueAt = draft.dueAt;
          if (draft.href !== undefined) task.href = draft.href;
          if (draft.systemId !== undefined) task.systemId = draft.systemId;
          tasks.push(task);
        }
      }
      // The user's own follow-ups (systems they acknowledged or snoozed).
      if (principal.type === "user") {
        try {
          const [acks, snoozes] = await Promise.all([
            store.listAcks(),
            store.listSnoozes({ userId: principal.id }),
          ]);
          const candidateIds = new Set<string>();
          for (const [systemId, ack] of acks) {
            if (ack.byUserId === principal.id) candidateIds.add(systemId);
          }
          for (const systemId of snoozes.keys()) candidateIds.add(systemId);
          const described = await describe(
            [...candidateIds].filter((id) => !systemIds || systemIds.has(id)),
          );
          tasks.push(
            ...deriveFollowUpTasks({
              userId: principal.id,
              acks,
              snoozes,
              systemIds,
              describe: (id) => described.get(id),
              now: now(),
            }),
          );
          checkedSources.push(FOLLOW_UP_SOURCE_ID);
        } catch (error) {
          failedSources.push(FOLLOW_UP_SOURCE_ID);
          logger.warn(
            `[triage] follow-ups failed: ${extractErrorMessage(error)}`,
          );
        }
      }
      // Soonest due first; undated after.
      tasks.sort((a, b) =>
        (a.dueAt ?? "￿").localeCompare(b.dueAt ?? "￿"),
      );
      return { tasks, checkedSources, inaccessibleSources, failedSources };
    },

    async notifyChanged({ sourceId, systemIds }) {
      try {
        await cache.evict({ sourceId });
      } catch (error) {
        logger.warn(
          `[triage] evicting ${sourceId} failed: ${extractErrorMessage(error)}`,
        );
      }
      // Recovery signal: the source's data just changed, so clear the
      // acknowledgements (and with them the follow-ups) of systems that
      // recovered now, not at the next sweep.
      try {
        await clearStaleAcks({ systemIds });
      } catch (error) {
        logger.warn(
          `[triage] clearing stale acknowledgements failed: ${extractErrorMessage(error)}`,
        );
      }
      emitChanged({ systemIds });
    },

    async forgetUser({ userId }) {
      await store.deleteForUser({ userId });
    },
  };
}

/**
 * Trailing debounce for the change broadcast: a burst of source changes on
 * this pod produces ONE `TRIAGE_ISSUES_CHANGED`. Pod-local timing only (not
 * state): every pod's broadcast reaches every client.
 */
export function createDebouncedEmitter({
  emit,
  delayMs,
}: {
  emit: (payload: { systemIds?: string[] }) => void;
  delayMs: number;
}): {
  schedule: (args: { systemIds?: string[] }) => void;
  flush: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let all = false;
  const ids = new Set<string>();
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    const payload = all ? {} : { systemIds: [...ids].toSorted() };
    all = false;
    ids.clear();
    emit(payload);
  };
  return {
    schedule: ({ systemIds }) => {
      if (systemIds === undefined) all = true;
      else for (const id of systemIds) ids.add(id);
      if (!timer) {
        timer = setTimeout(flush, delayMs);
        (timer as { unref?: () => void }).unref?.();
      }
    },
    flush,
  };
}
