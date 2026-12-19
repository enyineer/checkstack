/**
 * Keep outcome latches in step with the automations that own them.
 *
 * A `first` / `all` latch means "already fired for the current met period".
 * It is only meaningful for the exact trigger it was taken for, so:
 *
 *   - delete: the FK cascade removes the latches (and this decorator deletes
 *     them explicitly as well);
 *   - disable (toggle or `status: disabled`): every latch is dropped, so a
 *     re-enabled automation starts fresh;
 *   - update: the latches of every trigger whose event / target / behavior /
 *     config changed, or that was removed, are dropped.
 *
 * The router and the GitOps reconcile both write through this store (the
 * shared write path in `automation-writes.ts`). The latch fingerprint (a stale
 * latch is treated as absent by the gate) and the stalled sweeper remain the
 * backstop for anything else.
 */
import type { AutomationDefinition } from "@checkstack/automation-common";
import { extractErrorMessage } from "@checkstack/common";
import type { Logger } from "@checkstack/backend-api";

import type { AutomationStore } from "../automation-store";
import type { LatchStore } from "../dispatch/latch-store";
import { outcomeTriggerFingerprint } from "../dispatch/outcome-gate";
import { deriveTriggerId } from "../dispatch/trigger-subscriber";

/** Trigger ids whose latch no longer applies after `before` -> `after`. */
export function staleLatchTriggerIds({
  before,
  after,
}: {
  before: AutomationDefinition;
  after: AutomationDefinition;
}): string[] {
  const fingerprints = (definition: AutomationDefinition) =>
    new Map(
      definition.triggers.map((t) => [
        t.id ?? deriveTriggerId(t),
        outcomeTriggerFingerprint(t),
      ]),
    );
  const next = fingerprints(after);
  return [...fingerprints(before)]
    .filter(([id, fingerprint]) => next.get(id) !== fingerprint)
    .map(([id]) => id);
}

export function withOutcomeLatchCleanup({
  store,
  latchStore,
  logger,
}: {
  store: AutomationStore;
  latchStore: LatchStore;
  logger?: Logger;
}): AutomationStore {
  const cleanup = async (
    automationId: string,
    triggerIds?: ReadonlyArray<string>,
  ) => {
    try {
      await latchStore.deleteForAutomation({ automationId, triggerIds });
    } catch (error) {
      // The sweeper and the fingerprint are the backstop; never fail the write.
      logger?.warn(
        `Failed to clear outcome latches for automation ${automationId}: ${extractErrorMessage(error)}`,
      );
    }
  };
  return {
    ...store,
    async update(input, options) {
      const before = await store.getById(input.id);
      const updated = await store.update(input, options);
      if (updated.status === "disabled") {
        await cleanup(updated.id);
      } else if (before && input.definition !== undefined) {
        await cleanup(
          updated.id,
          staleLatchTriggerIds({
            before: before.definition,
            after: updated.definition,
          }),
        );
      }
      return updated;
    },
    async toggle(id, enabled, options) {
      const updated = await store.toggle(id, enabled, options);
      if (!enabled) await cleanup(id);
      return updated;
    },
    async delete(id, options) {
      await store.delete(id, options);
      await cleanup(id);
    },
  };
}
