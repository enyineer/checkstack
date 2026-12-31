import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/logstream-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { logErrorSpikeProblem } from "@checkstack/logstream-common";
import { FactList, formatDateTime } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Log error spike" evidence: the spiking minute against the stream's usual rate. */
export const logErrorSpikeEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: logErrorSpikeProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Stream", value: evidence.streamName },
        {
          label: "Minute",
          value: formatDateTime(new Date(evidence.minuteStart)),
        },
        { label: "Error lines", value: evidence.errorFatalCount },
        { label: "Spike bar", value: evidence.threshold },
        { label: "Usual per minute", value: evidence.trailingAvgPerMinute },
      ]}
    />
  ),
});
