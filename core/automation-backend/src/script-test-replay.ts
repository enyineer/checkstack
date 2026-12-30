/**
 * Replay support for the in-UI script test panel.
 *
 * Reconstructs an editable {@link ScriptTestContext} from a real automation
 * run so an operator can debug a `run_script` / `run_shell` action against
 * the data a past (or in-flight) run actually saw, instead of a synthetic
 * sample.
 *
 * Data sources, in order of durability:
 *   - `automation_runs` — always present; gives `trigger.event` +
 *     `trigger.payload`.
 *   - `automation_artifacts` — persisted per run; rebuilt into the
 *     `artifacts.<actionId>.<localName>` record a run itself holds.
 *   - `automation_run_state.scopeSnapshot` — present only while the run is
 *     in-flight / suspended (cleared at terminal status). When available it
 *     supplies `var` and `repeat`; otherwise those are empty, which is fine
 *     for editing a fresh test.
 *
 * Pure data-shaping over already-fetched rows so it is unit-testable without
 * a DB.
 */
import type { ScriptTestContext } from "@checkstack/automation-common";
import { bindStoredArtifacts } from "./dispatch/scope";
import type { DispatchDeps } from "./dispatch/types";
import { redactSensitive } from "./explain/example-scope";

export type ReplayDeps = Pick<DispatchDeps, "registries">;

export interface ReplayRunRow {
  triggerEventId: string;
  triggerPayload: Record<string, unknown>;
}

export interface ReplayArtifactRow {
  artifactType: string;
  actionId: string | null;
  schemaVersion: number;
  data: Record<string, unknown>;
}

/**
 * Build the `artifacts` record of a run, `artifacts.<actionId>.<localName>`,
 * with the same binding the engine uses (callers pass rows oldest first).
 */
export async function buildReplayArtifacts({
  rows,
  deps,
}: {
  rows: ReplayArtifactRow[];
  deps: ReplayDeps;
}): Promise<Record<string, unknown>> {
  const scope: Record<string, unknown> = {};
  await bindStoredArtifacts({ scope, deps, artifacts: rows });
  return isRecord(scope.artifacts) ? scope.artifacts : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractRepeat(
  snapshot: Record<string, unknown> | undefined,
): ScriptTestContext["repeat"] {
  const repeat = snapshot?.repeat;
  if (!isRecord(repeat)) return undefined;
  if (typeof repeat.index !== "number") return undefined;
  return {
    index: repeat.index,
    ...(repeat.item === undefined ? {} : { item: repeat.item }),
  };
}

/**
 * Assemble the editable replay context from already-fetched run rows.
 *
 * @param run - the `automation_runs` row (trigger source of truth)
 * @param artifacts - persisted artifacts for the run, chronological
 * @param scopeSnapshot - `automation_run_state.scopeSnapshot` if the run is
 *   still in-flight / suspended, else undefined
 */
export async function buildReplayContext({
  run,
  artifacts,
  scopeSnapshot,
  deps,
}: {
  run: ReplayRunRow;
  artifacts: ReplayArtifactRow[];
  scopeSnapshot?: Record<string, unknown>;
  deps: ReplayDeps;
}): Promise<ScriptTestContext> {
  // The stored scope is the engine's own: its key is `variables`.
  const vars = isRecord(scopeSnapshot?.variables) ? scopeSnapshot.variables : {};
  const repeat = extractRepeat(scopeSnapshot);

  return {
    trigger: {
      event: run.triggerEventId,
      payload: run.triggerPayload,
    },
    artifacts: {
      ...(await buildReplayArtifacts({ rows: artifacts, deps })),
      // A run in flight also holds what it read from earlier runs.
      ...(isRecord(scopeSnapshot?.artifacts) ? scopeSnapshot.artifacts : {}),
    },
    var: vars,
    ...(repeat ? { repeat } : {}),
  };
}

/**
 * Apply the SAME key redaction `getExampleScope` uses (`redactSensitive`) to
 * a replayed context, so the script test panel, "Test this step", the filter
 * test and the example values all show identical values for one run. Stored
 * run data already has resolved secret values masked; this hides anything
 * under an obviously sensitive key (token, password, api key, ...) too.
 */
export function redactReplayContext({
  context,
}: {
  context: ScriptTestContext;
}): ScriptTestContext {
  return {
    ...context,
    ...(context.trigger
      ? {
          trigger: {
            ...context.trigger,
            payload: redactSensitive({ value: context.trigger.payload }),
          },
        }
      : {}),
    artifacts: redactSensitive({ value: context.artifacts }),
    var: redactSensitive({ value: context.var }),
    ...(context.repeat
      ? {
          repeat: {
            ...context.repeat,
            ...(context.repeat.item === undefined
              ? {}
              : { item: redactSensitive({ value: context.repeat.item }) }),
          },
        }
      : {}),
  };
}
