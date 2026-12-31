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
 *
 * A trigger that declares `requiredAccessRules` is only reported while the
 * automation's service account holds them: nothing is read from a connection
 * on behalf of an automation that may not receive it.
 */
import type {
  AutomationTriggerConfigReader,
  EnabledTriggerConfig,
  RunAsAccess,
} from "@checkstack/automation-backend-api";
import type { AutomationStore } from "./automation-store";
import type { TriggerRegistry } from "./trigger-registry";

export function createTriggerConfigReader({
  automationStore,
  triggerRegistry,
  resolveRunAsAccess,
}: {
  automationStore: Pick<AutomationStore, "listEnabled">;
  triggerRegistry: Pick<TriggerRegistry, "getTrigger">;
  /** Undefined when the service account no longer exists. */
  resolveRunAsAccess: (id: string) => Promise<RunAsAccess | undefined>;
}): AutomationTriggerConfigReader {
  /** A failed lookup throws: "could not check" is not "stop watching". */
  const mayReceive = async ({
    event,
    runAs,
    accounts,
  }: {
    event: string;
    runAs: string | null | undefined;
    accounts: Map<string, Promise<RunAsAccess | undefined>>;
  }): Promise<boolean> => {
    const rules = triggerRegistry.getTrigger(event)?.requiredAccessRules ?? [];
    if (rules.length === 0) return true;
    if (!runAs) return false;
    const account = accounts.get(runAs) ?? resolveRunAsAccess(runAs);
    accounts.set(runAs, account);
    const access = await account;
    return (
      access !== undefined &&
      rules.every((rule) => access.holdsRule({ rule: rule.qualifiedId }))
    );
  };

  return {
    async listEnabledTriggerConfigs({ eventIds }) {
      if (eventIds.length === 0) return [];
      const wanted = new Set(eventIds);
      const automations = await automationStore.listEnabled();
      const result: EnabledTriggerConfig[] = [];
      const accounts = new Map<string, Promise<RunAsAccess | undefined>>();
      for (const automation of automations) {
        for (const trigger of automation.definition.triggers) {
          if (!wanted.has(trigger.event)) continue;
          const { runAs } = automation;
          if (!(await mayReceive({ event: trigger.event, runAs, accounts }))) {
            continue;
          }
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
