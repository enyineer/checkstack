import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/automation-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList, IdText, NoValue } from "@checkstack/ui";
import {
  automationDefinitionBrokenProblem,
  automationProblem,
  automationRunFailingProblem,
} from "@checkstack/automation-common";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Automation failing" evidence: the failing run and its error. */
export const automationRunFailingEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: automationRunFailingProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Automation", value: evidence.automationName },
        // The run id is a data id to quote, never a plugin-defined name; the
        // trigger event id (a plugin id) is not shown at all.
        { label: "Run", value: <IdText value={evidence.runId} /> },
        evidence.error ? { label: "Error", value: evidence.error } : undefined,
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
        { label: "Run", value: <IdText value={evidence.runId} /> },
        ...Object.entries(evidence.facts).map(([label, value]) => ({
          label,
          value: value === null ? <NoValue /> : String(value),
        })),
      ]}
    />
  ),
});

/** "Automation needs attention" evidence: what the stored definition refers to that does not exist. */
export const automationDefinitionBrokenEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: automationDefinitionBrokenProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Automation", value: evidence.automationName },
        ...evidence.reasons.map((reason) => ({ label: "What is wrong", value: reason })),
      ]}
    />
  ),
});
