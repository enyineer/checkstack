import { z } from "zod";
import type { JobSpec, WorkerSpec } from "@checkstack/backend-api";

/**
 * Persisted queue names (derived from the plugin id and these ids, pinned by
 * `scripts/persisted-ids.test.ts`): `oncall-page-step`, `oncall-page-sweep`,
 * `oncall-on-call-check`, `oncall-page-sync`, `oncall-page-sync-sweep`,
 * `oncall-page-handoff`, `oncall-page-problem-check`.
 */

/**
 * One delayed job per page step. `notify` sends the level at `(level, cycle)`
 * and arms the next timer; `timeout` fires when that level's time ran out and
 * decides the next step. Both re-read the page and are idempotent on
 * `(pageId, kind, cycle, level)`, so a retry, a duplicate or a late job is a
 * no-op.
 */
export const pageStepWorker = {
  id: "page-step",
  label: "Alert the people on call",
  // A page nobody was paged for in time ends, see `PagingService`.
  staleAfterSeconds: "never",
  retries: 5,
} satisfies WorkerSpec;
export const PageStepPayloadSchema = z.object({
  pageId: z.string(),
  kind: z.enum(["notify", "timeout"]),
  level: z.number().int().min(0),
  cycle: z.number().int().min(0),
});
export type PageStepPayload = z.infer<typeof PageStepPayloadSchema>;

/** Deterministic job id: N pods scheduling the same step keep one job. */
export function pageStepJobId({
  pageId,
  kind,
  level,
  cycle,
}: PageStepPayload): string {
  return `${kind}-${pageId}-${cycle}-${level}`;
}

/** Every minute: re-arm the timer of any open page whose delayed job was lost. */
export const pageSweepJob = {
  id: "page-sweep",
  label: "Check for on-call alerts that got stuck",
  intervalSeconds: 60,
} satisfies JobSpec;

/**
 * Every minute: end pages whose problem is over, and page for problems nobody
 * was paged for.
 */
export const pageProblemCheckJob = {
  id: "page-problem-check",
  label: "Match on-call alerts with open problems",
  intervalSeconds: 60,
} satisfies JobSpec;

/**
 * One attempt to raise or close a page's alert in another tool. Separate from
 * the page steps: a slow tool never holds up the people on call. The page row
 * says what is due, so a duplicate or late job does nothing.
 */
export const pageHandoffWorker = {
  id: "page-handoff",
  label: "Raise or close an on-call alert in another tool",
  // Decided per page: closing an alert is never too late.
  staleAfterSeconds: "never",
  retries: 3,
} satisfies WorkerSpec;
export const PageHandoffPayloadSchema = z.object({ pageId: z.string() });

/** One job per state of the page and attempt. */
export function pageHandoffJobId({
  pageId,
  attempt,
}: {
  pageId: string;
  attempt: string;
}): string {
  return `handoff-${pageId}-${attempt}`;
}

/** Every minute: detect handoffs ("who is on call" changed) and emit once per change. */
export const onCallCheckJob = {
  id: "on-call-check",
  label: "Check who is on call",
  intervalSeconds: 60,
} satisfies JobSpec;

/** How overdue a timer must be before the sweep steps in (the queue's own latency). */
export const SWEEP_GRACE_MS = 30_000;

/**
 * Delivery of the page sync outbox of one page and target. One job per outbox
 * row (deterministic id, so a duplicate enqueue is one job); a job drains every
 * pending row of its page and target IN ORDER, so a later job finds nothing to
 * do. A failed delivery throws and the queue retries.
 */
export const pageSyncWorker = {
  id: "page-sync",
  label: "Send an on-call alert to another tool",
  // Decided per event: closing an external incident is never too late.
  staleAfterSeconds: "never",
  retries: 5,
} satisfies WorkerSpec;
export const PageSyncPayloadSchema = z.object({
  pageId: z.string(),
  targetId: z.string(),
});
export type PageSyncPayload = z.infer<typeof PageSyncPayloadSchema>;

/** Deterministic job id: one job per outbox row. */
export function pageSyncJobId({
  pageId,
  targetId,
  rowId,
}: PageSyncPayload & { rowId: string }): string {
  return `sync-${pageId}-${targetId}-${rowId}`;
}

/** Every minute: re-enqueue the delivery of outbox rows whose job was lost. */
export const pageSyncSweepJob = {
  id: "page-sync-sweep",
  label: "Send on-call alerts another tool missed",
  intervalSeconds: 60,
} satisfies JobSpec;
