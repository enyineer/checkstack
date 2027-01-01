import { resolveText, type StatusKind } from "@checkstack/common";
import { overlayStatusVerdicts } from "@checkstack/triage-common";
import type {
  CatalogAccessAuth,
  CatalogAccessCaller,
  SystemActivityItem,
  SystemActivityPage,
  SystemSituation,
} from "@checkstack/catalog-common";
import type {
  SystemHubResult,
  SystemHubStatusPart,
  SystemSituationPart,
} from "@checkstack/catalog-backend-api";
import {
  applyStatusSource,
  mergeActivity,
  mergeSituation,
  runSource,
  SOURCE_TIMEOUT_MS,
  type SourceOutcome,
} from "./merge.logic";
import {
  PLATFORM_SOURCE_IDS,
  PLATFORM_SOURCE_LABELS,
  readAutomationActivity,
  readGitopsActivity,
  readTriageStatus,
  readStatusPageComponents,
} from "./platform-sources";
import type { RegisteredSystemHubContributor } from "./registry";
import { resolveSourceAccess } from "./source-access";

/** Clients for the platform sources, bound to the CALLER (see router). */
export interface SystemHubPlatformClients {
  statusPages: Parameters<typeof readStatusPageComponents>[0]["client"];
  automations: Parameters<typeof readAutomationActivity>[0]["client"];
  gitops: Parameters<typeof readGitopsActivity>[0]["client"];
  triage: Parameters<typeof readTriageStatus>[0]["client"];
}

/**
 * Seam for the banner state (PLAN D10): the `triage` platform plugin owns the
 * per-system issue state, so when it answers it REPLACES the status slices the
 * contributors report (their per-environment statuses are kept). A source that
 * is denied, fails, or has no opinion (`null`) leaves the contributors in
 * charge (see `applyStatusSource`). Wired in `index.ts` with
 * {@link createTriageStatusSource}.
 */
export interface SituationStatusSource {
  sourceId: string;
  /** What it reads, in plain words (`coverage.sourceLabels`). */
  label: string;
  read(context: {
    systemId: string;
    environmentId: string | null;
    user: CatalogAccessCaller;
    clients: SystemHubPlatformClients;
  }): Promise<SystemHubResult<SystemHubStatusPart | null>>;
  /**
   * The issue verdict of other systems (the downstream ones), read as the
   * caller. The contributors report only measured check health for those, so
   * the hub overlays the verdict: every status in a situation is then the ONE
   * system status (`resolveSystemStatus`), the same as the UI and `system.issues`.
   * A system absent from the map has no issue. When the read is denied or
   * fails, the health-only statuses are kept.
   */
  readVerdicts?(context: {
    systemIds: readonly string[];
    environmentId: string | null;
    user: CatalogAccessCaller;
    clients: SystemHubPlatformClients;
  }): Promise<ReadonlyMap<string, StatusKind | null>>;
}

export interface SystemHubServiceDeps {
  listContributors: () => RegisteredSystemHubContributor[];
  /** Environment id -> name for the system (catalog's own tables). */
  resolveEnvironmentNames: (systemId: string) => Promise<Map<string, string>>;
  statusSource?: SituationStatusSource;
  timeoutMs?: number;
  now?: () => Date;
}

export interface SystemHubCallerContext {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  clients: SystemHubPlatformClients;
}

function sourceName({ id, label }: RegisteredSystemHubContributor["contributor"]) {
  return { sourceId: id, label: resolveText(label) };
}

/** Fan-out reads behind `catalog.getSystemSituation` / `getSystemActivity`. */
export function createSystemHubService({
  listContributors,
  resolveEnvironmentNames,
  statusSource,
  timeoutMs = SOURCE_TIMEOUT_MS,
  now = () => new Date(),
}: SystemHubServiceDeps) {
  /** Run one contributor read behind its access gate and time budget. */
  async function readGated<T>({
    contributor,
    systemId,
    user,
    auth,
    read,
  }: {
    contributor: RegisteredSystemHubContributor["contributor"];
    systemId: string;
    user: CatalogAccessCaller;
    auth: CatalogAccessAuth;
    read: () => Promise<SystemHubResult<T>>;
  }): Promise<SourceOutcome<T>> {
    const allowed = await resolveSourceAccess({
      access: contributor.access,
      user,
      auth,
      systemId,
    });
    if (!allowed) {
      return { ...sourceName(contributor), outcome: "inaccessible" };
    }
    return runSource({ ...sourceName(contributor), read, timeoutMs });
  }

  async function readSituation({
    systemId,
    environmentId,
    user,
    auth,
    clients,
  }: SystemHubCallerContext & {
    systemId: string;
    environmentId: string | null;
  }): Promise<SystemSituation> {
    const contributorReads = listContributors().flatMap(({ contributor }) => {
      const readFn = contributor.readSituation;
      if (!readFn) return [];
      return [
        readGated<SystemSituationPart>({
          contributor,
          systemId,
          user,
          auth,
          read: () => readFn({ systemId, environmentId, user, auth }),
        }),
      ];
    });

    const statusRead = statusSource
      ? runSource<SystemHubStatusPart | null>({
          sourceId: statusSource.sourceId,
          label: statusSource.label,
          timeoutMs,
          read: () =>
            statusSource.read({ systemId, environmentId, user, clients }),
        })
      : undefined;

    const statusPagesRead = runSource({
      sourceId: PLATFORM_SOURCE_IDS.statusPages,
      label: PLATFORM_SOURCE_LABELS.statusPages,
      timeoutMs,
      read: () =>
        readStatusPageComponents({ client: clients.statusPages, systemId }),
    });

    const [contributed, statusOutcome, statusPages, environmentNames] =
      await Promise.all([
        Promise.all(contributorReads),
        statusRead,
        statusPagesRead,
        resolveEnvironmentNames(systemId),
      ]);

    // With a dedicated status source that answered, contributor status slices
    // are dropped so the banner has exactly one owner.
    const parts = applyStatusSource({
      contributed,
      statusOutcome,
    });

    const situation = mergeSituation({
      systemId,
      evaluatedAt: now(),
      parts,
      environmentNames,
      statusPages,
      reachSourceIds: new Set([
        PLATFORM_SOURCE_IDS.statusPages,
        ...listContributors()
          .filter(({ contributor }) => contributor.feedsReach)
          .map(({ contributor }) => contributor.id),
      ]),
    });

    // Downstream systems carry measured check health; overlay their issue
    // verdict (as the caller) so they read as the ONE system status.
    const downstreamIds = situation.reach.downstream.map((d) => d.systemId);
    const readVerdicts = statusSource?.readVerdicts;
    if (!statusSource || !readVerdicts || downstreamIds.length === 0) {
      return situation;
    }
    const verdicts = await runSource<ReadonlyMap<string, StatusKind | null>>({
      sourceId: statusSource.sourceId,
      label: statusSource.label,
      timeoutMs,
      read: async () => ({
        accessible: true,
        value: await readVerdicts({
          systemIds: downstreamIds,
          environmentId,
          user,
          clients,
        }),
      }),
    });
    if (verdicts.outcome !== "ok") return situation;
    return {
      ...situation,
      reach: {
        ...situation.reach,
        downstream: overlayStatusVerdicts({
          items: situation.reach.downstream,
          verdicts: verdicts.value,
        }),
      },
    };
  }

  async function readActivity({
    systemId,
    limit,
    before,
    user,
    auth,
    clients,
  }: SystemHubCallerContext & {
    systemId: string;
    limit: number;
    before: Date | undefined;
  }): Promise<SystemActivityPage> {
    const cutoff = before ?? now();
    const contributorReads = listContributors().flatMap(({ contributor }) => {
      const readFn = contributor.readActivity;
      if (!readFn) return [];
      return [
        readGated<SystemActivityItem[]>({
          contributor,
          systemId,
          user,
          auth,
          read: () => readFn({ systemId, before: cutoff, limit, user, auth }),
        }),
      ];
    });
    const platformReads = [
      runSource({
        sourceId: PLATFORM_SOURCE_IDS.automations,
        label: PLATFORM_SOURCE_LABELS.automations,
        timeoutMs,
        read: () =>
          readAutomationActivity({
            client: clients.automations,
            systemId,
            before: cutoff,
            limit,
          }),
      }),
      runSource({
        sourceId: PLATFORM_SOURCE_IDS.gitops,
        label: PLATFORM_SOURCE_LABELS.gitops,
        timeoutMs,
        read: () =>
          readGitopsActivity({
            client: clients.gitops,
            systemId,
            before: cutoff,
            limit,
          }),
      }),
    ];
    const outcomes = await Promise.all([...contributorReads, ...platformReads]);
    return mergeActivity({ outcomes, limit, before: cutoff });
  }

  return { readSituation, readActivity };
}

export type SystemHubService = ReturnType<typeof createSystemHubService>;
