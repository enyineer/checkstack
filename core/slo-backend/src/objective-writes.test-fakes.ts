import { mock } from "bun:test";
import type { SloObjective } from "@checkstack/slo-common";
import type { SloWriteEngine } from "./objective-writes";

/** Recording fakes for the write path's side-effect collaborators. */
export function createWriteSideEffectFakes() {
  const reconcileObjective = mock(async (_args: { objective: SloObjective }) => {});
  const engine: SloWriteEngine = { reconcileObjective };
  const invalidateForMutation = mock(
    async (_args: { objectiveId: string; systemId: string }) => {},
  );
  const broadcast = mock(async (_args: { signal: unknown; payload: unknown }) => {});
  return {
    engine,
    reconcileObjective,
    cache: { invalidateForMutation },
    invalidateForMutation,
    signalService: { broadcast },
    broadcast,
  };
}
