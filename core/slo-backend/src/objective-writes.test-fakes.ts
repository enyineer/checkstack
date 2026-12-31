import { mock } from "bun:test";
import type { SloObjective } from "@checkstack/slo-common";
import type { SloWriteEngine } from "./objective-writes";

/** Recording fakes for the write path's side-effect collaborators. */
export function createWriteSideEffectFakes() {
  const reconcileObjective = mock(async (_args: { objective: SloObjective }) => {});
  const publishBudget = mock(async (_args: { objectiveId: string }) => {});
  const logger = { warn: mock((_message: string) => {}) };
  const engine: SloWriteEngine = { reconcileObjective, publishBudget };
  const invalidateForMutation = mock(
    async (_args: { objectiveId: string; systemId: string }) => {},
  );
  const broadcast = mock(async (_args: { signal: unknown; payload: unknown }) => {});
  return {
    engine,
    reconcileObjective,
    publishBudget,
    logger,
    cache: { invalidateForMutation },
    invalidateForMutation,
    signalService: { broadcast },
    broadcast,
  };
}
