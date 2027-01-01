import {
  resolveRoute,
  statusKindOrUndefined,
  type InferClient,
} from "@checkstack/common";
import type {
  SystemActivityItem,
  SystemStatusPageComponent,
} from "@checkstack/catalog-common";
import type { StatusPageApi } from "@checkstack/status-page-common";
import {
  automationRoutes,
  RUN_RESULT_LABELS,
  runResult,
  runResultToKind,
  type AutomationApi,
} from "@checkstack/automation-common";
import type { GitOpsApi, ProvenanceEvent } from "@checkstack/gitops-common";
import {
  verdictsFromGroups,
  type TriageApi,
  type TriageGroup,
} from "@checkstack/triage-common";
import type {
  SystemHubResult,
  SystemHubStatusPart,
} from "@checkstack/catalog-backend-api";
import type { SituationStatusSource } from "./hub-service";

/**
 * Platform data the hub reads ITSELF (domain -> platform is the allowed
 * direction): status pages, automation runs and GitOps sync history. Every
 * call goes through a client bound to the CALLER (see `router.ts`), so the
 * platform's own authorization applies; an access-denied error becomes an
 * inaccessible source in `runSource`.
 */

/** Source ids of the platform sources (stable, shown in `coverage`). */
export const PLATFORM_SOURCE_IDS = {
  statusPages: "status-page",
  automations: "automation",
  gitops: "gitops",
  triage: "triage",
} as const;

/** What each platform source reads, in plain words (`coverage.sourceLabels`). */
export const PLATFORM_SOURCE_LABELS = {
  statusPages: "status pages",
  automations: "automation runs",
  gitops: "GitOps syncs",
  triage: "open issues",
} as const;

/** The GitOps kind catalog registers for systems. */
export const GITOPS_SYSTEM_KIND = "System";

type StatusPageClient = Pick<InferClient<typeof StatusPageApi>, "listSystemReferences">;
type AutomationClient = Pick<InferClient<typeof AutomationApi>, "listRunsForSystem">;
type TriageClient = Pick<InferClient<typeof TriageApi>, "getIssues">;
type GitOpsClient = Pick<InferClient<typeof GitOpsApi>, "listProvenanceEvents">;

/** The status page components showing the system. */
export async function readStatusPageComponents({
  client,
  systemId,
}: {
  client: StatusPageClient;
  systemId: string;
}): Promise<SystemHubResult<SystemStatusPageComponent[]>> {
  const { pages } = await client.listSystemReferences({ systemId });
  return {
    accessible: true,
    value: pages.flatMap((page) =>
      page.components.map((component) => ({
        statusPageId: page.id,
        statusPageName: page.name,
        label: component.label,
        published: page.published,
      })),
    ),
  };
}

/** Automation runs for the system, as activity entries. */
export async function readAutomationActivity({
  client,
  systemId,
  before,
  limit,
}: {
  client: AutomationClient;
  systemId: string;
  before: Date;
  limit: number;
}): Promise<SystemHubResult<SystemActivityItem[]>> {
  const { automations } = await client.listRunsForSystem({
    systemId,
    before,
    limit,
  });
  const items: SystemActivityItem[] = automations.flatMap((automation) =>
    automation.runs.map((run) => ({
      id: `${PLATFORM_SOURCE_IDS.automations}:${run.id}`,
      sourceId: PLATFORM_SOURCE_IDS.automations,
      kind: "automation-run" as const,
      at: run.startedAt,
      title:
        `${automation.name}: ${RUN_RESULT_LABELS[runResult(run)].toLowerCase()}${run.problem ? ` · ${run.problem}` : ""}`.slice(0, 200),
      status:
        statusKindOrUndefined(runResultToKind(run)) ?? null,
      actor: automation.name,
      href: resolveRoute(automationRoutes.routes.runDetail, {
        automationId: automation.id,
        runId: run.id,
      }),
    })),
  );
  return { accessible: true, value: items };
}

/** A catalog entity reference such as `component:default/ledger-service`. */
const ENTITY_REF = /^[A-Za-z]+:[^/]+\/(?<name>.+)$/;

/**
 * A readable name for where a synced entity comes from. An imported catalog
 * entity (`host:port/component:default/ledger-service`) reads as its own name;
 * a manifest file reads as `file (repository)`. The raw host and reference
 * never reach the activity list.
 */
export function gitopsSourceLabel({
  repository,
  filePath,
}: {
  repository: string;
  filePath: string;
}): string {
  const ref = ENTITY_REF.exec(filePath);
  if (ref?.groups?.name) return ref.groups.name;
  return `${filePath} (${repository})`;
}

/** One-line title of a GitOps sync event. The commit is on the GitOps page. */
export function gitopsEventTitle(event: ProvenanceEvent): string {
  const source = gitopsSourceLabel(event);
  switch (event.outcome) {
    case "created": {
      return `Created from ${source}`;
    }
    case "updated": {
      return `Synced from ${source}`;
    }
    case "deleted": {
      return `Deleted: removed from ${source}`;
    }
    case "failed": {
      const reason = event.errorMessage ? ` · ${event.errorMessage}` : "";
      return `Sync failed from ${source}${reason}`.slice(0, 200);
    }
  }
}

/** GitOps sync history of the system itself, as activity entries. */
export async function readGitopsActivity({
  client,
  systemId,
  before,
  limit,
}: {
  client: GitOpsClient;
  systemId: string;
  before: Date;
  limit: number;
}): Promise<SystemHubResult<SystemActivityItem[]>> {
  const { events } = await client.listProvenanceEvents({
    kind: GITOPS_SYSTEM_KIND,
    entityIds: [systemId],
    before,
    limit,
  });
  return {
    accessible: true,
    value: events.map((event) => ({
      id: `${PLATFORM_SOURCE_IDS.gitops}:${event.id}`,
      sourceId: PLATFORM_SOURCE_IDS.gitops,
      kind: "gitops-sync" as const,
      at: event.at,
      title: gitopsEventTitle(event),
      status: event.outcome === "failed" ? "degraded" : null,
      actor: "GitOps",
      href: null,
    })),
  };
}

/**
 * The banner status from the system's triage group (PLAN D10). `null` = no
 * opinion: no group for the system, or a group whose issues are all neutral
 * (status `null`), so the contributors keep the status (a system with no data
 * must not read as "up" just because triage lists no issue for it).
 */
export function triageGroupToStatusPart({
  group,
}: {
  group: Pick<TriageGroup, "status" | "since" | "issues"> | undefined;
}): SystemHubStatusPart | null {
  if (!group?.status) return null;
  const since = group.since ? new Date(group.since) : null;
  return {
    status: group.status,
    since: since && !Number.isNaN(since.getTime()) ? since : null,
    sinceEnvironmentId: null,
    environments: [],
    scopedStatuses: group.issues.map((issue) => ({
      environmentId: issue.environmentId,
      status: issue.status,
    })),
  };
}

/** Read the system's triage group through the caller's own client. */
export async function readTriageStatus({
  client,
  systemId,
  environmentId,
}: {
  client: TriageClient;
  systemId: string;
  environmentId: string | null;
}): Promise<SystemHubResult<SystemHubStatusPart | null>> {
  const result = await client.getIssues({
    systemId,
    environmentId,
    includeAcknowledged: true,
    includeSnoozed: true,
  });
  const group = result.groups.find((g) => g.systemId === systemId);
  return { accessible: true, value: triageGroupToStatusPart({ group }) };
}

/** `triage.getIssues` caps `systemIds` at this many ids per call. */
const TRIAGE_SYSTEM_IDS_PER_CALL = 500;

/**
 * The issue verdict of each given system, read through the caller's own triage
 * client (so triage's own gates and the caller's source grants narrow it).
 * A system absent from the map has no issue; a `null` verdict means only
 * neutral issues (a minor incident). Feed the map to `overlayStatusVerdicts`.
 */
export async function readTriageVerdicts({
  client,
  systemIds,
  environmentId,
}: {
  client: TriageClient;
  systemIds: readonly string[];
  environmentId: string | null;
}): Promise<Map<string, TriageGroup["status"]>> {
  const verdicts = new Map<string, TriageGroup["status"]>();
  for (let i = 0; i < systemIds.length; i += TRIAGE_SYSTEM_IDS_PER_CALL) {
    const result = await client.getIssues({
      systemIds: systemIds.slice(i, i + TRIAGE_SYSTEM_IDS_PER_CALL),
      environmentId,
      includeAcknowledged: true,
      includeSnoozed: true,
    });
    for (const [id, status] of verdictsFromGroups({ groups: result.groups })) {
      verdicts.set(id, status);
    }
  }
  return verdicts;
}

/** The triage {@link SituationStatusSource}. */
export function createTriageStatusSource(): SituationStatusSource {
  return {
    sourceId: PLATFORM_SOURCE_IDS.triage,
    label: PLATFORM_SOURCE_LABELS.triage,
    read: ({ systemId, environmentId, clients }) =>
      readTriageStatus({ client: clients.triage, systemId, environmentId }),
    readVerdicts: ({ systemIds, environmentId, clients }) =>
      readTriageVerdicts({ client: clients.triage, systemIds, environmentId }),
  };
}
