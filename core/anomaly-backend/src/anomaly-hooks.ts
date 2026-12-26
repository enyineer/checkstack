import type { EmitHookFn, OutboxExecutor } from "@checkstack/backend-api";
import {
  anomalyHooks,
  type AnomalyHookPayload,
} from "@checkstack/anomaly-common";
import { AnomalyEntityStateSchema } from "./anomaly-entity";

/** The slice of an `anomaly` entity change the hooks are derived from. */
export interface AnomalyEntityChange {
  id: string;
  prev: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
  occurredAt: string;
}

/**
 * Decide which anomaly hook (if any) an `anomaly` entity change is. Every
 * write path (detector, suppression, GitOps, system-deletion cleanup) ends in
 * the entity, so this is the one place the hooks are derived.
 *
 * - detected: the row is now `anomaly` and was not before (new, or a
 *   suspicion confirmed, or a recovered one back).
 * - cleared: a row that WAS `anomaly` is now `recovered` or gone.
 * A suspicion that never confirmed announces nothing.
 */
export function anomalyHookOf({
  change,
}: {
  change: AnomalyEntityChange;
}):
  | { event: "detected" | "cleared"; payload: AnomalyHookPayload }
  | undefined {
  const prev = change.prev ? AnomalyEntityStateSchema.safeParse(change.prev) : undefined;
  const next = change.next ? AnomalyEntityStateSchema.safeParse(change.next) : undefined;
  const wasAnomaly = prev?.success === true && prev.data.state === "anomaly";
  const isAnomaly = next?.success === true && next.data.state === "anomaly";
  const facts = (next?.success ? next.data : prev?.success ? prev.data : undefined);
  if (!facts) return undefined;
  const payload: AnomalyHookPayload = {
    anomalyId: change.id,
    systemId: facts.systemId,
    environmentId: facts.environmentId,
    configurationId: facts.configurationId,
    signal: facts.signal,
    kind: facts.kind,
    startedAt: facts.startedAt,
    confirmedAt: facts.confirmedAt,
    occurredAt: change.occurredAt,
  };
  if (isAnomaly && !wasAnomaly) return { event: "detected", payload };
  if (wasAnomaly && !isAnomaly) return { event: "cleared", payload };
  return undefined;
}

/**
 * Record the anomaly hook a state change maps to (nothing for other changes)
 * through `tx`, the transaction that made the change, so the outbox event
 * commits or rolls back with the table write.
 */
export async function announceAnomalyChange({
  emitHook,
  change,
  tx,
}: {
  emitHook: EmitHookFn;
  change: AnomalyEntityChange;
  tx: OutboxExecutor;
}): Promise<void> {
  const hook = anomalyHookOf({ change });
  if (!hook) return;
  await emitHook({
    hook: hook.event === "detected" ? anomalyHooks.detected : anomalyHooks.cleared,
    payload: hook.payload,
    tx,
  });
}
