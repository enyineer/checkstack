import { defineMessages, toStoredText, type StoredText } from "@checkstack/common";
import type { StoryLinkInput } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the automation problem stories. Keys are
 * `automation.<name>`; `{name}` placeholders are filled from the stored params.
 */
export const automationProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    failedAtStep: "Automation “{automation}” failed at step “{step}”",
    failedRepeatedAtStep: "Automation “{automation}” failed {times} in a row at step “{step}”",
    failed: "Automation “{automation}” failed",
    failedRepeated: "Automation “{automation}” failed {times} in a row",
    symptomStepFailed: "A step failed",
    itemRun: "Latest run",
    stepName: "{name}",
    itemBuiltInStep: "A built-in step",
    itemStepContext: "In automation “{automation}”",
    factError: "Error",
    factFailedInARow: "Failed runs in a row",
    factStep: "Step",
    userProblemTitle: "{title}",
    userSymptom: "Reported by automation “{automation}”",
    userItemDetails: "Details the automation attached",
    userFactField: "{name}",
    linkAutomation: "Automation {automation}",
    linkOpenRun: "Open run",
    linkOpenAutomation: "Open automation",
    brokenHeadline: "Automation “{automation}” refers to something that no longer exists",
    brokenSymptom: "It cannot run as it is written",
    brokenFactWhat: "What is wrong",
    brokenFactWhere: "Where",
  },
});

/** The link namespace the automation frontend resolves. */
export const AUTOMATION_STORY_NAMESPACE = "automation";

/**
 * The resource id of a "run" link. A run page needs the automation id and the
 * run id, and a link carries one id, so both travel together.
 */
export function automationRunLinkId({
  automationId,
  runId,
}: {
  automationId: string;
  runId: string;
}): string {
  return `${automationId}:${runId}`;
}

/** Split an {@link automationRunLinkId}; null for a malformed id. */
export function parseAutomationRunLinkId({
  resourceId,
}: {
  resourceId: string;
}): { automationId: string; runId: string } | null {
  const at = resourceId.indexOf(":");
  if (at <= 0 || at === resourceId.length - 1) return null;
  return { automationId: resourceId.slice(0, at), runId: resourceId.slice(at + 1) };
}

/** A story link to an automation (resolved to its current name by automation-frontend). */
export function automationStoryLink({
  automationId,
  automationName,
  role,
  label,
}: {
  automationId: string;
  automationName: string;
  role: StoryLinkInput["role"];
  label?: StoredText;
}): StoryLinkInput {
  return {
    namespace: AUTOMATION_STORY_NAMESPACE,
    kindId: "automation",
    label:
      label ??
      toStoredText({
        ref: automationProblemMessages.linkAutomation,
        params: { automation: automationName },
      }),
    resourceType: "automation.automation",
    resourceId: automationId,
    role,
  };
}

/** A story link to one run of an automation ("Open run"). */
export function automationRunStoryLink({
  automationId,
  runId,
  role,
}: {
  automationId: string;
  runId: string;
  role: StoryLinkInput["role"];
}): StoryLinkInput {
  return {
    namespace: AUTOMATION_STORY_NAMESPACE,
    kindId: "run",
    label: toStoredText({ ref: automationProblemMessages.linkOpenRun }),
    resourceType: "automation.run",
    resourceId: automationRunLinkId({ automationId, runId }),
    role,
  };
}
