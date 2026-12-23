import { z } from "zod";
import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";

/**
 * Persisted queue names (derived from the plugin id and these ids, pinned by
 * `scripts/persisted-ids.test.ts`): `problems-sweep`, `problems-housekeeping`,
 * `problems-timer`, `problems-dispatch`.
 */

/** Every minute: fire missed close timers and drain the outbox. */
export const sweepJob = { id: "sweep", label: "Check for problems that are due to close", intervalSeconds: 60 } satisfies JobSpec;

/** Daily: retention of closed problems, old source-event ids and dispatched outbox rows. */
export const housekeepingJob = { id: "housekeeping", label: "Delete old problems", cron: "23 3 * * *" } satisfies JobSpec;

/** One delayed job per (problem, closeAt): closes the problem when it is due. */
export const timerWorker = { id: "timer", label: "Close a problem", staleAfterSeconds: "never", retries: 3 } satisfies WorkerSpec;
export const TimerPayloadSchema = z.object({ problemId: z.string() });

/** Kicked after a commit that wrote outbox rows; drains every due row. */
export const dispatchWorker = { id: "dispatch", label: "Tell others about a problem", staleAfterSeconds: "never", retries: 3 } satisfies WorkerSpec;
export const DispatchPayloadSchema = z.object({ problemId: z.string().optional() });

/** Deterministic job ids, so N pods scheduling the same thing keep one job. */
export function timerJobId({ problemId, closeAt }: { problemId: string; closeAt: Date }): string {
  return `timer:${problemId}:${closeAt.getTime()}`;
}
export function dispatchJobId({ problemId, seq }: { problemId: string; seq: number }): string {
  return `dispatch:${problemId}:${seq}`;
}
