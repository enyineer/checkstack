import { mock } from "bun:test";
import type { SloObjective, SloStatus } from "@checkstack/slo-common";
import type { SloWriteEngine } from "./objective-writes";

/** A fixed status the fake engine reports (test-only). */
export function fakeSloStatus({ objective }: { objective: SloObjective }): SloStatus {
  return {
    objectiveId: objective.id,
    systemId: objective.systemId,
    target: objective.target,
    windowDays: objective.windowDays,
    healthCheckConfigurationId: objective.healthCheckConfigurationId,
    healthCheckConfigurationName: null,
    currentAvailability: 99.5,
    strictAvailability: 99.5,
    errorBudgetTotalMinutes: 43,
    errorBudgetConsumedMinutes: 30,
    errorBudgetConsumedStrictMinutes: 30,
    errorBudgetRemainingMinutes: 13,
    errorBudgetRemainingPercent: 30,
    burnRate: null,
    dependencyExclusion: objective.dependencyExclusion,
    isBreaching: false,
    hasOpenDowntime: false,
    attribution: [],
  };
}

/** Recording fakes for the write path's side-effect collaborators. */
export function createWriteSideEffectFakes() {
  const reconcileObjective = mock(async (_args: { objective: SloObjective }) => {});
  const computeStatus = mock(async ({ objective }: { objective: SloObjective }) =>
    fakeSloStatus({ objective }),
  );
  const publishBudget = mock(async (_args: { objectiveId: string }) => {});
  const logger = { warn: mock((_message: string) => {}) };
  const engine: SloWriteEngine = { reconcileObjective, computeStatus, publishBudget };
  const invalidateForMutation = mock(
    async (_args: { objectiveId: string; systemId: string }) => {},
  );
  const broadcast = mock(async (_args: { signal: unknown; payload: unknown }) => {});
  return {
    engine,
    reconcileObjective,
    computeStatus,
    publishBudget,
    logger,
    cache: { invalidateForMutation },
    invalidateForMutation,
    signalService: { broadcast },
    broadcast,
  };
}
