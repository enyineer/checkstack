import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/automation-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import {
  automationProblem,
  automationRunFailingProblem,
} from "@checkstack/automation-common";

const scope = extensionScope(pluginMetadata);

/** "Automation failing" evidence: the failing run and its error. */
export const automationRunFailingEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: automationRunFailingProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Automation", value: evidence.automationName },
        { label: "Run", value: evidence.runId },
        evidence.error ? { label: "Error", value: evidence.error } : undefined,
        evidence.triggerEventId
          ? { label: "Trigger", value: evidence.triggerEventId }
          : undefined,
      ]}
    />
  ),
});

/** "Automation problem" evidence: which automation opened it and its facts. */
export const automationProblemEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: automationProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Opened by", value: evidence.automationName },
        { label: "Run", value: evidence.runId },
        ...Object.entries(evidence.facts).map(([label, value]) => ({
          label,
          value: value === null ? "-" : String(value),
        })),
      ]}
    />
  ),
});
