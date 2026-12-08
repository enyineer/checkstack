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
} from "./extension-point";
import {
  mergeActivity,
  mergeSituation,
  runSource,
  SOURCE_TIMEOUT_MS,
  type SourceOutcome,
} from "./merge.logic";
import {
  PLATFORM_SOURCE_IDS,
  readAutomationActivity,
  readGitopsActivity,
  readStatusPageComponents,
} from "./platform-sources";
import type { RegisteredSystemHubContributor } from "./registry";
import { resolveSourceAccess } from "./source-access";

/** Clients for the platform sources, bound to the CALLER (see router). */
export interface SystemHubPlatformClients {
  statusPages: Parameters<typeof readStatusPageComponents>[0]["client"];
  automations: Parameters<typeof readAutomationActivity>[0]["client"];
  gitops: Parameters<typeof readGitopsActivity>[0]["client"];
}

/**
 * Seam for the banner state (PLAN D10): once the `triage` platform plugin
 * owns the per-system issue state, it is plugged in here and REPLACES the
 * status slices the contributors report. Until then the hub derives the
 * status from the contributors (the health-check contributor carries it).
 */
export interface SituationStatusSource {
  sourceId: string;
  read(context: {
    systemId: string;
    environmentId: string | null;
    user: CatalogAccessCaller;
  }): Promise<SystemHubResult<SystemHubStatusPart>>;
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
      return { sourceId: contributor.sourceId, outcome: "inaccessible" };
    }
    return runSource({ sourceId: contributor.sourceId, read, timeoutMs });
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
      ? runSource<SystemSituationPart>({
          sourceId: statusSource.sourceId,
          timeoutMs,
          read: async () => {
            const result = await statusSource.read({
              systemId,
              environmentId,
              user,
            });
            return result.accessible
              ? { accessible: true, value: { status: result.value } }
              : result;
          },
        })
      : undefined;

    const statusPagesRead = runSource({
      sourceId: PLATFORM_SOURCE_IDS.statusPages,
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

    // With a dedicated status source, contributor status slices are dropped
    // so the banner has exactly one owner.
    const parts: SourceOutcome<SystemSituationPart>[] = statusOutcome
      ? [
          ...contributed.map((o) =>
            o.outcome === "ok"
              ? { ...o, value: { ...o.value, status: undefined } }
              : o,
          ),
          statusOutcome,
        ]
      : contributed;

    return mergeSituation({
      systemId,
      evaluatedAt: now(),
      parts,
      environmentNames,
      statusPages,
    });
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
