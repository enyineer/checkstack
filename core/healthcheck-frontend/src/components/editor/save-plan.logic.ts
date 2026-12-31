/**
 * The page's ONE Save as an ordered plan (pure): the check first, then every
 * system write, then the plugin parts. See `save-plan.logic.test.ts`.
 *
 * Failure semantics:
 * - The check step failing stops the plan (systems and parts need the check).
 * - Creating returns the new id; the page switches to the edit URL at once,
 *   so a retry runs an UPDATE (never a second create, never a duplicate check).
 * - A system or part failing does not stop the others; it stays staged and is
 *   listed with Retry.
 */
import { extractErrorMessage, resolveText, type Text } from "@checkstack/common";
import type { SystemWrite } from "../assignments/staged-systems.logic";

export type SaveStep =
  /** Create the check (needs the healthcheck create capability). */
  | { kind: "createConfig" }
  /**
   * Create the check AND assign the first system in one call, for a caller
   * who manages that system but may not create checks on their own
   * (`createAndAssign` is authorized by the system).
   */
  | { kind: "createAndAssign"; write: Extract<SystemWrite, { kind: "associate" }> }
  | { kind: "updateConfig" }
  | { kind: "system"; write: SystemWrite }
  | { kind: "part"; partId: string; label: string };

/** A stable key of a step (result rows, retry). */
export function stepKey(step: SaveStep): string {
  switch (step.kind) {
    case "createConfig":
    case "updateConfig": {
      return "config";
    }
    case "createAndAssign": {
      return "config";
    }
    case "system": {
      return `system:${step.write.systemId}`;
    }
    case "part": {
      return `part:${step.partId}`;
    }
  }
}

/** The label of a step in the result list. */
export function stepLabel(step: SaveStep): string {
  switch (step.kind) {
    case "createConfig":
    case "updateConfig": {
      return "Check";
    }
    case "createAndAssign": {
      return `Check and ${step.write.systemName}`;
    }
    case "system": {
      return step.write.systemName;
    }
    case "part": {
      return step.label;
    }
  }
}

export interface BuildSavePlanInput {
  /** Saved check id; `undefined` = create. */
  configurationId: string | undefined;
  /** The check's own fields changed (always true in create). */
  configDirty: boolean;
  /** May the caller create checks without a system (`createConfiguration`)? */
  canCreateConfig: boolean;
  systemWrites: ReadonlyArray<SystemWrite>;
  /** Dirty plugin parts, in registration order. */
  parts: ReadonlyArray<{ id: string; label: Text }>;
}

/** The ordered steps of one Save. Empty when nothing changed. */
export function buildSavePlan({
  configurationId,
  configDirty,
  canCreateConfig,
  systemWrites,
  parts,
}: BuildSavePlanInput): SaveStep[] {
  const steps: SaveStep[] = [];
  let writes = [...systemWrites];
  if (configurationId === undefined) {
    const firstAssociate = writes.find(
      (write): write is Extract<SystemWrite, { kind: "associate" }> => write.kind === "associate",
    );
    if (!canCreateConfig && firstAssociate) {
      steps.push({ kind: "createAndAssign", write: firstAssociate });
      writes = writes.filter((write) => write !== firstAssociate);
      // The retention override of that system still needs its own write.
      if (firstAssociate.retention) {
        writes.unshift({
          kind: "retention",
          systemId: firstAssociate.systemId,
          systemName: firstAssociate.systemName,
          retention: firstAssociate.retention,
        });
      }
    } else {
      steps.push({ kind: "createConfig" });
    }
  } else if (configDirty) {
    steps.push({ kind: "updateConfig" });
  }
  for (const write of writes) steps.push({ kind: "system", write });
  for (const part of parts) steps.push({ kind: "part", partId: part.id, label: resolveText(part.label) });
  return steps;
}

export interface SaveStepResult {
  key: string;
  label: string;
  ok: boolean;
  message?: string;
}

/**
 * The systems whose every write of this save succeeded. A system with a failed
 * write stays staged, so the next save retries it.
 */
export function savedSystemIds({
  steps,
  results,
}: {
  steps: ReadonlyArray<SaveStep>;
  results: ReadonlyArray<SaveStepResult>;
}): Set<string> {
  const ids = (ok: boolean) =>
    results
      .filter((result) => result.ok === ok && result.key.startsWith("system:"))
      .map((result) => result.key.slice("system:".length));
  const saved = new Set(ids(true));
  // createAndAssign wrote its system with the check.
  for (const step of steps) if (step.kind === "createAndAssign") saved.add(step.write.systemId);
  for (const failed of ids(false)) saved.delete(failed);
  return saved;
}

export interface SaveOutcome {
  /** The check id after the save (set by a create step). */
  configurationId: string | undefined;
  results: SaveStepResult[];
  /** The check step failed: nothing else ran. */
  aborted: boolean;
}

/**
 * Run the plan in order. `run` performs one step and, for a create step,
 * returns the new check id. A throw marks the step failed with its message.
 */
export async function executeSavePlan({
  steps,
  configurationId,
  run,
}: {
  steps: ReadonlyArray<SaveStep>;
  configurationId: string | undefined;
  run: (props: { step: SaveStep; configurationId: string | undefined }) => Promise<string | void>;
}): Promise<SaveOutcome> {
  let id = configurationId;
  const results: SaveStepResult[] = [];
  for (const step of steps) {
    const isConfigStep =
      step.kind === "createConfig" || step.kind === "createAndAssign" || step.kind === "updateConfig";
    if (!isConfigStep && id === undefined) {
      results.push({ key: stepKey(step), label: stepLabel(step), ok: false, message: "The check was not saved." });
      continue;
    }
    try {
      const created = await run({ step, configurationId: id });
      if (typeof created === "string") id = created;
      results.push({ key: stepKey(step), label: stepLabel(step), ok: true });
    } catch (error) {
      results.push({
        key: stepKey(step),
        label: stepLabel(step),
        ok: false,
        message: extractErrorMessage(error, "Could not save"),
      });
      if (isConfigStep) return { configurationId: id, results, aborted: true };
    }
  }
  return { configurationId: id, results, aborted: false };
}
