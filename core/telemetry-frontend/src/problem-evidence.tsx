import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/telemetry-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import { telemetrySourceFailingProblem } from "@checkstack/telemetry-common";

const scope = extensionScope(pluginMetadata);

/** "Telemetry source failing" evidence: which source, how often it failed, why. */
export const telemetrySourceFailingEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: telemetrySourceFailingProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Source", value: evidence.sourceName },
        { label: "Type", value: evidence.sourceTypeId },
        { label: "Failed runs in a row", value: evidence.consecutiveFailures },
        evidence.lastError !== null && {
          label: "Last error",
          value: <code className="text-xs">{evidence.lastError}</code>,
        },
      ]}
    />
  ),
});
