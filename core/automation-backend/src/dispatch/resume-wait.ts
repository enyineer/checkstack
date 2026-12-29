import type { AutomationStore } from "../automation-store";
import { resumeRun } from "./engine";
import { endRun } from "./execution";
import { loadAutomation } from "./load-automation";
import type { DispatchDeps, LoadedAutomation, LoadedWaitLock } from "./types";

/**
 * The automation of the run that holds a wait. A wait whose run is gone is
 * dropped; a run whose automation is gone ends.
 */
export async function automationOfWait({
  deps,
  automationStore,
  lock,
}: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  lock: LoadedWaitLock;
}): Promise<LoadedAutomation | undefined> {
  const run = await deps.runStore.loadRun(lock.runId);
  if (!run) {
    await deps.runStore.deleteWaitLock(lock.id);
    return undefined;
  }
  const automation = await loadAutomation({
    automationStore,
    automationId: run.automationId,
  });
  if (!automation) {
    await endRun({
      deps,
      runId: lock.runId,
      status: "failed",
      errorMessage: "The automation was deleted while the run was waiting",
    });
  }
  return automation;
}

/** Continue a run after a wait that ends by time: a delay or a step retry. */
export async function resumeWait({
  deps,
  automationStore,
  lock,
  dueAt,
}: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  lock: LoadedWaitLock;
  dueAt: Date | undefined;
}): Promise<void> {
  const automation = await automationOfWait({ deps, automationStore, lock });
  if (!automation) return;
  await resumeRun(deps, {
    runId: lock.runId,
    waitLockId: lock.id,
    automation,
    waitedAtPath: lock.actionPath,
    dueAt,
  });
}
