import { FOLLOW_UP_SOURCE_ID, deriveFollowUpTasks } from "./follow-ups";

/** Strip order of a task kind that sets no `rank`. */
const DEFAULT_TASK_RANK = 100;
import type { AuthUser } from "@checkstack/backend-api";
import { extractErrorMessage, resolveText, unknownName } from "@checkstack/common";
import {
  MAX_SNOOZE_MS,
  type GetCoverageGapsOutput,
  type GetIssueCountOutput,
  type GetIssuesInput,
  type GetIssuesOutput,
  type GetMyTasksOutput,
  type TriageAcknowledgement,
  type TriageGroup,
  type TriageIssue,
  type TriageIssueDraft,
  TRIAGE_ALL_SCOPE,
  verdictsFromGroups,
  type TriageScope,
  type TriageScopeInfo,
  type TriageScopeOption,
  type TriageTask,
  type GetWallInput,
  type SearchWallLinkSystemsOutput,
  WALL_LINK_SYSTEM_PAGE_SIZE,
  type HomeWallLinkScope,
  type SignedInWallSnapshot,
  type WallSnapshot,
} from "@checkstack/triage-common";
import {
  activeAcknowledgement,
  activeSnooze,
  buildGroups,
  computeSystemIssues,
  countGroups,
  filterByEnvironment,
  fingerprintOf,
  isEscalation,
  type SourceDrafts,
  type StoredAck,
  type StoredSnooze,
  type SystemDescription,
} from "./aggregate";
import type { TriageAckStore } from "./ack-store";
import {
  filterAccessibleIds,
  gateSources,
  isGuestPrincipal,
  type SystemAccessResolver,
  type TriageResponder,
  type TriageScopeResolution,
  type TriageTimeline,
  type TriageTimelineWindow,
} from "@checkstack/triage-backend-api";
import {
  buildWallSnapshot,
  planWallWindow,
  selectWallSystems,
} from "./wall";
import { pageSystemOptions } from "./wall-links";
import type { TriageRegistry } from "./registry";
import { issueScopeSystemIds } from "./issue-scope";
import { collectCoverageGaps, listCoverageGapSystems } from "./coverage-gaps";
import {
  countOutsideScope,
  earlySignalSystemIds,
  earlySignalsResult,
} from "./home-counts";
import {
  buildSpanningIssues,
  isExplainedBySpanning,
  spanningDetailsOf,
} from "./spanning-issues";

/** Each listed system's verdict (folded ones included) keyed by system id (the `parentRecord` key). */
export function systemStatusesOf({
  groups,
}: {
  groups: ReadonlyArray<Pick<TriageGroup, "systemId" | "status" | "downstream">>;
}): GetIssuesOutput["systemStatuses"] {
  return Object.fromEntries(verdictsFromGroups({ groups }));
}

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
  /** Whether the environment is still there; true when nothing can tell. */
  environmentExists(args: { environmentId: string }): Promise<boolean>;
  getIssueCount(args: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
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
  getWall(args: { principal: AuthUser; input: GetWallInput }): Promise<SignedInWallSnapshot>;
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
  /**
   * The systems of a Home scope (and environment) the principal may see
   * problems for: the exact set `getIssues` reads.
   */
  getScopeSystemIds(args: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
  }): Promise<{ systemIds: string[] }>;
  /** Counts of the coverage gaps contributed to Home, over the scope's systems. */
  getCoverageGaps(args: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
  }): Promise<GetCoverageGapsOutput>;
  /**
   * The systems of the scope that have ONE coverage gap (the very ids its
   * count counted). `null` when no contributor registered that gap id.
   */
  getCoverageGapSystems(args: {
    principal: AuthUser;
    gapId: string;
    scope?: TriageScope;
    environmentId?: string | null;
  }): Promise<{ systemIds: string[] } | null>;
}

/** Position of a contributed scope that sets no `order`, and of the built-in `all` (last). */
const DEFAULT_SCOPE_ORDER = 100;
const ALL_SCOPE_ORDER = 1000;

/** Header label of the built-in `all` scope's wall; other scopes title it with their label. */
const ALL_SYSTEMS_TITLE = "All systems";

/** The trusted principal of the wall-link reader (holds every rule, like any service call). */
const TRUSTED_WALL_PRINCIPAL: AuthUser = { type: "service", pluginId: "triage" };

interface Collected {
  globalSources: SourceDrafts[];
  gatedSources: SourceDrafts[];
  checkedSources: string[];
  inaccessibleSources: string[];
  failedSources: string[];
  /** True when every global source read succeeded. */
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

/**
 * What a guest may see of a group: no issue `detail` text (free text a source
 * wrote for operators), no owner team, no responder, no acknowledgement or snooze. Titles,
 * severities, statuses and links stay, which is what a status overview shows.
 */
function redactGroupForGuest({ group }: { group: TriageGroup }): TriageGroup {
  return {
    ...group,
    ownerTeam: null,
    ownerSource: null,
    acknowledgement: null,
    snoozedUntil: null,
    responder: null,
    issues: group.issues.map((issue) => ({ ...issue, detail: undefined })),
  };
}

/** `my-source_id` -> `My source id`: the label of a source with no title. */
function humanizeSourceId(sourceId: string): string {
  const words = sourceId.replaceAll(/[-_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Cache key of a source's early signals (cached next to, never inside, its issues). */
const earlyCacheKey = ({ sourceId }: { sourceId: string }): string =>
  `${sourceId}#early`;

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
  /**
   * Every source's drafts for ALL systems (cached per source). With `systemIds`
   * a source that can read just those systems does so and skips the global
   * read; the others still answer from the cache (the caller filters).
   */
  const readGlobal = async ({
    systemIds,
    fresh = false,
  }: {
    systemIds?: readonly string[];
    /** Read the sources now, never from the cache. */
    fresh?: boolean;
  } = {}): Promise<{
    ok: Array<SourceDrafts & { source: (typeof registry.sources)[number] }>;
    failed: string[];
  }> => {
    const sources = registry.sources;
    const settled = await Promise.allSettled(
      sources.map((source) =>
        systemIds && source.readForSystems
          ? source.readForSystems({ systemIds })
          : fresh
            ? source.readAll()
            : cache.read({
              sourceId: source.id,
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
          sourceId: source.id,
          kinds: source.kinds,
          drafts: result.value,
          source,
        });
      } else {
        failed.push(source.id);
        logger.warn(
          `[triage] source ${source.id} failed: ${extractErrorMessage(result.reason)}`,
        );
      }
    }
    return { ok, failed };
  };

  /** Title of every source id (issue and task sources), for readable coverage notes. */
  const labelSources = (sourceIds: readonly string[]): Record<string, string> => {
    const titles = new Map<string, string>([[FOLLOW_UP_SOURCE_ID, "Follow-ups"]]);
    for (const source of [...registry.tasks, ...registry.sources]) {
      if (source.label) titles.set(source.id, resolveText(source.label));
    }
    return Object.fromEntries(
      [...new Set(sourceIds)].map((id) => [
        id,
        titles.get(id) ?? humanizeSourceId(id),
      ]),
    );
  };

  const collect = async ({
    principal,
  }: {
    principal: AuthUser;
  }): Promise<Collected> => {
    const { ok, failed } = await readGlobal();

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
    // An issue that names the system causing it says that system exists and how
    // it is doing, so it is for readers of BOTH systems. The affected system is
    // then counted as "a problem you cannot see", never as healthy.
    const readable = gated.some((result) =>
      result.drafts.some((draft) => draft.causedBySystemId !== undefined),
    )
      ? await readableSystemIds({ principal })
      : null;
    const mayReadCause = ({ causedBySystemId }: TriageIssueDraft): boolean =>
      causedBySystemId === undefined ||
      readable === null ||
      readable.has(causedBySystemId);
    for (const [index, result] of gated.entries()) {
      if (result.accessible) {
        checkedSources.push(result.sourceId);
        gatedSources.push({
          sourceId: result.sourceId,
          kinds: ok[index].kinds,
          drafts: result.drafts.filter((draft) => mayReadCause(draft)),
        });
      } else {
        inaccessibleSources.push(result.sourceId);
      }
    }

    return {
      globalSources: ok.map(({ sourceId, kinds, drafts }) => ({
        sourceId,
        kinds,
        drafts,
      })),
      gatedSources,
      checkedSources,
      inaccessibleSources,
      failedSources,
      globalComplete: failed.length === 0,
    };
  };

  /** The oldest a cached source read can be. */
  const maxSourceTtlMs = (): number =>
    Math.max(
      SOURCE_CACHE_TTL_MS,
      ...registry.sources.map(
        (source) => source.cacheTtlMs ?? SOURCE_CACHE_TTL_MS,
      ),
    );

  const globalDescriptorFor = async (systemId: string): Promise<string> => {
    // Only this system's own issues feed its descriptor, so a source that can
    // read one system does not read them all.
    const { ok } = await readGlobal({ systemIds: [systemId] });
    const issues = computeSystemIssues({ sources: ok }).get(systemId) ?? [];
    return fingerprintOf({ issues });
  };

  /**
   * Delete the acknowledgements that no longer apply (the system recovered or
   * escalated). Judged only when every source answered: a source that could not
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
    // Read after the acknowledgements and past the cache: data older than an
    // acknowledgement must not judge it.
    const { ok, failed } = await readGlobal({
      systemIds: candidates.map(([id]) => id),
      fresh: true,
    });
    if (failed.length > 0) return 0;
    const issues = computeSystemIssues({ sources: ok });
    const stale: Array<{ systemId: string; ack: StoredAck }> = [];
    for (const [systemId, ack] of candidates) {
      const current = issues.get(systemId);
      if (
        !current ||
        isEscalation({
          previous: ack.fingerprint,
          current: fingerprintOf({ issues: current }),
        })
      ) {
        stale.push({ systemId, ack });
      }
    }
    if (stale.length > 0) {
      await store.deleteJudgedAcks({ acks: stale });
      emitChanged({ systemIds: stale.map((entry) => entry.systemId) });
    }
    return stale.length;
  };

  /** The switch's options (contributed scopes by `order`, then `all`) and the words of one scope. */
  const scopeOptionsOf = (): TriageScopeOption[] =>
    [
      ...[...registry.scopes.values()].map((provider) => ({
        id: provider.id,
        label: resolveText(provider.label),
        order: provider.order ?? DEFAULT_SCOPE_ORDER,
      })),
      { id: TRIAGE_ALL_SCOPE, label: "All", order: ALL_SCOPE_ORDER },
    ].toSorted((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  const scopeInfoOf = async ({
    scope,
    principal,
  }: {
    scope: string;
    principal: AuthUser;
  }): Promise<TriageScopeInfo> => {
    const provider = registry.scopes.get(scope);
    if (!provider) {
      return {
        id: TRIAGE_ALL_SCOPE,
        label: "All",
        summary: "Showing all systems",
        emptyText: "No systems yet. Add the first system you want to watch.",
      };
    }
    let summary = resolveText(provider.summary);
    if (provider.describe) {
      try {
        const described = await provider.describe({ principal });
        summary = described.summary;
      } catch (error) {
        logger.warn(
          `[triage] scope ${scope} describe failed: ${extractErrorMessage(error)}`,
        );
      }
    }
    return {
      id: scope,
      label: resolveText(provider.label),
      summary,
      ...(provider.emptyText === undefined
        ? {}
        : { emptyText: resolveText(provider.emptyText) }),
    };
  };

  /** Resolve the scope to apply and the systems in it (`null` = all). */
  const resolveScope = async ({
    principal,
    requested: requestedRaw,
  }: {
    principal: AuthUser;
    requested?: TriageScope;
  }): Promise<{
    scope: TriageScope;
    systemIds: Set<string> | null;
    availableScopes: TriageScopeOption[];
    info: TriageScopeInfo;
  }> => {
    const availableScopes = scopeOptionsOf();
    const requested =
      requestedRaw === undefined ? undefined : registry.resolveScopeId(requestedRaw);
    /**
     * What the scope resolves to for the principal; `undefined` when this
     * instance cannot resolve it (no provider, or the provider failed).
     */
    const tryScope = async (
      scope: string,
    ): Promise<TriageScopeResolution | undefined> => {
      const provider = registry.scopes.get(scope);
      if (!provider) return undefined;
      try {
        return await provider.resolveSystemIds({ principal });
      } catch (error) {
        logger.warn(
          `[triage] scope ${scope} failed: ${extractErrorMessage(error)}`,
        );
        return undefined;
      }
    };
    const all = async () => ({
      scope: TRIAGE_ALL_SCOPE,
      systemIds: null,
      availableScopes,
      info: await scopeInfoOf({ scope: TRIAGE_ALL_SCOPE, principal }),
    });

    if (requested && requested !== TRIAGE_ALL_SCOPE) {
      const resolution = await tryScope(requested);
      // A scope the user asked for that does not apply to them (My teams
      // without a team) is an EMPTY scope, not a silent switch to All: the
      // page keeps their choice and says why nothing shows.
      if (resolution !== undefined) {
        return {
          scope: requested,
          systemIds:
            resolution.kind === "all"
              ? null
              : new Set(resolution.kind === "systems" ? resolution.systemIds : []),
          availableScopes,
          info: await scopeInfoOf({ scope: requested, principal }),
        };
      }
      // A scope this instance cannot resolve at all: all.
      return all();
    }
    if (requested === TRIAGE_ALL_SCOPE) return all();
    // Default (PLAN.md M8 / 04 2.1): the first scope that offers itself as a
    // default (`defaultCandidate`, by order) and resolves to at least one
    // system for the caller (My teams), otherwise All.
    for (const provider of [...registry.scopes.values()]
      .filter((candidate) => candidate.defaultCandidate)
      .toSorted(
        (a, b) =>
          (a.order ?? DEFAULT_SCOPE_ORDER) - (b.order ?? DEFAULT_SCOPE_ORDER) ||
          a.id.localeCompare(b.id),
      )) {
      const resolution = await tryScope(provider.id);
      if (resolution?.kind === "systems" && resolution.systemIds.length > 0) {
        return {
          scope: provider.id,
          systemIds: new Set(resolution.systemIds),
          availableScopes,
          info: await scopeInfoOf({ scope: provider.id, principal }),
        };
      }
    }
    return all();
  };

  /**
   * Responders per system, merged across providers: providers by `order`,
   * each provider's own order inside, a user already named dropped. The
   * first is THE responder; every further distinct user (and any `others` the
   * first provider counted itself) is one of "others". A provider that fails
   * names nobody (never an error).
   */
  const readResponders = async (
    systemIds: string[],
  ): Promise<Map<string, { userId: string; name: string; others?: number }>> => {
    const named = new Map<string, TriageResponder[]>();
    for (const provider of registry.responders) {
      try {
        for (const [systemId, responders] of await provider.respondersOf({ systemIds })) {
          const list = named.get(systemId) ?? [];
          for (const responder of responders) {
            if (!list.some((other) => other.userId === responder.userId)) {
              list.push(responder);
            }
          }
          named.set(systemId, list);
        }
      } catch (error) {
        logger.warn(
          `[triage] responder provider failed: ${extractErrorMessage(error)}`,
        );
      }
    }
    const out = new Map<string, { userId: string; name: string; others?: number }>();
    for (const [systemId, [primary, ...rest]] of named) {
      if (!primary) continue;
      const others = (primary.others ?? 0) + rest.length;
      out.set(systemId, {
        userId: primary.userId,
        name: primary.name,
        ...(others > 0 ? { others } : {}),
      });
    }
    return out;
  };

  const describe = async (
    systemIds: string[],
  ): Promise<Map<string, SystemDescription>> => {
    const directory = registry.directory;
    if (!directory || systemIds.length === 0) return new Map();
    try {
      const described = await directory.describeSystems({ systemIds });
      const responders = await readResponders(systemIds);
      return new Map(
        described.map((d) => [
          d.id,
          {
            name: d.name,
            href: d.href,
            ownerTeam: d.ownerTeam,
            ownerSource: d.ownerSource ?? (d.ownerTeam ? "owner" : null),
            responder: responders.get(d.id) ?? null,
          },
        ]),
      );
    } catch (error) {
      logger.warn(
        `[triage] system directory failed: ${extractErrorMessage(error)}`,
      );
      return new Map();
    }
  };

  /**
   * The early signals (unconfirmed conditions that are not issues) of the
   * sources that report them: counted per system, under each source's own
   * gate, in the caller's scope and readable systems. A failing source is
   * logged and counts nothing (an early signal is a nicety, never an error).
   */
  const readEarlySignals = async ({
    principal,
    scopeSystemIds,
    readable,
    environmentId,
  }: {
    principal: AuthUser;
    scopeSystemIds: ReadonlySet<string> | null;
    readable: ReadonlySet<string> | null;
    environmentId: string | null | undefined;
  }): Promise<GetIssuesOutput["earlySignals"]> => {
    const sources = registry.sources.filter((source) => source.earlySignals);
    if (sources.length === 0) return null;
    const settled = await Promise.allSettled(
      sources.map(async (source) => {
        const early = source.earlySignals!;
        const drafts = await cache.read({
          sourceId: earlyCacheKey({ sourceId: source.id }),
          ttlMs: source.cacheTtlMs ?? SOURCE_CACHE_TTL_MS,
          load: () => early.readAll(),
        });
        const [gated] = await gateSources({
          principal,
          resolver,
          inputs: [
            {
              sourceId: source.id,
              drafts: [...drafts],
              accessRule: source.accessRule,
              resourceType: source.resourceType,
            },
          ],
        });
        if (!gated?.accessible) return { systemIds: [] as string[], href: null };
        const systemIds = earlySignalSystemIds({
          drafts: gated.drafts,
          scopeSystemIds,
          readable,
          environmentId,
        });
        return { systemIds, href: early.href({ systemIds }) };
      }),
    );
    const systems = new Set<string>();
    let href: string | null = null;
    for (const [index, result] of settled.entries()) {
      if (result.status === "rejected") {
        logger.warn(
          `[triage] early signals of ${sources[index].id} failed: ${extractErrorMessage(result.reason)}`,
        );
        continue;
      }
      if (result.value.systemIds.length === 0) continue;
      for (const id of result.value.systemIds) systems.add(id);
      href ??= result.value.href;
    }
    return earlySignalsResult({ systemIds: [...systems], href });
  };

  /**
   * The ids of the systems in scope that nothing measures (a gap flagged
   * `unmeasured`), or `null` when one of those reads failed: a failed read must
   * not turn into "everything is measured".
   */
  const unmeasuredSystemIds = async ({
    principal,
    scope,
    environmentId,
    filterIds,
  }: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
    filterIds?: string[];
  }): Promise<string[] | null> => {
    const gaps = registry.coverageGaps.filter((gap) => gap.unmeasured);
    if (gaps.length === 0) return [];
    const systemIds =
      filterIds ?? (await scopeSystemIds({ principal, scope, environmentId }));
    if (systemIds.length === 0) return [];
    try {
      const found = await Promise.all(
        gaps.map((gap) => gap.describe({ systemIds, principal })),
      );
      return [...new Set(found.flatMap((entry) => entry.systemIds))];
    } catch (error) {
      logger.warn(
        `[triage] unmeasured systems unavailable: ${extractErrorMessage(error)}`,
      );
      return null;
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

    // An anonymous visitor (guest principal) reads the shared, public-safe
    // view: every system they may see ("all"), no personal state (no starred or
    // team scope, no snoozes), and no names of people or teams (see below).
    const guest = isGuestPrincipal(principal);

    const filterIds =
      input.systemIds ?? (input.systemId ? [input.systemId] : undefined);
    const allOnly = scopeOptionsOf().filter((option) => option.id === TRIAGE_ALL_SCOPE);
    const scoped = filterIds
      ? {
          scope: TRIAGE_ALL_SCOPE,
          systemIds: new Set(filterIds),
          availableScopes: guest ? allOnly : scopeOptionsOf(),
          info: await scopeInfoOf({ scope: TRIAGE_ALL_SCOPE, principal }),
        }
      : guest
        ? {
            scope: TRIAGE_ALL_SCOPE,
            systemIds: null,
            availableScopes: allOnly,
            info: await scopeInfoOf({ scope: TRIAGE_ALL_SCOPE, principal }),
          }
        : await resolveScope({ principal, requested: input.scope });

    // Private systems stay private: a source gate (global rule OR team grant on
    // the source's own type) says nothing about whether the caller may READ the
    // system, so every issue is intersected with the readable systems before it
    // is grouped or described. `null` = the directory cannot tell (no catalog).
    // A caller without the global issues rule reads through team grants: only
    // the systems a team grant lets it read (`issueScopeSystemIds`).
    const issueScope = await issueScopeSystemIds({
      principal,
      readable: await readableSystemIds({ principal }),
      candidateIds: gatedIssues.keys(),
      resolver,
    });
    const readable = issueScope.systemIds;

    const inScope = new Map<string, TriageIssue[]>();
    for (const [systemId, issues] of gatedIssues) {
      if (scoped.systemIds && !scoped.systemIds.has(systemId)) continue;
      if (readable && !readable.has(systemId)) continue;
      inScope.set(systemId, issues);
    }

    // Everything the caller can read, whatever the scope: what the incidents
    // and the "outside this scope" count are built from.
    const readableIssues = new Map(
      [...gatedIssues].filter(([systemId]) => !readable || readable.has(systemId)),
    );
    const spanningSystemIds = filterIds
      ? []
      : [...readableIssues]
          .filter(([, issues]) => issues.some((issue) => issue.spanningId !== undefined))
          .map(([systemId]) => systemId);

    const [described, acks, snoozes] = await Promise.all([
      describe([...new Set([...inScope.keys(), ...spanningSystemIds])]),
      // Who acknowledged what is internal: a guest sees neither the
      // acknowledgements nor the snoozes (both are per-person state).
      guest ? Promise.resolve(new Map<string, StoredAck>()) : store.listAcks(),
      principal.type === "user" && !guest
        ? store.listSnoozes({ userId: principal.id })
        : Promise.resolve(new Map<string, StoredSnooze>()),
    ]);
    const globalFingerprints = fingerprintsOf(globalIssues);
    const descriptorOf = (systemId: string): string =>
      globalFingerprints.get(systemId) ?? "";
    const spanningIssues = filterIds
      ? []
      : buildSpanningIssues({
          issuesBySystem: readableIssues,
          details: spanningDetailsOf({ sources: collected.gatedSources }),
          scopeSystemIds: scoped.systemIds,
          environmentId: input.environmentId,
          nameOf: (systemId) => described.get(systemId)?.name ?? unknownName({ thing: "system" }),
          acknowledgementOf: (systemId) =>
            activeAcknowledgement({
              ack: acks.get(systemId),
              descriptor: descriptorOf(systemId),
            }),
          isSnoozed: (systemId) =>
            input.includeSnoozed !== true &&
            activeSnooze({
              snooze: snoozes.get(systemId),
              descriptor: descriptorOf(systemId),
              now: at,
            }) !== null,
        });

    const built = buildGroups({
      issuesBySystem: inScope,
      globalFingerprints,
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
    const staleIds = new Set(built.escalatedAckSystemIds);
    if (collected.globalComplete) {
      for (const systemId of acks.keys()) {
        if (!globalIssues.has(systemId)) staleIds.add(systemId);
      }
    }
    // The sources may be up to a cache lifetime old, so they cannot judge an
    // acknowledgement younger than that: it may be about a newer problem.
    const dataNotOlderThan = at.getTime() - maxSourceTtlMs();
    const staleAcks = [...staleIds].flatMap((systemId) => {
      const ack = acks.get(systemId);
      return ack && Date.parse(ack.at) <= dataNotOlderThan
        ? [{ systemId, ack }]
        : [];
    });
    if (staleAcks.length > 0) {
      await store.deleteJudgedAcks({ acks: staleAcks });
      const escalated = staleAcks
        .map((entry) => entry.systemId)
        .filter((id) => built.escalatedAckSystemIds.includes(id));
      if (escalated.length > 0) emitChanged({ systemIds: escalated });
    }

    // Systems whose problems sit ONLY in sources this caller cannot read (or
    // read only in part): not visible above, but not healthy either.
    const hiddenProblemSystems = new Set<string>();
    for (const systemId of globalIssues.keys()) {
      if (inScope.has(systemId)) continue;
      if (scoped.systemIds && !scoped.systemIds.has(systemId)) continue;
      if (readable && !readable.has(systemId)) continue;
      hiddenProblemSystems.add(systemId);
    }

    let scopeSize: number | null = null;
    if (scoped.systemIds) {
      scopeSize = readable
        ? [...scoped.systemIds].filter((id) => readable.has(id)).length
        : scoped.systemIds.size;
    } else if (issueScope.teamScoped && issueScope.enumerated && readable) {
      scopeSize = readable.size;
    } else if (registry.directory?.countReadableSystems) {
      try {
        scopeSize = await registry.directory.countReadableSystems({
          principal,
        });
      } catch {
        scopeSize = null;
      }
    }

    // Honest "healthy" count: exclude systems with a problem in a source the
    // caller cannot see. It is unknown (null) when a source failed (its
    // problems may be missing) or when hidden problems cannot be attributed to
    // readable systems (no directory to tell which systems the caller reads).
    const cannotAttributeHidden =
      !readable && !scoped.systemIds && hiddenProblemSystems.size > 0;
    // "No data" is NOT "Up": a system with no issue whose status nothing
    // measures (the gaps that declare `unmeasured`, i.e. no health check) is
    // counted apart. Unknown (null) when an unmeasured-gap read failed.
    const noDataIds = await unmeasuredSystemIds({
      principal,
      scope: input.scope,
      environmentId: input.environmentId,
      filterIds: filterIds?.filter((id) => !readable || readable.has(id)),
    });
    const withProblem = new Set([...inScope.keys(), ...hiddenProblemSystems]);
    const noData =
      noDataIds === null
        ? null
        : noDataIds.filter((id) => !withProblem.has(id)).length;
    const healthyCount =
      scopeSize === null ||
      noData === null ||
      collected.failedSources.length > 0 ||
      cannotAttributeHidden
        ? null
        : Math.max(
            0,
            scopeSize - inScope.size - hiddenProblemSystems.size - noData,
          );

    // Systems Down or Degraded OUTSIDE the requested scope, through the same
    // gated issues, read filter, environment filter and group rules as the
    // listed groups (so an unreadable system is never counted). Only a real
    // narrowing has an "outside": the "all" scope, a system filter and a guest
    // have none.
    let outsideScope: GetIssuesOutput["outsideScope"] = null;
    if (!guest && !filterIds && scoped.scope !== TRIAGE_ALL_SCOPE && scoped.systemIds) {
      const outside = new Map<string, TriageIssue[]>();
      for (const [systemId, issues] of readableIssues) {
        if (!scoped.systemIds.has(systemId)) outside.set(systemId, issues);
      }
      const outsideBuilt = buildGroups({
        issuesBySystem: outside,
        globalFingerprints,
        describe: new Map(),
        acks,
        snoozes,
        now: at,
        environmentId: input.environmentId,
        includeSnoozed: input.includeSnoozed ?? false,
        includeAcknowledged: true,
      });
      const listedIds = new Set(spanningIssues.map((issue) => issue.id));
      outsideScope = countOutsideScope({
        groups: outsideBuilt.groups,
        isExplained: (systemId) =>
          isExplainedBySpanning({
            issues: filterByEnvironment({
              issues: outside.get(systemId) ?? [],
              environmentId: input.environmentId,
            }),
            listedIds,
          }),
      });
    }

    const earlySignals = guest
      ? null
      : await readEarlySignals({
          principal,
          scopeSystemIds: scoped.systemIds,
          readable,
          environmentId: input.environmentId,
        });

    const groups = guest
      ? built.groups.map((group) => redactGroupForGuest({ group }))
      : built.groups;
    return {
      groups,
      spanningIssues,
      healthy: { count: healthyCount, noData },
      totals: {
        issues: groups.reduce((sum, g) => sum + g.issues.length, 0),
        systems: groups.length,
        folded: groups.reduce((sum, g) => sum + g.foldedTotal, 0),
      },
      snoozed: built.snoozedCount,
      scope: scoped.scope,
      availableScopes: scoped.availableScopes,
      scopeInfo: scoped.info,
      checkedSources: collected.checkedSources,
      inaccessibleSources: collected.inaccessibleSources,
      failedSources: collected.failedSources,
      failedSourcesForVisitors: registry.sources
        .filter(
          ({ id, kinds }) =>
            collected.failedSources.includes(id) &&
            kinds.some((kind) => kind.countsForVisitors),
        )
        .map(({ id }) => id),
      sourceLabels: labelSources([
        ...collected.checkedSources,
        ...collected.inaccessibleSources,
        ...collected.failedSources,
      ]),
      generatedAt: at.toISOString(),
      systemStatuses: systemStatusesOf({ groups }),
      earlySignals,
      outsideScope,
    };
  };

  const readableSystemIds: TriageService["readableSystemIds"] = async ({
    principal,
  }) => {
    const directory = registry.directory;
    if (!directory?.listReadableSystemIds) {
      // A guest must never fall back to "everything": without a directory that
      // can tell which systems are public, show none (fail closed).
      return isGuestPrincipal(principal) ? new Set() : null;
    }
    // A failed lookup is thrown: an empty set would show "No problems found"
    // to someone whose systems are down.
    const ids = await directory.listReadableSystemIds({ principal });
    return ids ? new Set(ids) : new Set();
  };

  /**
   * The systems of a Home scope and environment that `principal` may see
   * problems for (the set `getIssues` reads): the scope resolved as for the
   * Home page, narrowed to the environment, to the systems the principal may
   * read, and, without the global issues rule, to those a team grant covers
   * (`issueScopeSystemIds`, pinned by `home-scope.test.ts`).
   */
  const narrowScopeToVisible = async ({
    principal,
    resolved,
    environmentId,
  }: {
    principal: AuthUser;
    resolved: { systemIds: Set<string> | null };
    environmentId?: string | null;
  }): Promise<string[]> => {
    let scoped = resolved.systemIds;
    const directory = registry.directory;
    if (environmentId && directory?.listSystemIdsInEnvironment) {
      try {
        const inEnvironment = new Set(
          await directory.listSystemIdsInEnvironment({ environmentId }),
        );
        scoped = scoped
          ? new Set([...scoped].filter((id) => inEnvironment.has(id)))
          : inEnvironment;
      } catch (error) {
        logger.warn(
          `[triage] environment systems failed: ${extractErrorMessage(error)}`,
        );
      }
    }
    const readable = await readableSystemIds({ principal });
    // "All" (no scope list) is every readable system; without a directory the
    // set cannot be told, so it is empty rather than "everything".
    const candidates = scoped ? [...scoped] : readable ? [...readable] : [];
    if (candidates.length === 0) return [];
    const issueScope = await issueScopeSystemIds({
      principal,
      readable,
      candidateIds: candidates,
      resolver,
    });
    const visible = issueScope.systemIds;
    return visible ? candidates.filter((id) => visible.has(id)) : candidates;
  };

  const resolveScopeSystems = async ({
    principal,
    scope,
    environmentId,
  }: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
  }): Promise<{ systemIds: string[]; scope: TriageScope }> => {
    // An anonymous visitor has no Home scope (and no personal state).
    if (isGuestPrincipal(principal)) return { systemIds: [], scope: scope ?? TRIAGE_ALL_SCOPE };
    const resolved = await resolveScope({ principal, requested: scope });
    const systemIds = await narrowScopeToVisible({ principal, resolved, environmentId });
    return { systemIds, scope: resolved.scope };
  };

  const scopeSystemIds = async (args: {
    principal: AuthUser;
    scope?: TriageScope;
    environmentId?: string | null;
  }): Promise<string[]> => {
    const { systemIds } = await resolveScopeSystems(args);
    return systemIds;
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
        `[triage] timeline ${registry.timelines[index].id} failed: ${extractErrorMessage(result.reason)}`,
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

    async getScopeSystemIds({ principal, scope, environmentId }) {
      return { systemIds: await scopeSystemIds({ principal, scope, environmentId }) };
    },

    async getCoverageGaps({ principal, scope, environmentId }) {
      const resolved = await resolveScopeSystems({ principal, scope, environmentId });
      return collectCoverageGaps({
        gaps: registry.coverageGaps,
        systemIds: resolved.systemIds,
        principal,
        scope: resolved.scope,
        environmentId,
        listHref: registry.directory?.systemsListHref,
        logger,
      });
    },

    async getCoverageGapSystems({ principal, gapId, scope, environmentId }) {
      const gap = registry.coverageGaps.find((candidate) => candidate.id === gapId);
      if (!gap) return null;
      const resolved = await resolveScopeSystems({ principal, scope, environmentId });
      return {
        systemIds: await listCoverageGapSystems({
          gap,
          systemIds: resolved.systemIds,
          principal,
        }),
      };
    },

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
      // Same gate as getIssues: a caller without the global issues rule sees
      // only the systems a team grant lets it read.
      const issueScope = await issueScopeSystemIds({
        principal,
        readable,
        candidateIds: systemIds,
        resolver,
      });
      const visible = issueScope.systemIds;
      if (visible) systemIds = systemIds.filter((id) => visible.has(id));
      const snapshot = await assembleWall({
        principal,
        trusted: false,
        systemIds,
        title: scoped.scope === TRIAGE_ALL_SCOPE ? ALL_SYSTEMS_TITLE : scoped.info.label,
        environmentId: input.environmentId ?? null,
      });
      // A signed-in wall's tile keys are system ids (`revealIds`).
      return {
        ...snapshot,
        systemStatuses: Object.fromEntries(
          snapshot.tiles.map((tile) => [tile.key, tile.status]),
        ),
      };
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

    async environmentExists({ environmentId }) {
      // Without a directory that knows environments nothing can be told.
      return (
        (await registry.directory?.environmentExists?.({ environmentId })) ??
        true
      );
    },

    async getIssueCount({ principal, scope, environmentId }) {
      const result = await getIssues({ principal, input: { scope, environmentId } });
      return {
        ...countGroups({ groups: result.groups }),
        scope: result.scope,
        systemStatuses: result.systemStatuses,
      };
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
      // The user's own follow-ups (systems they acknowledged or snoozed).
      const followUpState =
        principal.type === "user"
          ? await Promise.all([
              store.listAcks(),
              store.listSnoozes({ userId: principal.id }),
            ]).then(
              ([acks, snoozes]) => ({ ok: true as const, acks, snoozes }),
              (error: unknown) => ({ ok: false as const, error }),
            )
          : undefined;
      // Tasks naming a system are kept only for the systems the caller may see
      // issues for: readable, and (without the global issues rule) covered by
      // a team grant. The same gate as getIssues (`issueScopeSystemIds`).
      const candidateIds = new Set<string>();
      for (const result of settled) {
        if (result.status !== "fulfilled" || !result.value.accessible) continue;
        for (const draft of result.value.tasks) {
          if (draft.systemId !== undefined) candidateIds.add(draft.systemId);
        }
      }
      if (followUpState?.ok && principal.type === "user") {
        for (const [systemId, ack] of followUpState.acks) {
          if (ack.byUserId === principal.id) candidateIds.add(systemId);
        }
        for (const systemId of followUpState.snoozes.keys()) {
          candidateIds.add(systemId);
        }
      }
      const taskScope = await issueScopeSystemIds({
        principal,
        readable: await readableSystemIds({ principal }),
        candidateIds,
        resolver,
      });
      const visible = taskScope.systemIds;
      const tasks: TriageTask[] = [];
      const checkedSources: string[] = [];
      const inaccessibleSources: string[] = [];
      const failedSources: string[] = [];
      for (const [index, result] of settled.entries()) {
        const { id: sourceId } = registry.tasks[index];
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
          const kind = registry.taskKind({ sourceId, kind: draft.kind });
          if (!kind) {
            // A draft naming a kind its source never declared is a contract bug
            // of that plugin: drop it loudly instead of guessing how it reads.
            logger.warn(
              `[triage] task source ${sourceId} reported undeclared kind ${draft.kind}`,
            );
            continue;
          }
          const task: TriageTask = {
            id: `${sourceId}:${draft.localId}`,
            sourceId,
            kind: kind.id,
            kindLabel: resolveText(kind.label),
            rank: kind.order ?? DEFAULT_TASK_RANK,
            title: draft.title,
          };
          if (kind.actionLabel !== undefined) {
            task.actionLabel = resolveText(kind.actionLabel);
          }
          if (kind.dueNoun !== undefined) task.dueNoun = resolveText(kind.dueNoun);
          if (draft.detail !== undefined) task.detail = draft.detail;
          if (draft.dueAt !== undefined) task.dueAt = draft.dueAt;
          if (draft.href !== undefined) task.href = draft.href;
          if (draft.systemId !== undefined) task.systemId = draft.systemId;
          if (task.systemId && visible && !visible.has(task.systemId)) continue;
          tasks.push(task);
        }
      }
      if (followUpState?.ok && principal.type === "user") {
        const { acks, snoozes } = followUpState;
        try {
          const ownIds = [...candidateIds].filter(
            (id) =>
              (acks.get(id)?.byUserId === principal.id || snoozes.has(id)) &&
              (!systemIds || systemIds.has(id)) &&
              (!visible || visible.has(id)),
          );
          const described = await describe(ownIds);
          tasks.push(
            ...deriveFollowUpTasks({
              userId: principal.id,
              acks,
              snoozes,
              systemIds,
              describe: (id) =>
                visible && !visible.has(id) ? undefined : described.get(id),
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
      } else if (followUpState && !followUpState.ok) {
        failedSources.push(FOLLOW_UP_SOURCE_ID);
        logger.warn(
          `[triage] follow-ups failed: ${extractErrorMessage(followUpState.error)}`,
        );
      }
      // Soonest due first; undated after.
      tasks.sort((a, b) =>
        (a.dueAt ?? "￿").localeCompare(b.dueAt ?? "￿"),
      );
      const systemTaskCounts: Record<string, number> = {};
      for (const task of tasks) {
        if (task.systemId === undefined) continue;
        systemTaskCounts[task.systemId] =
          (systemTaskCounts[task.systemId] ?? 0) + 1;
      }
      return {
        tasks,
        systemTaskCounts,
        checkedSources,
        inaccessibleSources,
        failedSources,
        sourceLabels: labelSources([
          ...checkedSources,
          ...inaccessibleSources,
          ...failedSources,
        ]),
      };
    },

    async notifyChanged({ sourceId, systemIds }) {
      try {
        await cache.evict({ sourceId });
        await cache.evict({ sourceId: earlyCacheKey({ sourceId }) });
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
  /**
   * Emits the pending change broadcast NOW, but only when one is waiting
   * (graceful shutdown: a debounced nudge is not lost with the process).
   * A no-op when nothing is pending, so it is safe to call repeatedly.
   */
  flushPending: () => void;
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
    flushPending: () => {
      if (timer) flush();
    },
  };
}
