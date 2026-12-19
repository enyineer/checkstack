import { stringify as stringifyYaml } from "yaml";
import type { AutomationDefinition } from "@checkstack/automation-common";
import type { AssistantRequest } from "@checkstack/ai-frontend";

/**
 * The assistant request for "Ask the assistant to change this": a starter
 * prompt plus the current (possibly unsaved) draft as YAML, so the assistant
 * proposes an update with `automation.update` / `automation.propose` instead
 * of guessing what is on screen.
 */
export function buildAskAssistantRequest({
  definition,
  automationId,
}: {
  definition: AutomationDefinition;
  automationId?: string;
}): AssistantRequest {
  const target = automationId
    ? `automation ${automationId} (unsaved edits below)`
    : "a new automation I have not saved yet";
  return {
    prompt: `Help me improve ${target}. Review it and propose changes. What I want changed: `,
    context: [
      {
        label: "Current draft automation",
        content: stringifyYaml(definition),
        language: "yaml",
      },
    ],
  };
}
