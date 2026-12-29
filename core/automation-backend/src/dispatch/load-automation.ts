import type { AutomationStore } from "../automation-store";
import type { LoadedAutomation } from "./types";

/** The automation as the dispatch engine uses it, or undefined once deleted. */
export async function loadAutomation({
  automationStore,
  automationId,
}: {
  automationStore: Pick<AutomationStore, "getById">;
  automationId: string;
}): Promise<LoadedAutomation | undefined> {
  const automation = await automationStore.getById(automationId);
  return (
    automation && {
      id: automation.id,
      name: automation.name,
      status: automation.status,
      definition: automation.definition,
      runAs: automation.runAs ?? null,
    }
  );
}
