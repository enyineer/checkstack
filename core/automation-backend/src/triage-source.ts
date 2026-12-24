import type { SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute } from "@checkstack/common";
import {
  automationAccess,
  automationResourceTypes,
  automationRoutes, pluginMetadata } from "@checkstack/automation-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
} from "@checkstack/triage-common";
import {
  filterAccessibleIds,
  type SystemAccessResolver,
  type TriageChangeNotifier,
  type TriageIssueSource,
  type TriageTaskDraft,
  type TriageTaskSource,
} from "@checkstack/triage-backend-api";
import { and, eq, gte, inArray } from "drizzle-orm";
import * as schema from "./schema";
import { automationRuns, automations } from "./schema";

/**
 * The triage issue kind this plugin reports.
 */
export const AUTOMATION_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "automation",
  label: "Automation",
  reason: "Failed automation",
});

/** Qualified triage source ids (issues and "My tasks"). */
export const AUTOMATION_TRIAGE_SOURCE_ID = "automation.issues";
export const AUTOMATION_TASK_SOURCE_ID = "automation.tasks";

/** The "My tasks" kind of an automation with a failed run. */
export const AUTOMATION_FAILED_TASK_KIND = {
  id: "automation.failed",
  label: "Automation failed",
  actionLabel: "Open the failed run",
} as const;

/** A run failing within this window is a Home issue on its system. */
export const AUTOMATION_ISSUE_WINDOW_MS = 60 * 60 * 1000;
/** A run failing within this window is a "My tasks" item for its managers. */
export const AUTOMATION_TASK_WINDOW_MS = 24 * 60 * 60 * 1000;

/** One run row, projected to what triage needs. */
export interface AutomationRunRow {
  id: string;
  automationId: string;
  automationName: string;
  /** Every system the run was about; empty when its trigger is not about one. */
  systemIds: string[];
  status: string;
  errorMessage: string | null;
  startedAt: Date;
}

/** Durable reads behind the automation triage sources. */
export interface AutomationRunReader {
  /** Failed runs started at or after `since` (uses the status index). */
  listFailedRunsSince(args: { since: Date }): Promise<AutomationRunRow[]>;
  /** Successful runs of `automationIds` started at or after `since`. */
  listSuccessfulRunsSince(args: {
    since: Date;
    automationIds: string[];
  }): Promise<AutomationRunRow[]>;
}

const runHref = (run: AutomationRunRow): string =>
  resolveRoute(automationRoutes.routes.runDetail, {
    automationId: run.automationId,
    runId: run.id,
  });

/**
 * Pure deriver: one issue per (automation, system) whose NEWEST run in the
 * window failed - a later successful run for the same system clears it. Keyed
 * by the automation id, folding the number of failed runs, and GATED on the
 * automation id (automation team grants are keyed on automations).
 */
export function deriveAutomationTriageDrafts({
  failedRuns,
  successfulRuns,
}: {
  failedRuns: readonly AutomationRunRow[];
  successfulRuns: readonly AutomationRunRow[];
}): TriageIssueDraft[] {
  const keyOf = (run: AutomationRunRow, systemId: string) =>
    `${run.automationId}\u0000${systemId}`;
  const lastSuccess = new Map<string, number>();
  for (const run of successfulRuns) {
    for (const systemId of run.systemIds) {
      const key = keyOf(run, systemId);
      lastSuccess.set(
        key,
        Math.max(lastSuccess.get(key) ?? 0, run.startedAt.getTime()),
      );
    }
  }
  const groups = new Map<
    string,
    { systemId: string; newest: AutomationRunRow; oldest: AutomationRunRow; count: number }
  >();
  for (const run of failedRuns) {
    for (const systemId of run.systemIds) {
      const key = keyOf(run, systemId);
      const group = groups.get(key);
      if (!group) {
        groups.set(key, { systemId, newest: run, oldest: run, count: 1 });
        continue;
      }
      group.count += 1;
      if (run.startedAt > group.newest.startedAt) group.newest = run;
      if (run.startedAt < group.oldest.startedAt) group.oldest = run;
    }
  }
  const linkRule = automationAccess.read.qualifiedId;
  const drafts: TriageIssueDraft[] = [];
  for (const [key, { systemId, newest, oldest, count }] of groups) {
    if ((lastSuccess.get(key) ?? 0) > newest.startedAt.getTime()) continue;
    const draft: TriageIssueDraft = {
      systemId,
      dedupeKey: newest.automationId,
      kind: AUTOMATION_TRIAGE_KIND.id,
      severity: "warn",
      title: `Automation failed: ${newest.automationName}`,
      since: oldest.startedAt.toISOString(),
      foldedCount: count,
      foldedUnit: "runs",
      href: runHref(newest),
      accessRule: linkRule,
      gateResourceId: newest.automationId,
    };
    if (newest.errorMessage) draft.detail = newest.errorMessage;
    drafts.push(draft);
  }
  return drafts;
}

/**
 * The automation triage source: recently failed runs that were about a
 * system. Read from the durable runs table (identical on every pod);
 * triage gates it on `automation.read` per AUTOMATION id. Change detection is
 * announced by the run store when a run finishes (the 15 s cache TTL bounds the rest).
 */
export function createAutomationTriageSource({
  reader,
  notifier,
  now = () => new Date(),
}: {
  reader: AutomationRunReader;
  /** Told by the run store when a run finishes, so Home refreshes at once. */
  notifier?: Pick<TriageChangeNotifier, "subscribe">;
  now?: () => Date;
}): TriageIssueSource {
  return {
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
    id: AUTOMATION_TRIAGE_SOURCE_ID,
    label: "Automation runs",
    kinds: [AUTOMATION_TRIAGE_KIND],
    accessRule: automationAccess.read,
    resourceType: automationResourceTypes.automation,
    readAll: async () => {
      const since = new Date(now().getTime() - AUTOMATION_ISSUE_WINDOW_MS);
      const failedRuns = await reader.listFailedRunsSince({ since });
      if (failedRuns.length === 0) return [];
      const successfulRuns = await reader.listSuccessfulRunsSince({
        since,
        automationIds: [...new Set(failedRuns.map((r) => r.automationId))],
      });
      return deriveAutomationTriageDrafts({ failedRuns, successfulRuns });
    },
  };
}

/**
 * Pure: one task per automation with a failed run in the window, newest
 * failure first. Runs tied to a system outside `systemIds` are skipped; runs
 * without a system stay (they belong to no scope).
 */
export function deriveAutomationFailedTasks({
  failedRuns,
  systemIds,
}: {
  failedRuns: readonly AutomationRunRow[];
  systemIds: string[] | null;
}): Array<TriageTaskDraft & { automationId: string }> {
  const inScope = systemIds ? new Set(systemIds) : null;
  const newestByAutomation = new Map<
    string,
    { run: AutomationRunRow; count: number }
  >();
  for (const run of failedRuns) {
    if (inScope && run.systemIds.length > 0 && !run.systemIds.some((id) => inScope.has(id))) continue;
    const entry = newestByAutomation.get(run.automationId);
    if (!entry) {
      newestByAutomation.set(run.automationId, { run, count: 1 });
      continue;
    }
    entry.count += 1;
    if (run.startedAt > entry.run.startedAt) entry.run = run;
  }
  return [...newestByAutomation.values()]
    .toSorted((a, b) => b.run.startedAt.getTime() - a.run.startedAt.getTime())
    .map(({ run, count }) => {
      const task: TriageTaskDraft & { automationId: string } = {
        automationId: run.automationId,
        localId: run.automationId,
        kind: AUTOMATION_FAILED_TASK_KIND.id,
        title: `Automation failed: ${run.automationName}`,
        detail:
          count > 1
            ? `${count} failed runs in 24 h${run.errorMessage ? `: ${run.errorMessage}` : ""}`
            : (run.errorMessage ?? "Run failed"),
        href: runHref(run),
      };
      const systemId = run.systemIds.find((id) => !inScope || inScope.has(id));
      if (systemId) task.systemId = systemId;
      return task;
    });
}

/**
 * "My tasks" source: automations with a failed run in the last 24 h, for
 * principals who may MANAGE them (`automation.manage` globally, or a team
 * grant on the automation). Automations record no creator, so "my
 * automations" means "automations I can fix".
 */
export function createAutomationTaskSource({
  reader,
  resolver,
  now = () => new Date(),
}: {
  reader: AutomationRunReader;
  resolver: SystemAccessResolver;
  now?: () => Date;
}): TriageTaskSource {
  return {
    id: AUTOMATION_TASK_SOURCE_ID,
    label: "Automation runs",
    kinds: [AUTOMATION_FAILED_TASK_KIND],
    readForPrincipal: async ({ principal, systemIds }) => {
      const candidates = deriveAutomationFailedTasks({
        failedRuns: await reader.listFailedRunsSince({
          since: new Date(now().getTime() - AUTOMATION_TASK_WINDOW_MS),
        }),
        systemIds,
      });
      const { accessible, ids } = await filterAccessibleIds({
        principal,
        accessRule: automationAccess.manage,
        resourceType: automationResourceTypes.automation,
        ids: candidates.map((t) => t.automationId),
        resolver,
      });
      const allowed = new Set(ids);
      return {
        accessible,
        tasks: candidates
          .filter((t) => allowed.has(t.automationId))
          .map(({ automationId: _automationId, ...task }) => task),
      };
    },
  };
}

/** The Postgres-backed {@link AutomationRunReader}. */
export function createAutomationRunReader({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): AutomationRunReader {
  const select = () =>
    db
      .select({
        id: automationRuns.id,
        automationId: automationRuns.automationId,
        automationName: automations.name,
        systemIds: automationRuns.systemIds,
        status: automationRuns.status,
        errorMessage: automationRuns.errorMessage,
        startedAt: automationRuns.startedAt,
      })
      .from(automationRuns)
      .innerJoin(automations, eq(automations.id, automationRuns.automationId));
  return {
    listFailedRunsSince: ({ since }) =>
      select().where(
        and(
          eq(automationRuns.status, "failed"),
          gte(automationRuns.startedAt, since),
        ),
      ),
    listSuccessfulRunsSince: async ({ since, automationIds }) => {
      if (automationIds.length === 0) return [];
      return select().where(
        and(
          inArray(automationRuns.automationId, automationIds),
          eq(automationRuns.status, "success"),
          gte(automationRuns.startedAt, since),
        ),
      );
    },
  };
}
