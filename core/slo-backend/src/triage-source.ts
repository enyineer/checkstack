import {
  deriveSloSignal,
  sloAccess,
  type SloSignalRow,
  pluginMetadata,
} from "@checkstack/slo-common";
import {
  defineTriageIssueKind,
  type TriageIssueDraft,
} from "@checkstack/triage-common";
import {
  signalToDraft,
  type TriageChangeNotifier,
  type TriageIssueSource,
} from "@checkstack/triage-backend-api";

/**
 * The triage issue kind this plugin reports.
 */
/** The qualified id of this plugin's triage issue source. */
export const SLO_TRIAGE_SOURCE_ID = "slo.issues";

export const SLO_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "slo",
  label: "SLO",
  reason: "SLO",
  // No `countsForVisitors`: an SLO is an internal target. The service can work
  // fine while the month's target is already missed.
});

/** The slice of `SloService` the source needs. */
export interface SloObjectiveLister {
  listObjectives(): Promise<SloSignalRow["objective"][]>;
}

/** The slice of `SloEngine` the source needs. */
export interface SloStatusComputer {
  computeStatus(args: {
    objective: SloSignalRow["objective"];
  }): Promise<SloSignalRow["status"]>;
}

/**
 * Pure deriver: one triage issue per breaching, degraded or at-risk objective,
 * keyed by objective id. Reuses the dashboard's `deriveSloSignal`, so Home and
 * the dashboard agree on what counts as a problem.
 *
 * The gate resource is the OBJECTIVE id: SLO team grants (`slo.slo`) are keyed
 * on objectives, not systems.
 */
export function deriveSloTriageDrafts({
  rows,
}: {
  rows: SloSignalRow[];
}): TriageIssueDraft[] {
  const drafts: TriageIssueDraft[] = [];
  for (const row of rows) {
    const signal = deriveSloSignal(row);
    if (!signal) continue;
    drafts.push(
      signalToDraft({
        systemId: row.objective.systemId,
        dedupeKey: row.objective.id,
        kind: SLO_TRIAGE_KIND.id,
        signal,
        extra: { gateResourceId: row.objective.id },
      }),
    );
  }
  return drafts;
}

/**
 * The SLO triage source. Reads EVERY objective from the durable
 * `slo_objectives` table and computes its status (pod-independent); triage
 * caches the result on the shared cache and gates it on `slo.read` (global
 * rule, or a team grant on the objective).
 */
export function createSloTriageSource({
  service,
  engine,
  notifier,
}: {
  service: SloObjectiveLister;
  engine: SloStatusComputer;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return {
    id: SLO_TRIAGE_SOURCE_ID,
    label: "SLOs",
    kinds: [SLO_TRIAGE_KIND],
    accessRule: sloAccess.slo.read,
    readAll: async () => {
      const objectives = await service.listObjectives();
      const rows = await Promise.all(
        objectives.map(async (objective) => ({
          objective,
          status: await engine.computeStatus({ objective }),
        })),
      );
      return deriveSloTriageDrafts({ rows });
    },
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}
