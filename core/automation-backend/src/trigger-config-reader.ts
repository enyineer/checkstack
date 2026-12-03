/**
 * Read-only view of the trigger declarations of ENABLED automations.
 *
 * Some plugin-owned triggers need to know WHAT to watch before any event
 * exists - e.g. a polling trigger (Jira issue lifecycle) must know which
 * connection/project pairs enabled automations reference, so it only polls
 * what is actually in use. This reader exposes exactly that, generically: the
 * platform knows nothing about the trigger's config shape; the owning plugin
 * parses `config` with its own schema.
 *
 * It reads straight from the shared `automations` table on every call, so the
 * answer is identical on every pod and reflects a create / edit / disable
 * immediately (no per-pod subscription bookkeeping that would only refresh at
 * boot).
 */
import type { AutomationStore } from "./automation-store";

/** One trigger declaration of an enabled automation. */
export interface EnabledTriggerConfig {
  automationId: string;
  /** The trigger's operator-assigned id, when set. */
  triggerId?: string;
  /** Fully qualified trigger event id (e.g. `integration-jira.issue_created`). */
  event: string;
  /** The raw stored trigger config - parse it with the trigger's own schema. */
  config: Record<string, unknown> | undefined;
}

export interface AutomationTriggerConfigReader {
  /**
   * Every trigger declaration of an enabled automation whose `event` is one of
   * `eventIds`.
   */
  listEnabledTriggerConfigs(args: {
    eventIds: ReadonlyArray<string>;
  }): Promise<EnabledTriggerConfig[]>;
}

export function createTriggerConfigReader({
  automationStore,
}: {
  automationStore: Pick<AutomationStore, "listEnabled">;
}): AutomationTriggerConfigReader {
  return {
    async listEnabledTriggerConfigs({ eventIds }) {
      if (eventIds.length === 0) return [];
      const wanted = new Set(eventIds);
      const automations = await automationStore.listEnabled();
      const result: EnabledTriggerConfig[] = [];
      for (const automation of automations) {
        for (const trigger of automation.definition.triggers) {
          if (!wanted.has(trigger.event)) continue;
          result.push({
            automationId: automation.id,
            triggerId: trigger.id,
            event: trigger.event,
            config: trigger.config,
          });
        }
      }
      return result;
    },
  };
}
