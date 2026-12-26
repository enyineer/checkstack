import { stringify as stringifyYaml } from "yaml";
import type { AutomationDefinition } from "@checkstack/automation-common";
import type { AssistantRequest } from "@checkstack/ai-frontend";

/**
 * The assistant request for "Ask the assistant" in the editor: a starter
 * prompt plus the current (possibly unsaved) draft as YAML, so the assistant
 * proposes an update with `automation.update` / `automation.propose` instead
 * of guessing what is on screen. The person reads the prompt, so it names the
 * automation; the id the tools need travels with the attached draft.
 */
export function buildAskAssistantRequest({
  definition,
  automationId,
}: {
  definition: AutomationDefinition;
  automationId?: string;
}): AssistantRequest {
  const target =
    automationId === undefined
      ? "a new automation I have not saved yet"
      : `the automation "${definition.name}"`;
  const draft = stringifyYaml(definition);
  return {
    prompt: `Help me improve ${target}. Review it and propose changes. What I want changed: `,
    context: [
      {
        label: "Current draft automation",
        content:
          automationId === undefined
            ? draft
            : `# Automation id: ${automationId}\n${draft}`,
        language: "yaml",
      },
    ],
  };
}
