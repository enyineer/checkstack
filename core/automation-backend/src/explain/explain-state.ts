import type { Logger } from "@checkstack/common";
import type { AutomationDefinition } from "@checkstack/automation-common";
import type { RunAsAccess } from "@checkstack/automation-backend-api";
import type { AutomationHealthStateProvider } from "@checkstack/automation-backend-api/host";
import {
  SUBJECT_SCOPE_ROOT,
  runSubjectScope,
  type RunSubject,
} from "@checkstack/automation-common";
import {
  enrichRunScopeWithOutcomes,
  enrichScopeWithState,
} from "../dispatch/state-scope";
import type { DispatchDeps } from "../dispatch/types";
import { collectOutcomeConditions } from "../outcomes/outcome-conditions";
import type { HealthSource } from "./explain-condition";

/**
 * The live state an explanation evaluates against, laid over the scope it
 * rebuilds from the run's trigger payload.
 */
export interface ExplainStateScope {
  /**
   * The run's whole saved scope (so `health.*`, `variables.*` and the
   * runtime `artifacts.*` are what the run saw), or `{ health }` from a live
   * read through the same `enrichScopeWithState` dispatch uses.
   */
  values: Record<string, unknown>;
  source: HealthSource;
}

/**
 * Pick the state an explanation should read. Prefers the run's durable
 * scope snapshot (`automation_run_state`, kept while a run is in flight or
 * waiting). Without one, resolves health the way dispatch does at run start:
 * `enrichScopeWithState` for the trigger's context system plus `uses_state`.
 * Without a health provider there is nothing to read.
 */
export async function resolveExplainState({
  snapshot,
  definition,
  contextKey,
  healthStateProvider,
  logger,
  outcomes,
  subject,
  runAsAccess,
}: {
  snapshot?: Record<string, unknown>;
  /** The run's subject, for conditions on "this run's system" (live reads only). */
  subject?: RunSubject;
  definition: AutomationDefinition;
  contextKey: string | null;
  healthStateProvider: AutomationHealthStateProvider | undefined;
  logger: Logger;
  /** The service account whose access a live read is held to, as in dispatch. */
  runAsAccess: RunAsAccess | undefined;
  /**
   * Read outcome conditions live the way dispatch does (as the automation's
   * runAs). Absent: outcome conditions are explained as not read.
   */
  outcomes?: {
    deps: Pick<
      DispatchDeps,
      "outcomeConditions" | "rpcClientForApplication" | "entityResolverFor"
    >;
    runAs: string | null;
  };
}): Promise<ExplainStateScope> {
  if (snapshot) return { values: snapshot, source: "run-snapshot" };
  const values: Record<string, unknown> = {};
  if (subject) values[SUBJECT_SCOPE_ROOT] = runSubjectScope(subject);
  const hasOutcomes =
    outcomes !== undefined && collectOutcomeConditions(definition).length > 0;
  if (!healthStateProvider && !hasOutcomes) return { values, source: "none" };
  if (healthStateProvider) {
    const scope = await enrichScopeWithState({
      scope: {},
      client: healthStateProvider,
      logger,
      contextKey,
      usesState: definition.uses_state,
      transitionWindowMinutes: definition.state_window_minutes,
      runAsAccess,
    });
    values.health = scope.health;
  }
  if (outcomes && hasOutcomes) {
    await enrichRunScopeWithOutcomes({
      scope: values,
      deps: { ...outcomes.deps, logger },
      automation: { definition, runAs: outcomes.runAs },
    });
  }
  return { values, source: "live" };
}
