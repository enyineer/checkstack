import type { EventBus } from "@checkstack/backend-api";
import {
  incidentLifecycleChangedHook,
  type IncidentLifecycleChangedPayload,
} from "@checkstack/incident-common";

/**
 * Incident cross-plugin hooks.
 *
 * The `incident.created` / `.updated` / `.resolved` hooks were removed in
 * Phase 4 (§10.1): incidents are now the reactive `incident` entity, whose
 * change deriver fires the matching `incident.created` / `.updated` /
 * `.resolved` trigger events through Stage-1 routing.
 *
 * `lifecycleChanged` is a distinct, lower-level cross-plugin hook: it fires on
 * EVERY incident lifecycle mutation (create, update — including a health
 * override added / changed / cleared —, resolve, delete, and the auto-incident
 * paths), carrying `{ incidentId, systemIds, action }`. Unlike the reactive
 * `incident` entity change (state `{ status, severity, systemIds }`, so an
 * override-only edit emits nothing), this catches override changes, which
 * `@checkstack/slo-backend` needs to open/close incident-forced SLO downtime.
 * The hook (id + payload schema) lives in `@checkstack/incident-common` so
 * consumers subscribe without depending on this backend.
 */
export const incidentHooks = {
  lifecycleChanged: incidentLifecycleChangedHook,
} as const;

/**
 * Emit `incident.lifecycle.changed` on the distributed event bus. THE single
 * place the hook is fired, so every incident lifecycle path - the RPC router,
 * the bulk paths, AND the automation actions - shares identical guard
 * semantics and can never drift. The hook is `bestEffort`: the incident write
 * is already committed by the time this runs, so the bus logs and swallows a
 * delivery failure instead of turning a successful mutation into a
 * client/run error - consumers reconcile on the next lifecycle event. A no-op
 * when no event bus is wired (tests).
 */
export async function emitIncidentLifecycleChanged({
  eventBus,
  payload,
}: {
  eventBus: EventBus | undefined;
  payload: IncidentLifecycleChangedPayload;
}): Promise<void> {
  if (!eventBus) return;
  await eventBus.emit(incidentLifecycleChangedHook, payload);
}
