import type { TriggerRegistry } from "../trigger-registry";

/**
 * A stored trigger payload at its trigger's CURRENT payload schema version.
 *
 * Payloads are persisted (dwell snapshots, run rows) stamped with the version
 * they were written at. A snapshot older than the registered trigger's version
 * runs the trigger's migration chain before it is replayed into a run. A
 * trigger that is no longer registered, a snapshot already at the current
 * version, or a migration that throws returns the payload as stored: replaying
 * an old payload must never be the thing that fails a dwell.
 */
export async function migrateTriggerPayload({
  triggers,
  eventId,
  payload,
  storedVersion,
}: {
  triggers: Pick<TriggerRegistry, "getTrigger">;
  eventId: string;
  payload: Record<string, unknown>;
  storedVersion: number;
}): Promise<Record<string, unknown>> {
  const trigger = triggers.getTrigger(eventId);
  if (!trigger || storedVersion >= trigger.payloadVersion) return payload;
  try {
    const migrated = await trigger.payloadVersioned.migrateRecord({
      version: storedVersion,
      data: payload,
    });
    return migrated.data as Record<string, unknown>;
  } catch {
    return payload;
  }
}
