/**
 * Save-time advice for conditions on "this run's system" (`target: {
 * subject: true }`): such a condition needs the run to be about a system.
 * When no trigger of the automation provides a subject and no `set_subject`
 * step may have run before the condition, every run reaches it with an
 * empty subject and it always takes its `ifNoSubject` branch, so it is
 * reported as a WARNING (non-blocking) with a fix.
 *
 * The rule itself lives in `automation-common` (`subjectConditionWarnings`)
 * and is shared with the editor's "This run's system" chip.
 */
import {
  subjectConditionWarnings,
  type AutomationDefinition,
} from "@checkstack/automation-common";

import type { TriggerRegistry } from "../trigger-registry";

export { NO_SUBJECT_SOURCE_MESSAGE } from "@checkstack/automation-common";

export interface SubjectWarning {
  path: Array<string | number>;
  message: string;
}

export function collectSubjectWarnings({
  definition,
  triggerRegistry,
}: {
  definition: Pick<AutomationDefinition, "triggers" | "conditions" | "actions">;
  triggerRegistry: Pick<TriggerRegistry, "getTrigger">;
}): SubjectWarning[] {
  return subjectConditionWarnings({
    definition,
    provisions: definition.triggers.map(
      (trigger) => triggerRegistry.getTrigger(trigger.event)?.subjectProvision,
    ),
  });
}
